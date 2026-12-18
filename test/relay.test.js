'use strict';
/**
 * Conversation Relay handler tested over a real local WebSocket using the
 * documented Twilio message shapes. This is NOT a live Twilio test: no
 * account exists yet and Relay is unavailable on trial accounts.
 */
const test = require('node:test');
const assert = require('node:assert');
const { server, bookings } = require('../src/server');

let base;
test.before(async () => {
  if (!server.listening) {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  base = `ws://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

function connect(path = '/relay') {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(base + path);
    const queue = [];
    const waiters = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (waiters.length) waiters.shift()(msg);
      else queue.push(msg);
    });
    ws.addEventListener('open', () => resolve({
      ws,
      send: (obj) => ws.send(JSON.stringify(obj)),
      next: () => (queue.length
        ? Promise.resolve(queue.shift())
        : new Promise((r) => waiters.push(r))),
    }));
    ws.addEventListener('error', reject);
  });
}

test('relay: setup + prompts book a table, then end handoff', async () => {
  const before = bookings.length;
  const c = await connect();
  c.send({
    type: 'setup', sessionId: 'VX-test', callSid: 'CA-relay-1',
    from: '+10000000000', to: '+10000000001', direction: 'inbound',
    customParameters: {},
  });
  // Partial transcript must be ignored (no reply), final one answered.
  c.send({ type: 'prompt', voicePrompt: 'table for', lang: 'en-US', last: false });
  c.send({ type: 'prompt', voicePrompt: 'Table for four', lang: 'en-US', last: true });
  let msg = await c.next();
  assert.strictEqual(msg.type, 'text');
  assert.strictEqual(msg.last, true);
  assert.match(msg.token, /table for 4/);

  c.send({ type: 'interrupt', utteranceUntilInterrupt: 'What day', durationUntilInterruptMs: 300 });
  c.send({ type: 'prompt', voicePrompt: 'Tomorrow at 7 PM', lang: 'en-US', last: true });
  msg = await c.next();
  assert.match(msg.token, /is available/);

  c.send({ type: 'prompt', voicePrompt: 'Alex Chen', lang: 'en-US', last: true });
  msg = await c.next();
  assert.match(msg.token, /Let me confirm/);

  c.send({ type: 'prompt', voicePrompt: 'Yes', lang: 'en-US', last: true });
  msg = await c.next();
  assert.match(msg.token, /You are booked/);
  const end = await c.next();
  assert.strictEqual(end.type, 'end');
  assert.strictEqual(JSON.parse(end.handoffData).reason, 'booking-confirmed');
  assert.strictEqual(bookings.length, before + 1);
  c.ws.close();
});

test('relay: dtmf digit answers the party-size question', async () => {
  const c = await connect();
  c.send({ type: 'setup', callSid: 'CA-relay-2', customParameters: {} });
  c.send({ type: 'dtmf', digit: '2' });
  const msg = await c.next();
  assert.match(msg.token, /table for 2/);
  c.ws.close();
});

test('relay: cancel ends with cancelled handoff, no booking', async () => {
  const before = bookings.length;
  const c = await connect();
  c.send({ type: 'setup', callSid: 'CA-relay-3', customParameters: {} });
  c.send({ type: 'prompt', voicePrompt: 'Never mind, cancel', lang: 'en-US', last: true });
  const msg = await c.next();
  assert.match(msg.token, /nothing is booked/);
  const end = await c.next();
  assert.strictEqual(JSON.parse(end.handoffData).reason, 'cancelled');
  assert.strictEqual(bookings.length, before);
  c.ws.close();
});

test('media-stream upgrade is an explicit 426 stub, not a fake', async () => {
  await assert.rejects(connect('/media-stream'));
});
