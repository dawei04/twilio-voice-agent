'use strict';
const { checkAvailability, getSlots } = require('./availability');

/**
 * Booking dialogue state machine (transport-agnostic).
 * Steps: partySize -> dateTime -> name -> confirm -> done
 *        confirm --"no"--> change -> (partySize | dateTime | name | cancel)
 * `handle(session, utterance, now, meta)` returns { reply, done, booking? }.
 * meta may carry { confidence: 0..1, digits: '4' } from the transport.
 * The same machine drives Twilio <Gather> speech, Conversation Relay
 * transcripts, and the local simulator, so behaviour is identical everywhere.
 *
 * Availability is SAMPLE data (src/availability.js), not real inventory.
 */
const MAX_PARTY = 8; // largest SAMPLE slot; bigger groups need staff
const MAX_FAILURES = 4; // unheard/unparseable turns before a polite goodbye
const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fortyfive: 45, fifty: 50,
};
const NUM = `(?:\\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})`;

function numValue(token) {
  if (!token) return null;
  const t = String(token).toLowerCase().replace(/[-\s]/g, '');
  if (/^\d+$/.test(t)) return Number(t);
  return NUMBER_WORDS[t] ?? null;
}

function parsePartySize(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(just me|only me|myself|solo|table for one)\b/.test(t)) return 1;
  if (/\b(a couple|couple of us)\b/.test(t)) return 2;
  if (/\bdozen\b/.test(t)) return 12;
  let m = t.match(new RegExp(`\\b(?:table|party|reservation|booking)\\s+(?:for|of)\\s+(${NUM})\\b`));
  if (m) return numValue(m[1]);
  m = t.match(new RegExp(`\\b(${NUM})\\s+(?:people|persons|guests|of us|diners)\\b`));
  if (m) return numValue(m[1]);
  m = t.match(new RegExp(`\\bfor\\s+(${NUM})\\b(?!\\s*(?:am|pm|:))`));
  if (m) return numValue(m[1]);
  m = t.match(new RegExp(`\\b(?:make it|actually|change to)\\s+(${NUM})\\b(?!\\s*(?:am|pm|:))`));
  if (m) return numValue(m[1]);
  m = t.match(new RegExp(`^\\s*(${NUM})\\s*(?:please)?\\s*[.!]?\\s*$`));
  if (m) return numValue(m[1]);
  return null;
}

function to24(hour, minute, meridiem) {
  let h = hour;
  if (meridiem === 'pm' && h < 12) h += 12;
  if (meridiem === 'am' && h === 12) h = 0;
  if (h > 23 || minute > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function parseTime(text) {
  const t = ` ${String(text || '').toLowerCase().replace(/\./g, '').replace(/-/g, ' ')} `;
  if (/\bnoon\b/.test(t)) return '12:00';
  if (/\bmidnight\b/.test(t)) return '00:00';
  let m = t.match(/\bhalf past\s+(\d{1,2}|[a-z]+)\b/);
  if (m && numValue(m[1]) != null) return dinnerHour(numValue(m[1]), 30);
  m = t.match(/\bquarter past\s+(\d{1,2}|[a-z]+)\b/);
  if (m && numValue(m[1]) != null) return dinnerHour(numValue(m[1]), 15);
  m = t.match(/\bquarter to\s+(\d{1,2}|[a-z]+)\b/);
  if (m && numValue(m[1]) != null) return dinnerHour(numValue(m[1]) - 1, 45);
  // 7:30 PM / 7 PM / seven thirty pm / seven pm
  m = t.match(new RegExp(`\\b(\\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})(?:[:\\s](\\d{2}|thirty|fifteen|forty five|oh five|o five))?\\s*(am|pm)\\b`));
  if (m && numValue(m[1]) != null) {
    const min = minuteValue(m[2]);
    if (min != null) return to24(numValue(m[1]), min, m[3]);
  }
  // 19:30 (24h) or 7:30 (bare colon time -> dinner assumption, read back at confirm)
  m = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m) {
    const h = Number(m[1]);
    return to24(h >= 1 && h <= 11 ? h + 12 : h, Number(m[2]), null);
  }
  // seven thirty / seven fifteen (spoken, no meridiem -> dinner)
  m = t.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(thirty|fifteen|forty five)\b/);
  if (m) return dinnerHour(NUMBER_WORDS[m[1]], minuteValue(m[2]));
  // at 7 / around seven / 7 tonight / 7 in the evening / seven o'clock
  m = t.match(/\b(?:at|around|about)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s*(?:o'?clock|ish))?\b/);
  if (m && numValue(m[1]) != null) return dinnerHour(numValue(m[1]), 0);
  m = t.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:tonight|in the evening|o'?clock)\b/);
  if (m && numValue(m[1]) != null) return dinnerHour(numValue(m[1]), 0);
  return null;
}

function minuteValue(token) {
  if (!token) return 0;
  const t = String(token).replace(/\s/g, '');
  if (/^\d+$/.test(t)) return Number(t);
  return { thirty: 30, fifteen: 15, fortyfive: 45, ohfive: 5, ofive: 5 }[t] ?? null;
}

/** Bare hours 1-11 are read as dinner service; always read back at confirm. */
function dinnerHour(h, minute) {
  if (h == null || h < 0 || h > 23) return null;
  return to24(h >= 1 && h <= 11 ? h + 12 : h, minute, null);
}

function isoLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const MONTHS = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6,
  august: 7, september: 8, october: 9, november: 10, december: 11,
  jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

function parseDate(text, now = new Date()) {
  const t = String(text || '').toLowerCase();
  const addDays = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return isoLocal(d); };
  if (/\bday after tomorrow\b/.test(t)) return addDays(2);
  if (/\btomorrow\b/.test(t)) return addDays(1);
  if (/\b(today|tonight)\b/.test(t)) return isoLocal(now);
  let m = t.match(new RegExp(`\\bin\\s+(${NUM})\\s+days?\\b`));
  if (m && numValue(m[1]) != null) return addDays(numValue(m[1]));
  m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const monthAlt = Object.keys(MONTHS).join('|');
  m = t.match(new RegExp(`\\b(${monthAlt})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`))
    || t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${monthAlt})(?:,?\\s+(\\d{4}))?\\b`));
  if (m) {
    const monthFirst = MONTHS[m[1]] !== undefined;
    const month = monthFirst ? MONTHS[m[1]] : MONTHS[m[2]];
    const day = Number(monthFirst ? m[2] : m[1]);
    let year = m[3] ? Number(m[3]) : now.getFullYear();
    let d = new Date(year, month, day);
    // "January 5" said in December means next January, not last January.
    if (!m[3] && isoLocal(d) < isoLocal(now) && now.getMonth() >= 10 && month <= 1) {
      year += 1; d = new Date(year, month, day);
    }
    if (d.getMonth() === month && d.getDate() === day) return isoLocal(d);
    return null;
  }
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (let i = 0; i < 7; i += 1) {
    const dm = t.match(new RegExp(`\\b(this|next)?\\s*${days[i]}\\b`));
    if (dm) {
      let delta = (i - now.getDay() + 7) % 7;
      if (dm[1] === 'next') delta = delta === 0 ? 7 : delta + 7;
      else if (!dm[1] && delta === 0) delta = 7; // bare weekday = upcoming one
      return addDays(delta);
    }
  }
  return null;
}

function prettyTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function prettyDate(iso) {
  const [y, mo, da] = iso.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1, da));
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

function parseName(text) {
  let name = String(text || '').trim()
    .replace(/^(?:my name is|the name is|name is|it'?s under|under the name(?: of)?|under|this is|it'?s|i'?m)\s+/i, '')
    .replace(/\s+(?:please|thanks|thank you)[.!]?$/i, '')
    .replace(/[.!]+$/, '')
    .trim();
  if (!name || /^(yes|yeah|no|nope|ok|okay|sure)$/i.test(name)) return null;
  if (/^\d+$/.test(name)) return null;
  // Spelled-out name: "A L E X" -> "Alex"
  if (/^(?:[a-z][\s,]+){2,}[a-z]$/i.test(name)) {
    const joined = name.replace(/[\s,]/g, '');
    name = joined[0].toUpperCase() + joined.slice(1).toLowerCase();
  }
  if (!/[a-z]/i.test(name)) return null;
  return name.slice(0, 60);
}

function newSession() {
  return {
    step: 'partySize', data: {}, booking: null, failures: 0,
    lastPrompt: greeting(), recorded: false, createdAt: Date.now(),
  };
}

function greeting() {
  return 'Thanks for calling Maple Street Bistro. I can book a table for you. How many people will be dining?';
}

function questionFor(session) {
  const d = session.data;
  switch (session.step) {
    case 'partySize': return 'How many people will be dining? You can say a number, or press it on your keypad.';
    case 'dateTime': return d.dateISO && !d.time
      ? `What time on ${prettyDate(d.dateISO)} would you like?`
      : 'What day and time would you like? For example, tomorrow at 7 PM.';
    case 'name': return 'What name should I put the reservation under?';
    case 'confirm': return 'Shall I book it? Please say yes or no.';
    case 'change': return 'What would you like to change: the party size, the day or time, the name, or shall I cancel?';
    default: return greeting();
  }
}

function reply(session, text, extra = {}) {
  session.lastPrompt = text;
  return { reply: text, done: false, ...extra };
}

function fail(session, hint) {
  session.failures += 1;
  if (session.failures >= MAX_FAILURES) {
    session.step = 'cancelled';
    return reply(session,
      'I am having trouble hearing you, so I have not booked anything. Please call back and try again. Goodbye.',
      { done: true, cancelled: true });
  }
  const lead = session.failures >= 2
    ? 'Sorry, I still did not catch that. '
    : 'Sorry, I did not catch that. ';
  return reply(session, lead + (hint || questionFor(session)));
}

function succeed(session) { session.failures = 0; }

function confirmPrompt(session) {
  const d = session.data;
  session.step = 'confirm';
  return reply(session,
    `Let me confirm: table for ${d.partySize} on ${prettyDate(d.dateISO)} at ${prettyTime(d.time)}, `
    + `under ${d.name}. Is that right, including the spelling of ${d.name}? Say yes to book, or no to change something.`);
}

/** After party/date/time is known-good, route to name or back to confirm. */
function advance(session, now, prefix = '') {
  const d = session.data;
  if (!d.partySize) { session.step = 'partySize'; return reply(session, prefix + questionFor(session)); }
  if (!d.dateISO || !d.time) { session.step = 'dateTime'; return reply(session, prefix + questionFor(session)); }
  const verdict = availabilityVerdict(session, now);
  if (verdict) return reply(session, prefix + verdict);
  if (!d.name) {
    session.step = 'name';
    return reply(session, `${prefix}${prettyTime(d.time)} on ${prettyDate(d.dateISO)} is available. ${questionFor(session)}`);
  }
  const r = confirmPrompt(session);
  if (prefix) r.reply = prefix + r.reply;
  session.lastPrompt = r.reply;
  return r;
}

/**
 * Returns a spoken problem (and fixes session state) when the chosen
 * date/time cannot be booked, else null.
 */
function availabilityVerdict(session, now) {
  const d = session.data;
  const today = isoLocal(now);
  if (d.dateISO < today) {
    const asked = prettyDate(d.dateISO);
    d.dateISO = null;
    session.step = 'dateTime';
    return `${asked} has already passed. What future day would you like?`;
  }
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (d.dateISO === today && d.time <= nowHHMM) {
    const later = getSlots(d.dateISO)
      .filter((s) => s.time > nowHHMM && d.partySize <= s.maxParty)
      .slice(0, 3).map((s) => prettyTime(s.time));
    const asked = prettyTime(d.time);
    d.time = null;
    session.step = 'dateTime';
    return later.length
      ? `${asked} today has already passed. I can still offer ${later.join(', ')} tonight, or another day. Which works?`
      : `${asked} today has already passed, and tonight is fully booked for ${d.partySize}. What other day works?`;
  }
  const check = checkAvailability(d.dateISO, d.time, d.partySize);
  if (check.available) return null;
  const asked = prettyTime(d.time);
  d.time = null;
  session.step = 'dateTime';
  if (!check.alternatives.length) {
    return `Sorry, we have no table for ${d.partySize} on ${prettyDate(d.dateISO)}. What other day works?`;
  }
  const alts = check.alternatives.map((s) => prettyTime(s.time)).join(', ');
  const why = check.reason === 'full'
    ? `${asked} is fully booked for ${d.partySize} people`
    : `we do not seat at ${asked}; seatings run every half hour from 5:30 to 9 PM`;
  return `Sorry, ${why}. I can offer ${alts} on ${prettyDate(d.dateISO)}. Which time works?`;
}

function book(session, now) {
  const d = session.data;
  const code = `MSB-${String(Math.abs(hash(`${d.name}|${d.dateISO}|${d.time}|${d.partySize}`)) % 100000).padStart(5, '0')}`;
  session.booking = {
    partySize: d.partySize, dateISO: d.dateISO, time: d.time, name: d.name,
    code, status: 'confirmed', sampleData: true, createdAt: now.toISOString(),
  };
  session.step = 'done';
  succeed(session);
  return reply(session,
    `You are booked. Table for ${d.partySize} on ${prettyDate(d.dateISO)} at ${prettyTime(d.time)} `
    + `under ${d.name}. Your confirmation code is ${code.split('').join(' ')}. See you then. Goodbye.`,
    { done: true, booking: session.booking });
}

function cancel(session) {
  session.step = 'cancelled';
  return reply(session, 'No problem, nothing is booked. Thanks for calling Maple Street Bistro. Goodbye.',
    { done: true, cancelled: true });
}

const CANCEL_RE = /\b(cancel|never ?mind|forget it|hang up|goodbye|bye|stop|quit|no thanks)\b/i;
const REPEAT_RE = /\b(repeat|say (?:that|it) again|what did you say|pardon|come again)\b/i;
const HUMAN_RE = /\b(talk|speak) to (?:a )?(?:person|human|agent|someone|staff|manager)\b|\breal person\b/i;

function handle(session, utterance, now = new Date(), meta = {}) {
  const d = session.data;
  let text = String(utterance || '').trim();
  if (meta.digits && !text) text = String(meta.digits).trim();

  if (session.step === 'done') {
    return reply(session, 'Your reservation is already complete. Goodbye.',
      { done: true, booking: session.booking });
  }
  if (session.step === 'cancelled') {
    return reply(session, 'Nothing is booked. Goodbye.', { done: true, cancelled: true });
  }

  // Not heard at all, or recognition confidence too low to trust.
  if (!text || (typeof meta.confidence === 'number' && meta.confidence > 0 && meta.confidence < 0.35)) {
    return fail(session);
  }

  if (REPEAT_RE.test(text)) {
    return reply(session, `Of course. ${session.lastPrompt || questionFor(session)}`);
  }
  if (HUMAN_RE.test(text)) {
    // Honest: no live transfer is wired up in this build. Never fake one.
    return reply(session,
      'I cannot transfer you to staff on this line yet, but I can finish this booking for you. '
      + questionFor(session));
  }
  if (/\b(help|what can you do|options|menu)\b/i.test(text) && session.step !== 'name') {
    return reply(session,
      'I can book a table: party size, day and time, then your name. You can say "change" or "cancel" at any point. '
      + questionFor(session));
  }
  // Explicit cancel anywhere (but a plain "no" at confirm means "change",
  // and "never mind" while choosing a change means "keep it as is").
  if (CANCEL_RE.test(text) && !/^no\b/i.test(text)
    && !(session.step === 'change' && /^never ?mind[.!]?$/i.test(text))) {
    return cancel(session);
  }

  // Change-of-mind party size mid-flow: "actually make it six people".
  if (session.step !== 'partySize'
    && /\b(actually|change|make it|instead)\b/i.test(text)) {
    const n = parsePartySize(text);
    if (n && n !== d.partySize) {
      if (n > MAX_PARTY) {
        return reply(session, `For groups over ${MAX_PARTY}, staff have to arrange it directly, so I cannot book ${n} here. `
          + questionFor(session));
      }
      d.partySize = n;
      succeed(session);
      return advance(session, now, `Updated to a table for ${n}. `);
    }
    const date = parseDate(text, now);
    const time = parseTime(text);
    if (date || time) {
      if (date) d.dateISO = date;
      if (time) d.time = time;
      succeed(session);
      return advance(session, now, 'Updated. ');
    }
    const nameMatch = text.match(/\bname (?:is|to)\s+(.+)$/i) || text.match(/\bunder\s+(.+)$/i);
    if (nameMatch && parseName(nameMatch[1])) {
      d.name = parseName(nameMatch[1]);
      succeed(session);
      return advance(session, now, `Updated the name to ${d.name}. `);
    }
  }

  switch (session.step) {
    case 'partySize': {
      const n = parsePartySize(text);
      if (!n) return fail(session, 'How many people will be dining? For example, "table for four", or press the number on your keypad.');
      if (n > MAX_PARTY) {
        return reply(session,
          `For groups over ${MAX_PARTY}, staff have to arrange it directly, so I cannot book ${n} on this line. `
          + 'Would a smaller table work, or shall I cancel?');
      }
      d.partySize = n;
      succeed(session);
      // One-shot callers: "Table for four tomorrow at 7 under Alex Chen".
      const date = parseDate(text, now);
      const time = parseTime(text);
      if (date) d.dateISO = date;
      if (time) d.time = time;
      const nameMatch = text.match(/\bunder\s+(.+)$/i);
      if (nameMatch && parseName(nameMatch[1])) d.name = parseName(nameMatch[1]);
      return advance(session, now, `A table for ${n}. `);
    }

    case 'dateTime': {
      const date = parseDate(text, now);
      const time = parseTime(text);
      if (!date && !time) {
        // Maybe they answered with a bare alternative time like "eight".
        const bare = text.match(/^\s*(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})\s*[.!]?\s*$/i);
        if (bare && d.dateISO) {
          d.time = dinnerHour(numValue(bare[1]), 0);
          succeed(session);
          return advance(session, now);
        }
        return fail(session);
      }
      if (date) d.dateISO = date;
      if (time) d.time = time;
      succeed(session);
      if (!d.dateISO) return reply(session, `Got ${prettyTime(d.time)}. Which day?`);
      if (!d.time) return reply(session, `Got ${prettyDate(d.dateISO)}. What time would you like?`);
      return advance(session, now);
    }

    case 'name': {
      const name = parseName(text);
      if (!name) return fail(session, 'What name should I put the reservation under? You can also spell it out, letter by letter.');
      d.name = name;
      succeed(session);
      return confirmPrompt(session);
    }

    case 'confirm': {
      if (meta.digits === '1' || text === '1') return book(session, now);
      if (meta.digits === '2' || text === '2') {
        session.step = 'change';
        return reply(session, `No problem, nothing is booked yet. ${questionFor(session)}`);
      }
      if (/^(yes|yeah|yep|sure|correct|book it|confirm|go ahead|sounds good|that'?s right|please do)\b/i.test(text)
        && !/\b(but|instead|change|actually)\b/i.test(text)) {
        return book(session, now);
      }
      if (/^(no|nope|not quite|wrong|change)\b/i.test(text)) {
        // "No, it's Alicia" carries its own correction; apply it directly.
        const nameFix = text.match(/\b(?:name is|under|it'?s)\s+(.+)$/i);
        if (nameFix && parseName(nameFix[1]) && !parseDate(text, now) && !parseTime(text)) {
          d.name = parseName(nameFix[1]);
          succeed(session);
          return advance(session, now, `Updated the name to ${d.name}. `);
        }
        // A bare no asks what to change.
        session.step = 'change';
        succeed(session);
        return reply(session, `No problem, nothing is booked yet. ${questionFor(session)}`);
      }
      return fail(session, 'Shall I book it? Please say yes, or no to change something.');
    }

    case 'change': {
      if (/\b(party|people|guests|number|size|how many)\b/i.test(text)) {
        session.step = 'partySize';
        d.partySize = null;
        return reply(session, questionFor(session));
      }
      if (/\b(day|date|time|when)\b/i.test(text)) {
        session.step = 'dateTime';
        d.time = null;
        return reply(session, 'What day and time would you prefer instead?');
      }
      if (/\bname\b/i.test(text)) {
        session.step = 'name';
        d.name = null;
        return reply(session, questionFor(session));
      }
      if (/^(nothing|never ?mind|keep it|book it|it'?s fine|all good)\b/i.test(text)) {
        return confirmPrompt(session);
      }
      // Direct correction without naming the field, e.g. "Friday at 8".
      const date = parseDate(text, now);
      const time = parseTime(text);
      if (date || time) {
        if (date) d.dateISO = date;
        if (time) d.time = time;
        succeed(session);
        return advance(session, now, 'Updated. ');
      }
      const n = parsePartySize(text);
      if (n && n <= MAX_PARTY) {
        d.partySize = n;
        succeed(session);
        return advance(session, now, `Updated to a table for ${n}. `);
      }
      return fail(session);
    }

    default:
      return cancel(session);
  }
}

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

module.exports = {
  newSession, greeting, handle, parsePartySize, parseTime, parseDate,
  parseName, prettyTime, prettyDate, MAX_PARTY,
};
