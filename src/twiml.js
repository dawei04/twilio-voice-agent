'use strict';

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

const VOICE = 'Polly.Joanna';
// Speech-recognition hints for the words callers actually say here.
const HINTS = 'table for two, table for four, tomorrow, tonight, Friday, Saturday, '
  + 'seven PM, seven thirty, eight PM, yes, no, change, cancel, repeat';

/**
 * TwiML builders. VOICE_MODE selects the transport:
 *  - gather (fallback): <Gather input="speech dtmf"> loop. Works on a trial
 *    account, but Gather alone is NOT one of the transports named in the
 *    hackathon rules (see DELIVERY_ASSESSMENT.md) — fallback/testing only.
 *  - relay (submission transport): Conversation Relay websocket handled by
 *    src/relay.js. NOT available on trial accounts; needs the $25 promo
 *    code / upgraded account per official rules.
 *  - stream: Media Streams websocket. Handler is an explicit 426 stub;
 *    raw-audio pipeline needs an STT/TTS provider, see assessment.
 */
function gatherTwiml(prompt, { action = '/voice/gather', done = false } = {}) {
  if (done) {
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="${VOICE}">${esc(prompt)}</Say><Hangup/></Response>`;
  }
  // actionOnEmptyResult: silence POSTs an empty result to the action URL so
  // the dialogue's retry logic runs, instead of the call just ending.
  // The trailing <Redirect> covers transports that ignore that attribute.
  return `<?xml version="1.0" encoding="UTF-8"?><Response>`
    + `<Gather input="speech dtmf" action="${esc(action)}" method="POST" timeout="6" `
    + `speechTimeout="auto" language="en-US" hints="${esc(HINTS)}" actionOnEmptyResult="true">`
    + `<Say voice="${VOICE}">${esc(prompt)}</Say></Gather>`
    + `<Redirect method="POST">${esc(action)}</Redirect></Response>`;
}

function relayTwiml(wssUrl, { greeting } = {}) {
  const welcome = greeting
    || 'Thanks for calling Maple Street Bistro. I can book a table for you. How many people will be dining?';
  // action: after the relay session ends, control returns here for a clean
  // spoken goodbye + hangup (see POST /voice/relay-done in server.js).
  return `<?xml version="1.0" encoding="UTF-8"?><Response>`
    + `<Connect action="/voice/relay-done" method="POST">`
    + `<ConversationRelay url="${esc(wssUrl)}" welcomeGreeting="${esc(welcome)}" `
    + `language="en-US" dtmfDetection="true" interruptible="speech" hints="${esc(HINTS)}"/>`
    + `</Connect></Response>`;
}

function streamTwiml(wssUrl) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect>`
    + `<Stream url="${esc(wssUrl)}"/></Connect></Response>`;
}

function hangupTwiml(prompt) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>`
    + (prompt ? `<Say voice="${VOICE}">${esc(prompt)}</Say>` : '')
    + `<Hangup/></Response>`;
}

module.exports = { esc, gatherTwiml, relayTwiml, streamTwiml, hangupTwiml };
