// Assistant tasks for AI command mode: alarms, timers, reminders, the time,
// date and battery read from this computer, sums, quick notes, and an exact
// volume or brightness.
//
// The rule here is "understand, then do, never pretend":
//  - The AI only says WHAT the user asked for, as plain fields (a clock time
//    as spoken, a number of minutes). It never works out a date, a sum or a
//    fact itself. Every clock calculation, sum and reading is done here.
//  - A time that could mean morning or evening is asked about, not guessed.
//  - What is said back is built from what was really saved or read, so the
//    assistant cannot claim an alarm that does not exist.

const path = require('node:path');
const { randomUUID } = require('node:crypto');

const KINDS = Object.freeze(['alarm', 'timer', 'reminder']);
const MAX_ITEMS = 50;
const MAX_TIMER_SECONDS = 24 * 60 * 60;
const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;
const TICK_MS = 20000;
// Something due while the app was closed is reported as missed, not rung.
const MISSED_AFTER_MS = 90 * 1000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const tidy = (value, max) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const whole = value => { const number = typeof value === 'string' && /^\d{1,6}(?:\.\d+)?$/.test(value.trim()) ? Number(value) : value; return typeof number === 'number' && Number.isFinite(number) && number >= 0 ? number : null; };
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const two = value => String(value).padStart(2, '0');
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// ---- Saying times -----------------------------------------------------------

function sayClock(ms) {
  const date = new Date(ms);
  const hour = date.getHours();
  return `${hour % 12 || 12}:${two(date.getMinutes())} ${hour < 12 ? 'AM' : 'PM'}`;
}

function sayDay(ms, now) {
  const date = new Date(ms), today = new Date(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  if (sameDay(date, today)) return 'today';
  const full = `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return sameDay(date, tomorrow) ? `tomorrow, ${full}` : `on ${full}${date.getFullYear() === today.getFullYear() ? '' : ' ' + date.getFullYear()}`;
}

const sayWhen = (ms, now) => `${sayClock(ms)} ${sayDay(ms, now)}`;

function sayDuration(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const days = Math.floor(total / 86400), hours = Math.floor(total % 86400 / 3600), minutes = Math.floor(total % 3600 / 60), rest = total % 60;
  const parts = [days && plural(days, 'day'), hours && plural(hours, 'hour'), minutes && plural(minutes, 'minute'), (rest || !total) && plural(rest, 'second')].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(' ')} and ${parts.at(-1)}` : parts[0];
}

// The line the AI is given so it can tell "tomorrow" and "Friday" apart. It
// still never does the clock arithmetic itself.
function clockLine(now) {
  const date = new Date(now);
  return `${WEEKDAYS[date.getDay()]} ${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}, ${two(date.getHours())}:${two(date.getMinutes())}`;
}

// ---- Reading what was asked -------------------------------------------------

// A clock time as spoken ("7", "7:30", "19:30", "730") with "am", "pm" or
// nothing. `sure` is false when it could be morning or evening.
function readClock(time, ampm) {
  const text = tidy(String(time ?? ''), 12).toLowerCase();
  const found = /^(\d{1,2})(?:[:. ]?(\d{2}))?$/.exec(text);
  if (!found) return null;
  let hour = Number(found[1]);
  const minute = found[2] ? Number(found[2]) : 0;
  if (minute > 59 || hour > 23) return null;
  const half = /^a/.test(String(ampm || '').toLowerCase()) ? 'am' : /^p/.test(String(ampm || '').toLowerCase()) ? 'pm' : '';
  if (half) {
    // "19:30 pm" is simply 19:30; "0:30 am" is half past midnight.
    if (hour > 12) return half === 'pm' ? { hour, minute, sure: true } : null;
    if (hour === 0) return half === 'am' ? { hour, minute, sure: true } : null;
    hour = half === 'am' ? hour % 12 : hour % 12 + 12;
    return { hour, minute, sure: true };
  }
  return { hour, minute, sure: hour === 0 || hour > 12 };
}

function readDate(value) {
  const text = tidy(String(value ?? ''), 20).toLowerCase();
  if (!text || text === 'null' || text === 'none') return { day: null };
  if (text === 'today' || text === 'tonight') return { day: 'today' };
  if (text === 'tomorrow') return { day: 'tomorrow' };
  const found = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (!found) return null;
  const [year, month, date] = [Number(found[1]), Number(found[2]), Number(found[3])];
  const made = new Date(year, month - 1, date);
  // "2026-02-31" is not a day; it must not quietly become the 3rd of March.
  if (made.getFullYear() !== year || made.getMonth() !== month - 1 || made.getDate() !== date) return null;
  return { day: `${year}-${two(month)}-${two(date)}` };
}

function readSpan(value, maxSeconds) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const parts = ['days', 'hours', 'minutes', 'seconds'].map(key => (value[key] === undefined || value[key] === null ? 0 : whole(value[key])));
  if (parts.includes(null)) return null;
  const seconds = Math.round(parts[0] * 86400 + parts[1] * 3600 + parts[2] * 60 + parts[3]);
  return seconds >= 1 && seconds <= maxSeconds ? seconds : null;
}

// Works out the moment a clock time means, from this computer's own clock.
// Returns { at } or { error }. `fixedDay` is what the user said, if anything.
function resolveMoment({ hour, minute, day }, now) {
  const today = new Date(now);
  if (!day) {
    const at = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, minute, 0, 0);
    if (at.getTime() <= now) at.setDate(at.getDate() + 1);
    return { at: at.getTime() };
  }
  let at;
  if (day === 'today') at = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, minute, 0, 0);
  else if (day === 'tomorrow') at = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, hour, minute, 0, 0);
  else { const [year, month, date] = day.split('-').map(Number); at = new Date(year, month - 1, date, hour, minute, 0, 0); }
  if (at.getTime() <= now) return { error: day === 'today' ? `${sayClock(at.getTime())} has already passed today. Say the time again, or say tomorrow.` : 'That date and time have already passed.' };
  if (at.getTime() - now > MAX_AHEAD_MS) return { error: 'That is more than a year away. I can set it up to one year ahead.' };
  return { at: at.getTime() };
}

const askHalf = clock => ({ type: 'ask', question: `Is that ${clock.hour % 12 || 12}:${two(clock.minute)} in the morning or in the evening?` });

// What the AI is told it may reply with. Shown inside the command router's
// prompt (see buildIntentMessages in pc-actions.cjs).
const TASK_ACTIONS = [
  'Assistant tasks. Give only what the user said; this computer works out the real date and time itself, so never calculate a clock time, a date, a sum or a fact yourself:',
  '{"action":"alarm","time":"7:30","ampm":"am"|"pm"|null,"date":"today"|"tomorrow"|"YYYY-MM-DD"|null,"repeat":"once"|"daily","label":"..."}  set an alarm or a wake-up call. "time" is the clock time exactly as spoken. "ampm" is "am" or "pm" only when the user said it or their words settle it ("in the morning", "tonight", "noon" is 12:00 pm, "midnight" is 12:00 am); null when they did not say. "date" is null unless they named a day. "label" is what the alarm is for, or "".',
  '{"action":"timer","hours":0,"minutes":10,"seconds":0,"label":"..."}  a countdown ("timer for ten minutes", "tell me when 45 seconds are up").',
  '{"action":"reminder","text":"call the bank","time":"5:00","ampm":"pm","date":null}  remind the user of something at a clock time, or {"action":"reminder","text":"...","after":{"days":0,"hours":0,"minutes":20}} after a stretch of time ("in 20 minutes"). "text" is the thing to be reminded of, in the user’s words. When they did not say when, reply with "ask".',
  '{"action":"schedule","do":"list"|"cancel","which":"alarm"|"timer"|"reminder"|"all","all":false,"time":null,"ampm":null,"match":""}  list what is set ("what alarms do I have", "how long is left on my timer") or cancel it. For cancel, "all" is true only when they said all or every; "time" and "ampm" pick one by its clock time; "match" picks one by a word of its label or text.',
  '{"action":"tell","what":"time"|"date"|"battery"}  the current time, today’s date or day, or the battery level. Always use this for those questions: the answer is read from the computer, never from your memory.',
  '{"action":"calculate","expression":"(1200*18)/100"}  arithmetic the user wants worked out. Write the sum with digits and only + - * / ^ ( ) and decimal points: "15 percent of 200" is "200*15/100". The computer does the sum; never give the result yourself.',
  '{"action":"level","what":"volume"|"brightness","percent":40}  set the volume or the screen brightness to an exact level from 0 to 100. For "louder", "quieter" or "mute" with no number use the system action instead.',
  '{"action":"note","text":"..."}  save a quick note for later ("note that the gate code is 4471", "take a note"). "text" is the note in the user’s own words.',
].join('\n');

// Turns the AI's reply into a checked task, { type: 'ask' } when a detail is
// missing, or null when it is not one of these tasks or cannot be trusted.
function readTaskReply(reply) {
  if (!reply || typeof reply !== 'object') return null;
  const action = tidy(reply.action, 20).toLowerCase();
  const label = tidy(reply.label, 80).replace(/[“”"]/g, '');
  if (action === 'alarm') {
    const clock = readClock(reply.time, reply.ampm), date = readDate(reply.date);
    if (!clock) return { type: 'ask', question: 'What time should I set the alarm for?' };
    if (!date) return { type: 'ask', question: 'Which day should I set the alarm for?' };
    if (!clock.sure) return askHalf(clock);
    return { type: 'alarm', hour: clock.hour, minute: clock.minute, day: date.day, repeat: tidy(reply.repeat, 10).toLowerCase() === 'daily' ? 'daily' : 'once', label };
  }
  if (action === 'timer') {
    const seconds = readSpan(reply, MAX_TIMER_SECONDS);
    return seconds ? { type: 'timer', seconds, label } : { type: 'ask', question: 'How long should the timer run? I can set one up to 24 hours.' };
  }
  if (action === 'reminder') {
    const text = tidy(reply.text, 200).replace(/[“”"]/g, '');
    if (!text) return { type: 'ask', question: 'What should I remind you about?' };
    if (reply.after && typeof reply.after === 'object') {
      const seconds = readSpan(reply.after, MAX_AHEAD_MS / 1000);
      return seconds ? { type: 'reminder', text, seconds } : { type: 'ask', question: 'When should I remind you?' };
    }
    const clock = readClock(reply.time, reply.ampm), date = readDate(reply.date);
    if (!clock || !date) return { type: 'ask', question: 'When should I remind you?' };
    if (!clock.sure) return askHalf(clock);
    return { type: 'reminder', text, hour: clock.hour, minute: clock.minute, day: date.day };
  }
  if (action === 'schedule') {
    const mode = tidy(reply.do, 10).toLowerCase(), which = tidy(reply.which, 10).toLowerCase().replace(/s$/, '');
    if (!['list', 'cancel'].includes(mode) || ![...KINDS, 'all'].includes(which)) return null;
    const clock = reply.time ? readClock(reply.time, reply.ampm) : null;
    return { type: 'schedule', do: mode, which, all: reply.all === true, ...(clock ? { clock } : {}), match: tidy(reply.match, 60).toLowerCase() };
  }
  if (action === 'tell') { const what = tidy(reply.what, 10).toLowerCase(); return ['time', 'date', 'battery'].includes(what) ? { type: 'tell', what } : null; }
  if (action === 'calculate') { const expression = tidy(reply.expression, 200); return expression ? { type: 'calculate', expression } : null; }
  if (action === 'level') {
    const what = tidy(reply.what, 12).toLowerCase(), percent = whole(reply.percent);
    if (!['volume', 'brightness'].includes(what)) return null;
    if (percent === null || percent > 100) return { type: 'ask', question: `What level should the ${what} be, from 0 to 100?` };
    return { type: 'level', what, percent: Math.round(percent) };
  }
  if (action === 'note') { const text = tidy(reply.text, 2000); return text ? { type: 'note', text } : { type: 'ask', question: 'What should the note say?' }; }
  return null;
}

// ---- Sums -------------------------------------------------------------------

// Works out + - * / ^ and brackets. Nothing is ever evaluated as code.
function calculate(expression) {
  const text = String(expression || '').replace(/[×xX]/g, '*').replace(/[÷]/g, '/').replace(/[−–]/g, '-').replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\s+/g, '');
  if (!text || text.length > 200 || !/^[\d.+\-*/^()]+$/.test(text)) throw new Error('I can only work out sums with numbers and + - × ÷.');
  let at = 0, depth = 0;
  const fail = () => { throw new Error('That sum does not make sense to me. Say it again?'); };
  function number() {
    if (text[at] === '(') {
      if (++depth > 40) fail();
      at += 1; const value = sum(); if (text[at] !== ')') fail(); at += 1; depth -= 1; return value;
    }
    const found = /^(?:\d+\.?\d*|\.\d+)/.exec(text.slice(at));
    if (!found) fail();
    at += found[0].length;
    return Number(found[0]);
  }
  function signed() { if (text[at] === '-') { at += 1; return -signed(); } if (text[at] === '+') { at += 1; return signed(); } return power(); }
  function power() { const base = number(); if (text[at] === '^') { at += 1; return base ** signed(); } return base; }
  function product() {
    let value = signed();
    while (text[at] === '*' || text[at] === '/') {
      const divide = text[at] === '/'; at += 1;
      const next = signed();
      if (divide && next === 0) throw new Error('That divides by zero, so there is no answer.');
      value = divide ? value / next : value * next;
    }
    return value;
  }
  function sum() { let value = product(); while (text[at] === '+' || text[at] === '-') { const minus = text[at] === '-'; at += 1; const next = product(); value = minus ? value - next : value + next; } return value; }
  const value = sum();
  if (at !== text.length) fail();
  if (!Number.isFinite(value)) throw new Error('That number is too large to work out.');
  const rounded = Number(value.toPrecision(12));
  return { value: rounded, shown: text.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/([+\-^])/g, ' $1 ').replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim() };
}

const sayNumber = value => (Math.abs(value) >= 1e15 || (value !== 0 && Math.abs(value) < 1e-6) ? String(value) : String(value).replace(/^(-?\d+)(\.\d+)?$/, (_all, int, frac = '') => int.replace(/\B(?=(\d{3})+$)/g, ',') + frac));

// ---- Fixed phrases (used when no AI provider can be reached) ---------------

const NUMBER_WORDS = Object.freeze({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, fifty: 50, sixty: 60, ninety: 90 });
const COUNT = `(?:\\d{1,4}(?:\\.\\d)?|${Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join('|')})`;
const UNIT = '(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?)';

// "10 minutes", "an hour and a half", "1 hour 30 minutes", "half an hour".
function spokenSpan(phrase) {
  let text = ` ${phrase.trim()} `.replace(/ half an hour /, ' 30 minutes ').replace(/ (\S+) and a half (hours?|minutes?) /, (_all, count, unit) => { const base = NUMBER_WORDS[count] ?? Number(count); return Number.isFinite(base) ? ` ${base * 2 + 1} half-${unit} ` : _all; }).replace(/ (an?|one) (hour|minute) and a half /, (_all, _count, unit) => ` 3 half-${unit} `).trim();
  const span = { days: 0, hours: 0, minutes: 0, seconds: 0 };
  const piece = new RegExp(`^(${COUNT}) ?(half-)?(${UNIT})(?: and | )?`);
  let seen = false;
  while (text) {
    const found = piece.exec(text);
    if (!found) return null;
    const count = (NUMBER_WORDS[found[1]] ?? Number(found[1])) * (found[2] ? 0.5 : 1);
    const unit = found[3][0] === 'd' ? 'days' : found[3][0] === 'h' ? 'hours' : found[3][0] === 'm' ? 'minutes' : 'seconds';
    span[unit] += count;
    text = text.slice(found[0].length).trim();
    seen = true;
  }
  return seen ? span : null;
}

// "7 30 pm tomorrow", "6:30 in the morning", "noon", "19:30".
function spokenClock(phrase) {
  let text = ` ${phrase.trim()} `;
  let day = null;
  if (/ tomorrow /.test(text)) day = 'tomorrow';
  else if (/ (?:today|tonight|this (?:morning|afternoon|evening)) /.test(text)) day = 'today';
  let ampm = / (?:in the |this |tomorrow )?morning /.test(text) ? 'am' : / (?:tonight|(?:in the |this |tomorrow |at )?(?:afternoon|evening|night)) /.test(text) ? 'pm' : null;
  text = text.replace(/ (?:tomorrow|today|tonight|(?:in the |this |at )?(?:morning|afternoon|evening|night)) /g, ' ').replace(/ (?:tomorrow|today|tonight|(?:in the |this |at )?(?:morning|afternoon|evening|night)) /g, ' ').trim().replace(/^(?:at|for|by) /, '');
  if (text === 'noon' || text === '12 noon') return { time: '12:00', ampm: 'pm', date: day };
  if (text === 'midnight' || text === '12 midnight') return { time: '12:00', ampm: 'am', date: day };
  const found = /^(\d{1,2})(?:[:. ](\d{2}))?(?: ?o'?clock)?(?: ?(a\.?m\.?|p\.?m\.?))?$/.exec(text);
  if (!found) return null;
  if (found[3]) ampm = found[3][0] === 'a' ? 'am' : 'pm';
  // "12 at night" is midnight, not noon.
  if (!found[3] && ampm === 'pm' && Number(found[1]) === 12 && / night /.test(` ${phrase} `)) ampm = 'am';
  return { time: `${Number(found[1])}:${found[2] || '00'}`, ampm, date: day };
}

const sentence = text => text.charAt(0).toUpperCase() + text.slice(1);

// Reads a spoken request (already lower-cased, without punctuation) as one of
// the tasks above. Returns the same checked shape as readTaskReply, or null.
function parseTask(spoken) {
  const text = String(spoken || '').trim();
  if (!text) return null;
  let match;
  if (/^(?:what(?:'s| is) the time|what time is it|what(?:'s| is) the time now|what time is it now|tell me the time|current time)$/.test(text)) return { type: 'tell', what: 'time' };
  if (/^(?:what(?:'s| is) (?:the |today's )?date(?: today)?|what day is it(?: today)?|what(?:'s| is) today|tell me the date|today's date)$/.test(text)) return { type: 'tell', what: 'date' };
  if (/^(?:what(?:'s| is) (?:the |my )?battery(?: level| percentage| status)?|how much battery (?:is left|do i have)(?: left)?|battery (?:level|percentage|status)|check (?:the |my )?battery)$/.test(text)) return { type: 'tell', what: 'battery' };

  if ((match = text.match(/^(?:set |change |put |turn |make )?(?:the |my )?(volume|sound|(?:screen )?brightness) (?:to |at )?(\d{1,3}) ?(?:%|percent)?$/))) {
    const percent = Number(match[2]);
    return percent <= 100 ? { type: 'level', what: /bright/.test(match[1]) ? 'brightness' : 'volume', percent } : null;
  }

  if ((match = text.match(/^(?:cancel|delete|remove|stop|turn off|switch off|clear|dismiss) (all )?(?:of )?(?:my |the )?(?:(.+?) )?(alarms?|timers?|reminders?)(?: (?:for|at) (.+))?$/)) && (!match[2] || /^\d/.test(match[2]))) {
    const clock = match[4] || match[2] ? spokenClock(match[4] || match[2]) : null;
    if ((match[4] || match[2]) && !clock) return null;
    const read = clock ? readClock(clock.time, clock.ampm) : null;
    return { type: 'schedule', do: 'cancel', which: match[3].replace(/s$/, ''), all: Boolean(match[1]) || (/s$/.test(match[3]) && !read), ...(read ? { clock: read } : {}), match: '' };
  }
  if ((match = text.match(/^(?:what|which|show|list|tell me|do i have)(?: me)?(?: are)?(?: my| any| the| all)* (alarms?|timers?|reminders?)(?: do i have| are set| have i set| i have| set)?$/)) || (match = text.match(/^how (?:long|much time) is left (?:on|in) (?:my |the )?(timer)$/))) {
    return { type: 'schedule', do: 'list', which: match[1].replace(/s$/, ''), all: false, match: '' };
  }

  // Alarms: "set an alarm for 7 am", "wake me up at 6:30 tomorrow morning".
  if ((match = text.match(/^(?:(?:set|create|add|put|make|keep|schedule) )?(?:an? |the |my |one )?(?:(daily|every ?day) )?alarm(?: clock)? (?:for |at |of |to )?(.+)$/)) || (match = text.match(/^()wake me(?: up)? (?:at |by |around )?(.+)$/))) {
    const daily = Boolean(match[1]) || / (?:every ?day|daily|each day)$/.test(match[2]);
    const clock = spokenClock(match[2].replace(/ (?:every ?day|daily|each day)$/, ''));
    if (!clock) return { type: 'ask', question: 'What time should I set the alarm for?' };
    return readTaskReply({ action: 'alarm', ...clock, repeat: daily ? 'daily' : 'once', label: '' });
  }
  if (/^(?:set|create|add|put|make) (?:an? |the |my )?alarm$/.test(text)) return { type: 'ask', question: 'What time should I set the alarm for?' };

  // Timers: "set a timer for 10 minutes", "5 minute timer".
  if ((match = text.match(/^(?:(?:set|start|create|add|put|make|run) )?(?:an? |the |my )?(?:timer|countdown)(?: for| of| to)? (.+)$/)) || (match = text.match(/^(?:(?:set|start|create|add|put|make|run) )?(.+?) (?:timer|countdown)$/))) {
    const span = spokenSpan(match[1]) || spokenSpan(match[1].replace(/^(?:an?|the|my) /, ''));
    if (span) return readTaskReply({ action: 'timer', ...span, label: '' });
  }
  if (/^(?:set|start|create|add|put|make|run) (?:an? |the |my )?(?:timer|countdown)$/.test(text)) return { type: 'ask', question: 'How long should the timer run? I can set one up to 24 hours.' };

  // Reminders: "remind me to call mom in 20 minutes", "remind me at 5 pm to ...".
  if ((match = text.match(/^(?:set (?:a |me a )?reminder|remind me) (.+)$/))) {
    const rest = match[1];
    const body = value => value.replace(/^(?:to|about|that|for) /, '').trim();
    let found;
    if ((found = rest.match(/^(.+?) (?:in|after) (.+)$/)) && spokenSpan(found[2])) return readTaskReply({ action: 'reminder', text: sentence(body(found[1])), after: spokenSpan(found[2]) });
    if ((found = rest.match(/^(?:in|after) (.+?) (?:to|about|that) (.+)$/)) && spokenSpan(found[1])) return readTaskReply({ action: 'reminder', text: sentence(found[2]), after: spokenSpan(found[1]) });
    if ((found = rest.match(/^(.+?) ((?:(?:today|tomorrow|tonight) )?(?:at|by) .+)$/)) && spokenClock(found[2])) return readTaskReply({ action: 'reminder', text: sentence(body(found[1])), ...spokenClock(found[2]) });
    if ((found = rest.match(/^((?:(?:today|tomorrow|tonight) )?(?:at|by) .+?) (?:to|about|that) (.+)$/)) && spokenClock(found[1])) return readTaskReply({ action: 'reminder', text: sentence(found[2]), ...spokenClock(found[1]) });
    return body(rest) ? { type: 'ask', question: 'When should I remind you?' } : { type: 'ask', question: 'What should I remind you about?' };
  }

  if ((match = text.match(/^(?:(?:take|save|add|make|keep) (?:a |this |one )?(?:quick )?note|note down|note that|make a note)(?: that| saying| of| down)? (.+)$/))) return { type: 'note', text: sentence(match[1]) };

  // Sums said plainly: "what is 12 times 15", "calculate 1200 divided by 7".
  if ((match = text.match(/^(?:what(?:'s| is)|calculate|compute|work out|how much is) (.+)$/))) {
    const sum = match[1].replace(/ (?:times|multiplied by|into) /g, '*').replace(/ (?:divided by|over) /g, '/').replace(/ plus /g, '+').replace(/ minus /g, '-').replace(/ (?:to the power of|raised to) /g, '^').replace(/(\d+(?:\.\d+)?) ?(?:%|percent) of (\d+(?:\.\d+)?)/g, '($2*$1/100)').replace(/ /g, '');
    if (/^[\d.+\-*/^()x×÷]+$/.test(sum) && /\d[+\-*/^x×÷(]+\d/.test(sum)) return { type: 'calculate', expression: sum };
  }
  return null;
}

// ---- Doing it ---------------------------------------------------------------

// `io` is fs.promises. `ring(item, { missed })` is called when something is
// due. `battery`, `setVolume`, `setBrightness` and `saveNote` are how this
// computer is read and changed; each may be left out, and the task then says
// honestly that it is not available.
function createAssistantTasks({ file, io, ring = () => {}, ringing = () => '', silence = () => 0, battery = null, setVolume = null, setBrightness = null, saveNote = null, log = () => {}, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  let items = null, timer = null, started = false;
  let queue = Promise.resolve();
  const serial = action => { const result = queue.then(action); queue = result.catch(() => undefined); return result; };

  const valid = row => row && typeof row.id === 'string' && KINDS.includes(row.kind) && Number.isFinite(row.at) && typeof row.label === 'string';
  async function readFile() {
    let raw;
    try { raw = await io.readFile(file, 'utf8'); } catch (error) { if (error && error.code === 'ENOENT') return []; throw error; }
    try { const parsed = JSON.parse(raw); return (Array.isArray(parsed?.items) ? parsed.items : []).filter(valid).slice(0, MAX_ITEMS); } catch { return []; }
  }
  async function load() { if (!items) items = await readFile(); return items; }
  async function save(next) {
    await io.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await io.writeFile(temp, JSON.stringify({ version: 1, items: next }), { encoding: 'utf8' });
    await io.rename(temp, file);
    items = next;
  }

  function arm() {
    if (timer !== null) { clearTimer(timer); timer = null; }
    if (!started || !items || !items.length) return;
    const next = Math.min(...items.map(item => item.at));
    // Short hops, so a sleeping laptop or a changed clock is noticed quickly.
    timer = setTimer(() => { timer = null; void serial(check).catch(() => undefined); }, Math.max(0, Math.min(next - now(), TICK_MS)));
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  async function check() {
    const list = await load(), moment = now();
    const due = list.filter(item => item.at <= moment);
    if (due.length) {
      const kept = list.filter(item => item.at > moment);
      for (const item of due) {
        if (item.repeat !== 'daily') continue;
        const again = new Date(item.at);
        do again.setDate(again.getDate() + 1); while (again.getTime() <= moment);
        kept.push({ ...item, at: again.getTime() });
      }
      try { await save(kept); } catch { items = kept; }
      for (const item of due) {
        const missed = moment - item.at > MISSED_AFTER_MS;
        log('assistant.due', 'info', { kind: item.kind, missed });
        try { ring({ ...item }, { missed }); } catch { /* the next one still rings */ }
      }
    }
    arm();
  }

  function describe(item, moment) {
    if (item.kind === 'timer') return `${item.seconds ? sayDuration(item.seconds) : 'a while'}${item.label ? ` (${item.label})` : ''} with ${sayDuration(Math.max(1, (item.at - moment) / 1000))} left`;
    const when = item.repeat === 'daily' ? `${sayClock(item.at)} every day` : sayWhen(item.at, moment);
    return item.kind === 'reminder' ? `“${item.label}” at ${when}` : `${when}${item.label ? ` (${item.label})` : ''}`;
  }
  const join = parts => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]);

  // Saves one new item and reads the file back, so "set" is only ever said
  // about something that is really stored.
  async function add(item) {
    const list = await load();
    if (list.length >= MAX_ITEMS) throw new Error(`You already have ${MAX_ITEMS} alarms, timers and reminders. Cancel one first.`);
    const twin = list.find(other => other.kind === item.kind && other.at === item.at && other.label === item.label && item.kind !== 'timer');
    if (twin) return { item: twin, existed: true };
    const row = { id: randomUUID(), repeat: 'once', label: '', createdAt: now(), ...item };
    await save([...list, row]);
    const stored = (await readFile()).find(other => other.id === row.id && other.at === row.at);
    if (!stored) { items = null; throw new Error(`I could not save the ${item.kind}, so it is not set.`); }
    arm();
    log('assistant.set', 'info', { kind: row.kind, repeat: row.repeat });
    return { item: stored, existed: false };
  }

  async function perform(intent) {
    const moment = now();
    if (intent.type === 'alarm') {
      const when = resolveMoment(intent, moment);
      if (when.error) return { ok: false, message: when.error };
      const { item, existed } = await add({ kind: 'alarm', at: when.at, repeat: intent.repeat === 'daily' ? 'daily' : 'once', label: intent.label || '' });
      const named = item.label ? ` “${item.label}”` : '';
      if (existed) return { ok: true, message: `You already have an alarm${named} for ${sayWhen(item.at, moment)}.` };
      return { ok: true, message: item.repeat === 'daily' ? `Daily alarm${named} set for ${sayClock(item.at)}, starting ${sayDay(item.at, moment)}.` : `Alarm${named} set for ${sayWhen(item.at, moment)}.` };
    }
    if (intent.type === 'timer') {
      const { item } = await add({ kind: 'timer', at: moment + intent.seconds * 1000, seconds: intent.seconds, label: intent.label || '' });
      return { ok: true, message: `Timer set for ${sayDuration(intent.seconds)}. It ends at ${sayClock(item.at)}.` };
    }
    if (intent.type === 'reminder') {
      const when = intent.seconds ? { at: moment + intent.seconds * 1000 } : resolveMoment(intent, moment);
      if (when.error) return { ok: false, message: when.error };
      const { item, existed } = await add({ kind: 'reminder', at: when.at, label: intent.text });
      return { ok: true, message: `${existed ? 'You already have a reminder' : 'Reminder set'} for ${sayWhen(item.at, moment)}: ${item.label}.` };
    }
    if (intent.type === 'schedule') {
      const list = (await load()).filter(item => intent.which === 'all' || item.kind === intent.which).sort((a, b) => a.at - b.at);
      const word = intent.which === 'all' ? 'alarms, timers or reminders' : `${intent.which}s`;
      if (intent.do === 'list') {
        if (!list.length) return { ok: true, message: `You have no ${word} set.` };
        const one = intent.which === 'all' ? null : intent.which;
        const parts = list.map(item => (one ? describe(item, moment) : `${item.kind === 'alarm' ? 'an' : 'a'} ${item.kind} for ${describe(item, moment)}`));
        return { ok: true, message: one ? `You have ${plural(list.length, one)}: ${join(parts)}.` : `You have ${join(parts)}.` };
      }
      // One that is ringing right now is what "stop the alarm" means: it has
      // already left the list, so stop the sound rather than say there is none.
      const live = intent.clock || intent.match ? '' : String(ringing() || '');
      if (live && (intent.which === 'all' || intent.which === live)) silence();
      if (live && (intent.which === 'all' || intent.which === live) && (!list.length || !intent.all)) {
        log('assistant.silence', 'info', { kind: live });
        return { ok: true, message: `${live === 'alarm' ? 'Alarm' : live === 'timer' ? 'Timer' : 'Reminder'} stopped.` };
      }
      if (!list.length) return { ok: false, message: `You have no ${word} to cancel.` };
      let chosen = list;
      if (!intent.all) {
        if (intent.clock) chosen = chosen.filter(item => { const at = new Date(item.at); return at.getMinutes() === intent.clock.minute && (intent.clock.sure ? at.getHours() === intent.clock.hour : at.getHours() % 12 === intent.clock.hour % 12); });
        if (intent.match) chosen = chosen.filter(item => item.label.toLowerCase().includes(intent.match));
        if (!chosen.length) return { ok: false, message: `I could not find that one. You have ${join(list.map(item => describe(item, moment)))}.` };
        // More than one fits: say which exist rather than cancel the wrong one.
        if (chosen.length > 1) return { ok: true, ask: true, message: `You have ${chosen.length}: ${join(chosen.map(item => describe(item, moment)))}. Which one should I cancel? Or say cancel all.` };
      }
      const gone = new Set(chosen.map(item => item.id));
      await save((await load()).filter(item => !gone.has(item.id)));
      arm();
      log('assistant.cancel', 'info', { count: chosen.length });
      return { ok: true, message: chosen.length === 1 ? `Cancelled your ${chosen[0].kind === 'timer' ? 'timer' : `${chosen[0].kind} for ${describe(chosen[0], moment)}`}.` : `Cancelled ${chosen.length} ${word}.` };
    }
    if (intent.type === 'tell') {
      const date = new Date(moment);
      if (intent.what === 'time') return { ok: true, message: `It is ${sayClock(moment)}.` };
      if (intent.what === 'date') return { ok: true, message: `Today is ${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}.` };
      if (typeof battery !== 'function') return { ok: false, message: 'I cannot read the battery on this computer.' };
      const state = await battery();
      if (!state || !Number.isFinite(state.percent)) return { ok: true, message: 'This computer has no battery; it runs on mains power.' };
      return { ok: true, message: `The battery is at ${Math.round(state.percent)}%${state.charging === true ? ' and plugged in' : state.charging === false ? ', running on battery' : ''}.` };
    }
    if (intent.type === 'calculate') {
      const { value, shown } = calculate(intent.expression);
      return { ok: true, message: `${shown} = ${sayNumber(value)}` };
    }
    if (intent.type === 'level') {
      const change = intent.what === 'volume' ? setVolume : setBrightness;
      if (typeof change !== 'function') return { ok: false, message: `I cannot set the ${intent.what} on this computer.` };
      const actual = await change(intent.percent);
      // Where the real level can be read back, that is what is reported.
      return { ok: true, message: Number.isFinite(actual) ? `The ${intent.what} is now at ${Math.round(actual)}%.` : `Set the ${intent.what} to about ${intent.percent}%.` };
    }
    if (intent.type === 'note') {
      if (typeof saveNote !== 'function') return { ok: false, message: 'Notes are not available right now.' };
      await saveNote(intent.text);
      return { ok: true, message: 'Saved to your notes.' };
    }
    return null;
  }

  return Object.freeze({
    handles: type => ['alarm', 'timer', 'reminder', 'schedule', 'tell', 'calculate', 'level', 'note'].includes(type),
    // Carries out one checked task. Always answers with what really happened.
    act(intent) {
      return serial(async () => {
        try { return (await perform(intent)) || { ok: false, message: 'I cannot do that yet.' }; }
        catch (error) { log('assistant.failed', 'warn', { type: intent && intent.type }); return { ok: false, message: String(error && error.message || 'That did not work').slice(0, 240) }; }
      });
    },
    // Loads what was saved, reports anything missed while closed, and starts watching the clock.
    start() { started = true; return serial(check).catch(() => undefined); },
    stop() { started = false; if (timer !== null) { clearTimer(timer); timer = null; } },
    // Looks at the clock now (after the computer wakes from sleep, say).
    refresh() { return started ? serial(check).catch(() => undefined) : Promise.resolve(); },
    list: () => serial(async () => (await load()).map(item => ({ ...item })).sort((a, b) => a.at - b.at)),
  });
}

module.exports = { createAssistantTasks, readTaskReply, parseTask, calculate, readClock, resolveMoment, clockLine, sayClock, sayWhen, sayDuration, TASK_ACTIONS, KINDS };
