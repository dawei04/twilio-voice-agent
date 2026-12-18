'use strict';
/**
 * Twilio Conversation Relay message handler.
 *
 * Protocol (Twilio docs, "Getting and sending WebSocket messages",
 * updated 2026-11-18): Twilio sends JSON text frames of type
 * setup / prompt / dtmf / interrupt / info / error. We answer with
 * { type: 'text', token, last: true } and finish with
 * { type: 'end', handoffData } so control returns to the <Connect>
 * action URL for a clean goodbye.
 *
 * NOT yet verified against a real Twilio account (none exists yet;
 * Conversation Relay is unavailable on trial accounts). Verified locally
 * against the documented message shapes — see test/relay.test.js.
 */
const crypto = require('node:crypto');
const { newSession, handle } = require('./dialogue');

/**
 * Optional X-Twilio-Signature check for the WebSocket handshake.
 * Twilio signs the full request URL with the account auth token
 * (HMAC-SHA1, base64). Enforced only when TWILIO_AUTH_TOKEN is set;
 * local tests run without it. Verify against the real account at
 * first live call — if Twilio signs a different URL form behind the
 * chosen host/tunnel, adjust PUBLIC_WSS_URL to match exactly.
 */
function validSignature(req, publicWssUrl, authToken) {
  if (!authToken) return true;
  const signature = req.headers['x-twilio-signature'];
  if (!signature || !publicWssUrl) return false;
  const expected = crypto.createHmac('sha1', authToken)
    .update(publicWssUrl).digest('base64');
  const a = Buffer.from(String(signature));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Create a per-connection handler. `store` provides sessions/bookings
 * recording shared with the HTTP webhooks.
 * Returns onMessage(text, conn).
 */
function createRelayHandler({ sessions, recordBooking, log = () => {} }) {
  let callSid = null;
  let session = null;
  let ended = false;

  function ensureSession() {
    if (!session) {
      session = newSession();
      if (callSid) sessions.set(callSid, session);
    }
    return session;
  }

  function respond(conn, result) {
    conn.send(JSON.stringify({
      type: 'text', token: result.reply, last: true, interruptible: true,
    }));
    if (result.done && !ended) {
      ended = true;
      if (result.booking) recordBooking(session);
      conn.send(JSON.stringify({
        type: 'end',
        handoffData: JSON.stringify({
          reason: result.booking ? 'booking-confirmed' : 'cancelled',
          code: result.booking ? result.booking.code : null,
        }),
      }));
    }
  }

  return function onMessage(text, conn) {
    let msg;
    try { msg = JSON.parse(text); } catch { log('relay: unparseable message ignored'); return; }
    switch (msg.type) {
      case 'setup': {
        callSid = msg.callSid || null;
        // Reuse the session created by the /voice webhook when present
        // (also covers applicationReconnect replays for the same call).
        session = (callSid && sessions.get(callSid)) || newSession();
        if (callSid) sessions.set(callSid, session);
        log(`relay: setup callSid=${callSid || 'unknown'}`);
        break; // welcomeGreeting in TwiML already asked the first question
      }
      case 'prompt': {
        if (msg.last === false) break; // partial transcript; wait for the turn to end
        const result = handle(ensureSession(), msg.voicePrompt || '');
        respond(conn, result);
        break;
      }
      case 'dtmf': {
        const result = handle(ensureSession(), '', new Date(), { digits: String(msg.digit || '') });
        respond(conn, result);
        break;
      }
      case 'interrupt':
        // Caller barged in over TTS. Dialogue state is unchanged; the
        // following prompt message carries what they actually want.
        log(`relay: interrupt after ${msg.durationUntilInterruptMs ?? '?'}ms`);
        break;
      case 'error':
        log(`relay: error from Twilio: ${msg.description || 'unknown'}`);
        break;
      default:
        log(`relay: ignoring message type ${msg.type || 'unknown'}`);
    }
  };
}

module.exports = { createRelayHandler, validSignature };
