'use strict';
/**
 * SAMPLE availability data for local development and judging demos.
 * This is NOT a real restaurant inventory. Replace `getSlots` with a real
 * booking-system adapter before any production use.
 */
const SAMPLE_SLOTS = [
  { time: '17:30', maxParty: 8 },
  { time: '18:00', maxParty: 6 },
  { time: '18:30', maxParty: 4 },
  { time: '19:00', maxParty: 8 },
  { time: '19:30', maxParty: 2 },
  { time: '20:00', maxParty: 6 },
  { time: '20:30', maxParty: 4 },
  { time: '21:00', maxParty: 8 },
];

function getSlots(/* dateISO */) {
  return SAMPLE_SLOTS.map((s) => ({ ...s }));
}

function minutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Find an exact slot that fits the party, else the nearest alternatives
 * that fit (closest in time first). `reason` distinguishes a full slot
 * from a time the kitchen does not offer at all, so the agent can word
 * the apology correctly.
 */
function checkAvailability(dateISO, time, partySize) {
  const slots = getSlots(dateISO);
  const exact = slots.find((s) => s.time === time);
  if (exact && partySize <= exact.maxParty) {
    return { available: true, slot: exact, alternatives: [], reason: null };
  }
  const alternatives = slots
    .filter((s) => partySize <= s.maxParty && s.time !== time)
    .sort((a, b) => Math.abs(minutes(a.time) - minutes(time)) - Math.abs(minutes(b.time) - minutes(time))
      || minutes(a.time) - minutes(b.time))
    .slice(0, 3);
  return {
    available: false,
    slot: null,
    alternatives,
    reason: exact ? 'full' : 'not-offered',
  };
}

module.exports = { SAMPLE_SLOTS, getSlots, checkAvailability };
