'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {
  newSession, handle, parseTime, parseDate, parsePartySize, parseName,
} = require('../src/dialogue');
const { checkAvailability } = require('../src/availability');

// Saturday 2026-12-19 10:00 local — fixed clock so dates are deterministic.
const NOW = new Date(2026, 11, 19, 10, 0);
const say = (s, u, meta) => handle(s, u, NOW, meta);

function bookedSession() {
  const s = newSession();
  say(s, 'four');
  say(s, 'tomorrow at 7 PM');
  say(s, 'Alex Chen');
  return s;
}

test('party-size parser', () => {
  assert.strictEqual(parsePartySize('table for six'), 6);
  assert.strictEqual(parsePartySize('2 people'), 2);
  assert.strictEqual(parsePartySize('just me'), 1);
  assert.strictEqual(parsePartySize('a couple'), 2);
  assert.strictEqual(parsePartySize('table at 7 for two'), 2); // not the hour
  assert.strictEqual(parsePartySize('actually make it five'), 5);
  assert.strictEqual(parsePartySize('hello there'), null);
});

test('time parser: spoken, colon, meridiem, dinner assumption', () => {
  assert.strictEqual(parseTime('tomorrow at 7:30 PM'), '19:30');
  assert.strictEqual(parseTime('at 8'), '20:00');
  assert.strictEqual(parseTime('seven thirty'), '19:30');
  assert.strictEqual(parseTime('half past seven'), '19:30');
  assert.strictEqual(parseTime('quarter to eight'), '19:45');
  assert.strictEqual(parseTime('quarter past six'), '18:15');
  assert.strictEqual(parseTime('7 in the evening'), '19:00');
  assert.strictEqual(parseTime('19:45'), '19:45');
  assert.strictEqual(parseTime('seven fifteen pm'), '19:15');
  assert.strictEqual(parseTime('noon'), '12:00');
  assert.strictEqual(parseTime('whenever'), null);
});

test('date parser: relative, weekday, month-day, ISO', () => {
  assert.strictEqual(parseDate('today', NOW), '2026-12-19');
  assert.strictEqual(parseDate('tomorrow', NOW), '2026-12-20');
  assert.strictEqual(parseDate('day after tomorrow', NOW), '2026-12-21');
  assert.strictEqual(parseDate('in three days', NOW), '2026-12-22');
  assert.strictEqual(parseDate('this saturday', NOW), '2026-12-19');
  assert.strictEqual(parseDate('saturday', NOW), '2026-12-26');
  assert.strictEqual(parseDate('next saturday', NOW), '2026-12-26');
  assert.strictEqual(parseDate('friday', NOW), '2026-12-25');
  assert.strictEqual(parseDate('January 5', NOW), '2027-01-05'); // next year
  assert.strictEqual(parseDate('5th of January', NOW), '2027-01-05');
  assert.strictEqual(parseDate('2027-01-05', NOW), '2027-01-05');
  assert.strictEqual(parseDate('someday', NOW), null);
});

test('name parser: prefixes, spelling, rejects non-names', () => {
  assert.strictEqual(parseName('My name is Alex Chen'), 'Alex Chen');
  assert.strictEqual(parseName('under the name of Sam'), 'Sam');
  assert.strictEqual(parseName('A L E X'), 'Alex');
  assert.strictEqual(parseName('yes'), null);
  assert.strictEqual(parseName('12345'), null);
  assert.strictEqual(parseName(''), null);
});

test('availability: nearest alternatives, full vs not-offered', () => {
  const full = checkAvailability('2026-12-20', '19:30', 8); // sample maxParty 2
  assert.strictEqual(full.available, false);
  assert.strictEqual(full.reason, 'full');
  assert.strictEqual(full.alternatives[0].time, '19:00'); // nearest first
  const odd = checkAvailability('2026-12-20', '19:15', 2);
  assert.strictEqual(odd.reason, 'not-offered');
  assert.ok(checkAvailability('2026-12-20', '19:00', 8).available);
});

test('happy path books a table with spoken date and code', () => {
  const s = bookedSession();
  const r = say(s, 'yes');
  assert.strictEqual(r.done, true);
  assert.strictEqual(r.booking.status, 'confirmed');
  assert.strictEqual(r.booking.sampleData, true);
  assert.match(r.reply, /Sunday, December 20/);
  assert.match(r.reply, /M S B - \d( \d){4}/);
});

test('one-shot utterance books in two turns', () => {
  const s = newSession();
  const r1 = say(s, 'Table for four tomorrow at 7 PM under Alex Chen');
  assert.match(r1.reply, /Let me confirm/);
  const r2 = say(s, 'sounds good');
  assert.strictEqual(r2.done, true);
  assert.strictEqual(r2.booking.partySize, 4);
});

test('unavailable slot offers alternatives, caller picks one', () => {
  const s = newSession();
  say(s, 'eight');
  const r = say(s, 'tomorrow at 7:30 PM'); // sample maxParty 2 at 19:30
  assert.match(r.reply, /fully booked/);
  assert.match(r.reply, /offer 7 PM/);
  const r2 = say(s, '7 PM');
  assert.match(r2.reply, /is available/);
});

test('time the kitchen does not offer is explained', () => {
  const s = newSession();
  say(s, 'two');
  const r = say(s, 'tomorrow at 7:15 PM');
  assert.match(r.reply, /do not seat at 7:15 PM/);
  assert.match(r.reply, /offer/);
});

test('past date and past time today are rejected with options', () => {
  const s = newSession();
  say(s, 'two');
  const r = say(s, '2026-12-01 at 7 PM');
  assert.match(r.reply, /already passed/);
  const s2 = newSession();
  say(s2, 'two');
  const evening = new Date(2026, 11, 19, 20, 15);
  const r2 = handle(s2, 'tonight at 7 PM', evening);
  assert.match(r2.reply, /already passed/);
  assert.match(r2.reply, /8:30 PM|9 PM/);
});

test('oversized party is explained, not dead-ended silently', () => {
  const s = newSession();
  const r = say(s, 'table for twelve');
  assert.match(r.reply, /groups over 8/);
  assert.strictEqual(r.done, false);
  const r2 = say(s, 'table for eight');
  assert.match(r2.reply, /What day and time/);
});

test('silence and low confidence retry, then polite goodbye', () => {
  const s = newSession();
  assert.match(say(s, '').reply, /did not catch/);
  assert.match(say(s, 'four', { confidence: 0.2 }).reply, /did not catch/);
  assert.match(say(s, 'gibberish').reply, /still did not catch/);
  const last = say(s, '');
  assert.strictEqual(last.done, true);
  assert.strictEqual(last.cancelled, true);
  assert.strictEqual(s.booking, null);
});

test('recovery: failures reset after a good answer', () => {
  const s = newSession();
  say(s, '');
  say(s, '');
  say(s, 'four');
  assert.strictEqual(s.failures, 0);
  assert.match(say(s, 'tomorrow at 7 PM').reply, /available/);
});

test('repeat and help do not lose state', () => {
  const s = newSession();
  say(s, 'four');
  assert.match(say(s, 'sorry, say that again').reply, /What day and time/);
  assert.match(say(s, 'help').reply, /I can book a table/);
  assert.match(say(s, 'tomorrow at 7 PM').reply, /available/);
});

test('human request is answered honestly, booking continues', () => {
  const s = newSession();
  const r = say(s, 'can I talk to a person?');
  assert.match(r.reply, /cannot transfer/);
  assert.match(say(s, 'two').reply, /table for 2/);
});

test('cancel works at every step and books nothing', () => {
  for (const script of [[], ['four'], ['four', 'tomorrow at 7 PM'],
    ['four', 'tomorrow at 7 PM', 'Alex Chen']]) {
    const s = newSession();
    script.forEach((u) => say(s, u));
    const r = say(s, 'actually, cancel that');
    assert.strictEqual(r.done, true);
    assert.strictEqual(r.cancelled, true);
    assert.strictEqual(s.booking, null);
  }
});

test('declining at confirm asks what to change; change time rebooks', () => {
  const s = bookedSession();
  const r = say(s, 'no');
  assert.strictEqual(r.done, false);
  assert.match(r.reply, /What would you like to change/);
  assert.match(say(s, 'the time').reply, /What day and time/);
  assert.match(say(s, 'tomorrow at 8 PM').reply, /Let me confirm/);
  const done = say(s, 'yes');
  assert.strictEqual(done.booking.time, '20:00');
});

test('change party size and name from the change menu', () => {
  const s = bookedSession();
  say(s, 'no');
  say(s, 'party size');
  assert.match(say(s, 'six').reply, /table for 6/);
  say(s, 'no');
  say(s, 'the name');
  const r = say(s, 'Alicia Chen');
  assert.match(r.reply, /under Alicia Chen/);
  assert.strictEqual(say(s, 'yes').booking.name, 'Alicia Chen');
});

test('mid-flow change of mind: party, time, name corrections', () => {
  const s = bookedSession();
  assert.match(say(s, 'actually make it six people').reply, /table for 6/);
  assert.match(say(s, 'no, it\'s Alicia').reply, /Updated the name to Alicia/);
  const r = say(s, 'yes but make it 8 PM');
  assert.match(r.reply, /8 PM/);
  assert.strictEqual(r.done, false); // corrected, not booked yet
  const done = say(s, 'yes');
  assert.strictEqual(done.booking.time, '20:00');
  assert.strictEqual(done.booking.partySize, 6);
});

test('name confirmation: read-back includes spelling check', () => {
  const s = newSession();
  say(s, 'two');
  say(s, 'tomorrow at 6 PM');
  const r = say(s, 'A L E X');
  assert.match(r.reply, /under Alex/);
  assert.match(r.reply, /spelling of Alex/);
});

test('keypad digits: party size and confirm yes/no', () => {
  const s = newSession();
  assert.match(say(s, '', { digits: '4' }).reply, /table for 4/);
  say(s, 'tomorrow at 7 PM');
  say(s, 'Alex Chen');
  const r = say(s, '', { digits: '1' });
  assert.strictEqual(r.done, true);
  const s2 = bookedSession();
  assert.match(say(s2, '', { digits: '2' }).reply, /What would you like to change/);
});

test('split answers: day first, then bare time', () => {
  const s = newSession();
  say(s, 'two');
  assert.match(say(s, 'tomorrow').reply, /What time/);
  assert.match(say(s, 'seven').reply, /7 PM on Sunday.*available/);
});
