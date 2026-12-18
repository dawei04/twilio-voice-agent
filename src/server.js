'use strict';
const http = require('node:http');
const { newSession, greeting, handle } = require('./dialogue');
const { gatherTwiml, relayTwiml, streamTwiml, hangupTwiml } = require('./twiml');
const ws = require('./websocket');
const { createRelayHandler, validSignature } = require('./relay');

const PORT = Number(process.env.PORT || 3000);
const VOICE_MODE = (process.env.VOICE_MODE || 'gather').toLowerCase(); // gather | relay | stream
const PUBLIC_WSS = process.env.PUBLIC_WSS_URL || ''; // e.g. wss://example.com/relay
const AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN || ''; // optional; enables signature checks
const SESSION_TTL_MS = 30 * 60 * 1000;

const sessions = new Map(); // CallSid -> session (in-memory; swap for a store in production)
const bookings = []; // confirmed bookings, in-memory demo store (SAMPLE availability)

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) { req.destroy(); reject(new Error('body too large')); }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type });
  res.end(body);
}

/** Record a confirmed booking exactly once, even if a webhook is retried. */
function recordBooking(session) {
  if (session && session.booking && !session.recorded) {
    session.recorded = true;
    bookings.push(session.booking);
  }
}

function pruneSessions(now = Date.now()) {
  for (const [id, s] of sessions) {
    if (now - (s.lastSeen || s.createdAt || now) > SESSION_TTL_MS) sessions.delete(id);
  }
}

function touch(session) { session.lastSeen = Date.now(); return session; }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  pruneSessions();

  try {
    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200, 'application/json', JSON.stringify({
        service: 'twilio-voice-agent',
        mode: VOICE_MODE,
        sampleData: true, // availability is SAMPLE slots, not real inventory
        realTwilioVerified: false, // no Twilio account connected yet
        relayHandler: 'implemented locally (src/relay.js), not yet live-tested',
        bookings: bookings.length,
        endpoints: [
          'POST /voice', 'POST /voice/gather', 'POST /voice/relay-done',
          'POST /voice/status', 'WS /relay', 'POST /simulate', 'GET /bookings',
        ],
      }));
    }

    if (req.method === 'GET' && url.pathname === '/bookings') {
      return send(res, 200, 'application/json', JSON.stringify({ sampleData: true, bookings }));
    }

    // Twilio voice webhook: point the phone number's "A call comes in" here.
    if (req.method === 'POST' && url.pathname === '/voice') {
      const form = new URLSearchParams(await readBody(req));
      const callSid = form.get('CallSid') || `local-${Date.now()}`;
      sessions.set(callSid, touch(newSession()));
      if (VOICE_MODE === 'relay' && PUBLIC_WSS) {
        return send(res, 200, 'text/xml', relayTwiml(PUBLIC_WSS, { greeting: greeting() }));
      }
      if (VOICE_MODE === 'stream' && PUBLIC_WSS) {
        return send(res, 200, 'text/xml', streamTwiml(PUBLIC_WSS));
      }
      if (VOICE_MODE !== 'gather') {
        console.warn(`VOICE_MODE=${VOICE_MODE} but PUBLIC_WSS_URL is unset; falling back to Gather.`);
      }
      return send(res, 200, 'text/xml', gatherTwiml(greeting()));
    }

    // <Gather> speech/dtmf result comes back here each turn.
    if (req.method === 'POST' && url.pathname === '/voice/gather') {
      const form = new URLSearchParams(await readBody(req));
      const callSid = form.get('CallSid') || '';
      const session = touch(sessions.get(callSid) || newSession());
      if (callSid) sessions.set(callSid, session);
      const confidence = Number(form.get('Confidence'));
      const result = handle(session, form.get('SpeechResult') || '', new Date(), {
        digits: form.get('Digits') || '',
        confidence: Number.isFinite(confidence) && form.has('Confidence') ? confidence : undefined,
      });
      if (result.done) recordBooking(session);
      return send(res, 200, 'text/xml', gatherTwiml(result.reply, { done: result.done }));
    }

    // <Connect action> callback after a Conversation Relay session ends.
    if (req.method === 'POST' && url.pathname === '/voice/relay-done') {
      const form = new URLSearchParams(await readBody(req));
      const session = sessions.get(form.get('CallSid') || '');
      if (session) recordBooking(session);
      return send(res, 200, 'text/xml',
        hangupTwiml('Thanks for calling Maple Street Bistro. Goodbye.'));
    }

    // Optional call-status callback: free the session when the call ends.
    if (req.method === 'POST' && url.pathname === '/voice/status') {
      const form = new URLSearchParams(await readBody(req));
      if (['completed', 'failed', 'busy', 'no-answer', 'canceled'].includes(form.get('CallStatus'))) {
        sessions.delete(form.get('CallSid') || '');
      }
      res.writeHead(204); return res.end();
    }

    // Local simulator: same state machine, no phone needed.
    // POST {"sessionId":"demo","utterance":"table for four"} ; utterance "" starts.
    if (req.method === 'POST' && url.pathname === '/simulate') {
      let payload;
      try {
        payload = JSON.parse(await readBody(req) || '{}');
      } catch {
        return send(res, 400, 'application/json', JSON.stringify({ error: 'invalid JSON' }));
      }
      const id = payload.sessionId || 'demo';
      if (!sessions.has(id) || payload.reset) sessions.set(id, touch(newSession()));
      const session = touch(sessions.get(id));
      if (!payload.utterance && !payload.digits) {
        return send(res, 200, 'application/json', JSON.stringify({ reply: greeting(), done: false }));
      }
      const result = handle(session, payload.utterance || '', new Date(), {
        digits: payload.digits || '',
        confidence: typeof payload.confidence === 'number' ? payload.confidence : undefined,
      });
      if (result.done) recordBooking(session);
      return send(res, 200, 'application/json', JSON.stringify(result));
    }

    return send(res, 404, 'application/json', JSON.stringify({ error: 'not found' }));
  } catch (err) {
    console.error('request failed:', err.message);
    if (!res.headersSent) {
      // For Twilio webhooks, a spoken apology beats a dead call.
      if (url.pathname.startsWith('/voice')) {
        return send(res, 200, 'text/xml',
          hangupTwiml('Sorry, something went wrong on our side. Please call back. Goodbye.'));
      }
      return send(res, 500, 'application/json', JSON.stringify({ error: 'internal error' }));
    }
    return res.end();
  }
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/relay') {
    if (!validSignature(req, PUBLIC_WSS, AUTH_TOKEN)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\n\r\nInvalid Twilio signature.\r\n');
      socket.destroy();
      return;
    }
    let conn = null;
    const onMessage = createRelayHandler({
      sessions, recordBooking, log: (m) => console.log(m),
    });
    conn = ws.upgrade(req, socket, head, {
      onMessage: (text) => onMessage(text, conn),
      onClose: () => {},
    });
    return;
  }
  // Media Streams raw-audio pipeline: explicitly not implemented. It needs
  // an external STT/TTS provider; returning 426 keeps that honest instead
  // of silently pretending audio works. See DELIVERY_ASSESSMENT.md.
  socket.write('HTTP/1.1 426 Upgrade Required\r\nContent-Type: text/plain\r\n\r\n'
    + 'Media Streams pipeline not enabled in this build. Use VOICE_MODE=relay '
    + '(Conversation Relay, /relay) or gather. See DELIVERY_ASSESSMENT.md.\r\n');
  socket.destroy();
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`twilio-voice-agent listening on http://127.0.0.1:${PORT} (mode=${VOICE_MODE})`);
  });
}

module.exports = { server, sessions, bookings, recordBooking };
