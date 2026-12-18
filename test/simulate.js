'use strict';
/** Scripted end-to-end conversation against the dialogue machine. No phone needed. */
const assert = require('node:assert');
const { newSession, greeting, handle } = require('../src/dialogue');

const session = newSession();
console.log('AGENT:', greeting());
const script = [
  'Table for four please',
  'Tomorrow at 7 PM',
  'My name is Alex Chen',
  'Yes, book it',
];
let last;
for (const line of script) {
  console.log('CALLER:', line);
  last = handle(session, line);
  console.log('AGENT:', last.reply);
}
assert.strictEqual(last.done, true, 'conversation should finish');
assert.ok(last.booking && last.booking.code.startsWith('MSB-'), 'booking code issued');
assert.strictEqual(last.booking.partySize, 4);
assert.strictEqual(last.booking.time, '19:00');
console.log('\nSIMULATION OK — booking:', JSON.stringify(last.booking));
