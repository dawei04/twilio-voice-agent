'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { server, bookings } = require('../src/server');
const { gatherTwiml, relayTwiml, esc } = require('../src/twiml');
const { validSignature } = require('../src/relay');
const crypto = require('node:crypto');

let base;
test.before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

async function postForm(path, fields) {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
  return { status: res.status, type: res.headers.get('content-type'), body: await res.text() };
}

test('TwiML: gather loop, escaping, hangup only when done', () => {
  const xml = gatherTwiml('Table for <4> & "friends"?');
  assert.match(xml, /<Gather input="speech dtmf"/);
  assert.match(xml, /actionOnEmptyResult="true"/);
  assert.match(xml, /&lt;4&gt; &amp; &quot;friends&quot;/);
  assert.doesNotMatch(xml, /<Hangup\/>/);
  assert.match(gatherTwiml('Bye', { done: true }), /<Hangup\/>/);
  assert.strictEqual(esc("a'b"), 'a&apos;b');
});

test('TwiML: relay noun carries greeting, dtmf, interrupt, action', () => {
  const xml = relayTwiml('wss://example.com/relay');
  assert.match(xml, /<Connect action="\/voice\/relay-done" method="POST">/);
  assert.match(xml, /<ConversationRelay url="wss:\/\/example\.com\/relay"/);
  assert.match(xml, /welcomeGreeting="Thanks for calling/);
  assert.match(xml, /dtmfDetection="true"/);
  assert.match(xml, /interruptible="speech"/);
});

test('webhook: /voice greets, /voice/gather walks to a booking once', async () => {
  const sid = 'CA-test-1';
  const greet = await postForm('/voice', { CallSid: sid });
  assert.strictEqual(greet.status, 200);
  assert.match(greet.type, /text\/xml/);
  assert.match(greet.body, /How many people/);

  const turns = ['Table for four', 'Tomorrow at 7 PM', 'Alex Chen', 'Yes'];
  let last;
  for (const speech of turns) {
    last = await postForm('/voice/gather', { CallSid: sid, SpeechResult: speech, Confidence: '0.9' });
    assert.strictEqual(last.status, 200);
  }
  assert.match(last.body, /You are booked/);
  assert.match(last.body, /<Hangup\/>/);
  const count = bookings.length;
  // Retried webhook after completion must not double-record the booking.
  await postForm('/voice/gather', { CallSid: sid, SpeechResult: 'Yes' });
  assert.strictEqual(bookings.length, count);
});

test('webhook: silence gets a retry prompt, not a hangup', async () => {
  const sid = 'CA-test-2';
  await postForm('/voice', { CallSid: sid });
  const r = await postForm('/voice/gather', { CallSid: sid, SpeechResult: '' });
  assert.match(r.body, /did not catch/);
  assert.doesNotMatch(r.body, /<Hangup\/>/);
});

test('webhook: keypad digits and low confidence are honoured', async () => {
  const sid = 'CA-test-3';
  await postForm('/voice', { CallSid: sid });
  const low = await postForm('/voice/gather',
    { CallSid: sid, SpeechResult: 'four', Confidence: '0.1' });
  assert.match(low.body, /did not catch/);
  const digits = await postForm('/voice/gather', { CallSid: sid, Digits: '4' });
  assert.match(digits.body, /table for 4/);
});

test('simulate endpoint: same machine, malformed JSON is a 400', async () => {
  const ok = await fetch(`${base}/simulate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: 'sim-1', reset: true, utterance: 'two' }),
  });
  assert.match((await ok.json()).reply, /table for 2/);
  const bad = await fetch(`${base}/simulate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope',
  });
  assert.strictEqual(bad.status, 400);
});

test('health endpoint labels sample data and unverified Twilio', async () => {
  const res = await fetch(`${base}/`);
  const body = await res.json();
  assert.strictEqual(body.sampleData, true);
  assert.strictEqual(body.realTwilioVerified, false);
});

test('relay signature validation: HMAC of the public WSS URL', () => {
  const url = 'wss://example.com/relay';
  const token = 'test-auth-token';
  const sig = crypto.createHmac('sha1', token).update(url).digest('base64');
  assert.ok(validSignature({ headers: { 'x-twilio-signature': sig } }, url, token));
  assert.ok(!validSignature({ headers: { 'x-twilio-signature': 'bogus' } }, url, token));
  assert.ok(validSignature({ headers: {} }, url, '')); // unset token = local mode
});
