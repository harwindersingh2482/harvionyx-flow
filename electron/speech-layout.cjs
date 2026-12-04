// Align timing to the actual transcript. Never rebuild text from word labels:
// providers often omit punctuation, normalize casing or split contractions.
const { paragraphsFromSegments } = require('./dictation-formatter.cjs');
const key = s => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const valid = item => item && Number.isFinite(item.start) && Number.isFinite(item.end) && item.end >= item.start;

function breakOffsets(text, units, threshold) {
  if (!units.length || !units.every(valid)) return null;
  const positions = new Map();
  let count = 0;
  for (const match of text.matchAll(/\S+/gu)) {
    count += key(match[0]).length;
    positions.set(count, match.index + match[0].length);
  }
  const labels = units.map(u => key(String(u.word ?? u.text ?? '')));
  if (labels.join('') !== key(text)) {
    // A provider may spell a number differently in its timing labels. Anchor
    // only uniquely identifiable boundaries, leaving the transcript intact.
    const tokens = [...text.matchAll(/\S+/gu)];
    const normalized = tokens.map(t=>key(t[0]));
    const anchors = new Map();
    for (let i=1;i<tokens.length;i++) {
      const pair = normalized[i-1]+' '+normalized[i];
      anchors.set(pair, anchors.has(pair) ? null : tokens[i].index);
    }
    const found = [];
    for (let i=1;i<units.length;i++) {
      if (units[i].start-units[i-1].end+0.001 < threshold) continue;
      const pair = labels[i-1]+' '+labels[i];
      const index = anchors.get(pair);
      if (index && index > (found.at(-1)||0) && !/^(actually|sorry|correction)\b/i.test(text.slice(index))) found.push(index);
    }
    return found.length ? found : null;
  }
  const offsets = [];
  count = 0;
  for (let i = 0; i < units.length - 1; i++) {
    count += labels[i].length;
    const offset = positions.get(count);
    if (!offset || offset === text.length || units[i+1].start - units[i].end + 0.001 < threshold) continue;
    // Never split a numeric expression or a spoken correction from its target.
    if (/^\s*(?:actually|sorry|i mean|no wait|make that|correction)\b/i.test(text.slice(offset))) continue;
    if (/\d$/.test(text.slice(0,offset)) && /^\s*(?:am|pm|percent|rupees?)\b/i.test(text.slice(offset))) continue;
    offsets.push(offset);
  }
  return [...new Set(offsets)];
}

function timedLayout(raw, segments, words, mode, threshold) {
  if (mode === 'off') return raw;
  const units = Array.isArray(words) && words.length ? words : segments.flatMap(s => s.words || []);
  const offsets = breakOffsets(raw, units, threshold) ?? breakOffsets(raw, segments, threshold);
  if (offsets === null) {
    // Missing or inconsistent timestamps must never discard transcript words.
    return raw;
  }
  let result = raw;
  for (const offset of offsets.reverse()) {
    result = result.slice(0,offset).trimEnd() + '\n\n' + result.slice(offset).trimStart();
  }
  if (!offsets.length && segments.length > 1 && segments.map(s=>s.text).join(' ') === raw && !raw.includes('\n')) {
    // Retain long-form readability without overriding the user's pause threshold.
    const contiguous = segments.map((s,i)=>({...s,start:i,end:i+1}));
    return paragraphsFromSegments(contiguous,raw);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Pause layout from the audio's own pause timeline.
//
// Speech providers report word times that hide real silences: a word's start
// is usually stretched back to the previous word's end, and sentence gaps are
// shortened. The recording's measured silences are the source of truth for
// WHEN the speaker paused; provider timings (when present) only say WHERE in
// the text that moment falls. Neither end of a provider word time is reliable
// next to a silence: the word before it may be stretched forward over it, or
// the word after it stretched back, so the measured speech on each side decides.
const TERMINAL = /[.!?…।。！？]["'”’)\]]*$/u;
const CLAUSE = /[,;:،、]["'”’)\]]*$/u;
const CORRECTION_AHEAD = /^(?:actually|sorry|i mean|no wait|wait no|make that|correction|rather|or rather|scratch that)\b/i;
// A sentence that stops on one of these is unfinished: the speaker was
// thinking, not starting a new point.
const DANGLING = new Set(('a an the this that these those my your our their his her its to of in on at by for from with into onto about over under between through during without within against and or but nor so because although though while if when whereas unless until since than as is are was were be been being am do does did have has had will would shall should can could may might must not very really just also who whom whose which what where why how').split(' '));

function tokenTimes(text, units) {
  const tokens = [...text.matchAll(/\S+/gu)].map(m => ({ text: m[0], start: m.index, end: m.index + m[0].length, key: key(m[0]), time: null, from: null }));
  const list = Array.isArray(units) ? units.filter(valid) : [];
  if (!list.length || !tokens.length) return { tokens, timed: 0 };
  const labels = list.map(u => key(String(u.word ?? u.text ?? '')));
  let timed = 0;
  if (labels.join('') === tokens.map(t => t.key).join('')) {
    // Same characters, possibly split differently: walk both by letter count.
    let unit = 0, consumed = 0, total = 0;
    for (const token of tokens) {
      const opened = consumed === total ? unit : -1;
      total += token.key.length;
      let end = null;
      while (unit < list.length && consumed + labels[unit].length <= total) { consumed += labels[unit].length; end = list[unit].end; unit++; }
      // A timing unit covering several text tokens ends inside the last one.
      if (end !== null && consumed === total) {
        token.time = end; timed++;
        if (opened >= 0 && opened < list.length) token.from = Math.min(list[opened].start, end);
      }
    }
    return { tokens, timed };
  }
  // Spelling differs somewhere (numbers, symbols): anchor the words that do
  // match, in order, and leave the rest untimed.
  // A normalized amount can span more than six spoken words. Reacquire
  // timing at a unique adjacent word pair rather than losing the entire tail.
  const anchors = new Map();
  for (let i=0;i+1<labels.length;i++) {
    const pair=labels[i]+' '+labels[i+1];
    anchors.set(pair,anchors.has(pair) ? -1 : i);
  }
  let unit = 0;
  for (const [i,token] of tokens.entries()) {
    if (!token.key) continue;
    const anchor=anchors.get(token.key+' '+tokens[i+1]?.key);
    if (anchor >= unit && anchor-unit <= 80 && !labels.slice(unit,unit+6).includes(token.key)) unit=anchor;
    for (let look = unit; look < Math.min(list.length, unit + 6); look++) {
      if (labels[look] && labels[look] === token.key) { token.time = list[look].end; token.from = list[look].start; timed++; unit = look + 1; break; }
    }
  }
  return { tokens, timed };
}

function providerPauses(units, threshold) {
  const list = Array.isArray(units) ? units.filter(valid) : [];
  const pauses = [];
  for (let i = 1; i < list.length; i++) if (list[i].start - list[i - 1].end + 0.001 >= threshold) pauses.push({ start: list[i - 1].end, end: list[i].start });
  return pauses;
}

// A breath or a click can fragment one deliberate gap. Bridge it only when
// word timing independently confirms that no word occupies the interruption.
function bridgeQuietGaps(pauses, words, threshold) {
  const gaps = providerPauses(words, threshold);
  const joined = [];
  for (const pause of pauses) {
    const prev = joined.at(-1);
    if (prev && pause.start >= prev.end && pause.start-prev.end <= 0.32 &&
        gaps.some(g => g.start <= prev.end && g.end >= pause.start &&
          Math.min(g.end,pause.end)-Math.max(g.start,prev.start) >= threshold*0.7)) {
      prev.end = pause.end;
    } else joined.push({...pause});
  }
  return joined;
}

// Seconds of actual speech between two moments, leaving out measured silences.
function speechSeconds(from, to, silences) {
  let total = Math.max(0, to - from);
  for (const p of silences) total -= Math.max(0, Math.min(to, p.end) - Math.max(from, p.start));
  return Math.max(0, total);
}

// How long a written token takes to say, roughly. Used only to decide on which
// side of a silence a word was spoken when its provider time spans the silence.
const sayTime = token => Math.min(0.9, 0.1 + 0.06 * Math.max(1, token.key.length));
const UNIT_AHEAD = /^(?:am|pm|a\.m|p\.m|percent|rupees?|lakhs?|crores?|thousand|hundred|million|billion|kg|km|%)\b/i;
const CURRENCY_BEFORE = /^(?:rs\.?|inr|usd|eur|gbp|rupees?|dollars?|[₹$€£])$/i;
// Words a thought cannot stop on: the unfinished-sentence words plus subjects.
const SUBJECTS = new Set(['i', 'we', 'you', 'they', 'he', 'she', 'it']);
const OPENERS = new Set([...DANGLING, ...SUBJECTS, 'there']);
const CONTINUES = new Set('by of to in on at for from with into onto and or but nor because than as which who whom whose that'.split(' '));
const round = value => Math.round(value * 100) / 100;

// The shortest pause that ends a point after a finished sentence. A speaker who
// stops at a full stop needs less silence to mean "next point" than one who
// stops mid-sentence, where a pause is usually thinking time.
function sentencePause(threshold, given) {
  if (Number.isFinite(given) && given > 0) return Math.min(threshold, Math.max(0.3, given));
  return Math.min(threshold, Math.max(0.4, 0.45 * threshold));
}

function pauseLayout(raw, { segments = [], words, timeline, mode = 'smart', threshold = 1.1, sentenceThreshold, insideThreshold, layout = 'paragraphs' } = {}) {
  const info = { text: raw, breaks: 0, heard: 0, source: 'none', estimated: 0, decisions: [] };
  if (layout === 'off' || typeof raw !== 'string' || !raw.trim()) return info;
  const limit = Number.isFinite(threshold) && threshold > 0 ? threshold : 1.1;
  const short = sentencePause(limit, sentenceThreshold);
  // Natural mode: how long a pause inside an unfinished sentence must be.
  const inside = Number.isFinite(insideThreshold) && insideThreshold >= limit ? insideThreshold : limit;
  const strict = mode === 'strict';
  const wordUnits = Array.isArray(words) && words.length ? words : (Array.isArray(segments) ? segments.flatMap(s => s.words || []) : []);
  const units = wordUnits.length ? wordUnits : (Array.isArray(segments) ? segments : []);
  const measured = timeline && Array.isArray(timeline.pauses) && timeline.speech && Number.isFinite(timeline.duration)
    ? timeline.pauses.filter(valid) : null;
  // Segment times are coarse (often rounded to whole seconds); beside a measured
  // timeline they place pauses worse than the text estimate, so only word
  // times are combined with it.
  const { tokens, timed } = tokenTimes(raw, measured ? wordUnits : units);
  info.thresholds = { pause: round(limit), sentence: round(short), inside: round(inside) };
  if (tokens.length < 2) return info;
  let pauses, silences;
  if (measured) {
    silences = bridgeQuietGaps(measured, wordUnits, limit);
    // Shorter pauses are looked at too (and always ignored) so the speaker's
    // own pause habits can be learned from them.
    pauses = silences.filter(p => p.end - p.start + 0.001 >= Math.min(short, 0.3));
    info.source = timed ? 'audio+words' : 'audio+text';
  } else {
    if (!timed) return { ...info, text: timedLayout(raw, segments, words, 'paragraphs', limit) };
    silences = pauses = providerPauses(units, short);
    info.source = 'provider';
  }
  info.heard = pauses.filter(p => p.end - p.start + 0.001 >= limit).length;
  const speechStart = measured ? timeline.speech.start : (units.find(valid)?.start ?? 0);
  const speechEnd = measured ? timeline.speech.end : (units.filter(valid).at(-1)?.end ?? 0);
  // Provider times that disagree wildly with the recording cannot place pauses.
  const lastTime = tokens.findLast(t => t.time !== null)?.time;
  const trustTimes = timed > 0 && (!measured || (lastTime <= timeline.duration + 1.5 && lastTime >= speechEnd - Math.max(3, 0.25 * timeline.duration)));
  if (measured && timed && !trustTimes) info.source = 'audio+text';
  const letters = (from, to) => { let n = 0; for (let i = from; i < to; i++) n += tokens[i].key.length || 1; return n; };
  const terminalAt = tokens.map(t => TERMINAL.test(t.text));
  // Where the recogniser left out punctuation there is no sentence end to see.
  const unpunctuated = index => {
    const from = Math.max(0, index - 14), to = Math.min(tokens.length - 1, index + 14);
    if (to - from < 14) return false;
    for (let i = from; i <= to; i++) if (terminalAt[i]) return false;
    return true;
  };
  const chosen = new Map();
  // Pauses at a sentence end that were a little too short to count.
  const nearMisses = [];
  for (const pause of pauses) {
    const middle = (pause.start + pause.end) / 2;
    const length = pause.end - pause.start;
    const note = { start: round(pause.start), end: round(pause.end), seconds: round(length), action: 'ignored', reason: '' };
    info.decisions.push(note);
    let before = -1, after = tokens.length, fromTime = speechStart, toTime = speechEnd, insideToken = -1;
    if (trustTimes) {
      let previousEnd = speechStart;
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (token.time === null) continue;
        const begin = token.from ?? Math.min(previousEnd, token.time);
        previousEnd = token.time;
        if (token.time <= pause.start + 0.06) { before = i; fromTime = Math.min(token.time, pause.start); continue; }
        if (begin < pause.end - 0.06) {
          // The provider's time for this word spans the silence. Decide from
          // how much real speech lies on each side of it.
          const pre = speechSeconds(begin, pause.start, silences);
          const post = speechSeconds(pause.end, token.time, silences);
          if (pre >= 0.25 && post >= 0.25 && (/\d/.test(token.text) || Math.min(pre, post) >= 0.6 * sayTime(token))) { insideToken = i; break; }
          if (pre >= 0.6 * sayTime(token) || (pre > post && post < 0.12)) { before = i; fromTime = pause.start; continue; }
          after = i; toTime = Math.max(token.time, pause.end); break;
        }
        after = i; toTime = Math.max(token.time, pause.end); break;
      }
    }
    if (insideToken >= 0) { note.reason = 'inside one spoken item'; note.word = insideToken; continue; }
    let index; // the break goes before tokens[index]
    let estimated = false;
    if (after === before + 1) index = after;
    else {
      // Untimed words on both sides: place the pause by how much speech came
      // before it, then prefer the nearest finished sentence or clause.
      const first = before + 1, last = Math.min(after + 1, tokens.length);
      const spokenBefore = speechSeconds(fromTime, pause.start, silences);
      const spokenAfter = speechSeconds(pause.end, toTime, silences);
      const total = spokenBefore + spokenAfter;
      if (total <= 0) { note.reason = 'no speech around it'; continue; }
      const all = letters(first, last);
      const target = (spokenBefore / total) * all;
      // A short pause must sit close to a sentence end to count; a long one may
      // be matched from further away.
      const reach = length + 0.001 >= limit ? 0.22 : Math.min(0.22, Math.max(0.06, 12 / Math.max(1, all)));
      let best = -1, bestScore = Infinity, count = 0;
      // Candidate j: break before tokens[j]. The first candidate sits right
      // after the last word known to precede the pause.
      for (let j = Math.max(1, first); j < last; j++) {
        if (j > first) count += tokens[j - 1].key.length || 1;
        const distance = Math.abs(count - target) / Math.max(1, all);
        const ends = terminalAt[j - 1] ? 0 : CLAUSE.test(tokens[j - 1].text) ? 0.12 : 0.3;
        // A boundary far from where the speech-time estimate points is not this pause.
        if (ends < 0.3 ? distance > reach : (!strict || distance > 0.08)) continue;
        if (distance + ends < bestScore) { bestScore = distance + ends; best = j; }
      }
      if (best < 0) { note.reason = 'no matching place in the text'; continue; }
      index = best; estimated = true;
    }
    if (index <= 0 || index >= tokens.length) { note.reason = 'at the start or end'; continue; }
    // Word times are often a word out. A finished sentence one short word away
    // is where the speaker stopped.
    if (!estimated && !terminalAt[index - 1]) {
      if (index >= 2 && terminalAt[index - 2] && sayTime(tokens[index - 1]) <= 0.45) index -= 1;
      else if (index + 1 < tokens.length && terminalAt[index] && sayTime(tokens[index]) <= 0.45) index += 1;
    }
    // A pause between a subject and its verb ("instead I | think") is nearly
    // always the provider's time for the subject being one word early.
    if (!estimated && (strict || unpunctuated(index)) && !terminalAt[index - 1] && index >= 2 && SUBJECTS.has(tokens[index - 1].key) && !OPENERS.has(tokens[index - 2].key)) index -= 1;
    const previous = tokens[index - 1], next = tokens[index];
    const rest = raw.slice(next.start);
    note.word = index;
    // Never split a spoken correction from what it corrects, or a number from its unit.
    if (CORRECTION_AHEAD.test(rest)) { note.reason = 'a correction follows'; continue; }
    if (/\d$/.test(previous.text) && UNIT_AHEAD.test(rest)) { note.reason = 'between a number and its unit'; continue; }
    if (/^\d/.test(next.text) && (/\d$/.test(previous.text) || CURRENCY_BEFORE.test(previous.text))) { note.reason = 'inside a spoken number'; continue; }
    const finished = terminalAt[index - 1];
    note.kind = finished ? 'sentence' : 'inside';
    if (estimated) note.estimated = true;
    if (finished) {
      if (length + 0.001 < short) { note.reason = 'shorter than the sentence pause'; if (!estimated) nearMisses.push({ index, length, note, next: next.key }); continue; }
      // A recogniser often writes a full stop at a hesitation. A short pause
      // followed by words that carry the sentence on is that hesitation.
      if (length + 0.001 < limit && CONTINUES.has(next.key)) { note.reason = 'the next words continue the sentence'; continue; }
    } else if (length + 0.001 < limit) { note.reason = 'short pause inside a sentence'; continue; }
    else if (!strict) {
      // Natural mode: a thinking pause inside an unfinished sentence is not a new point.
      if (OPENERS.has(previous.key)) { note.reason = 'the sentence is unfinished'; continue; }
      const factor = CLAUSE.test(previous.text) ? 1.35 : unpunctuated(index) ? 1 : 1.6;
      if (length + 0.001 < inside * factor) { note.reason = 'thinking pause inside a sentence'; continue; }
    }
    note.action = 'break'; note.reason = finished ? 'pause after a finished sentence' : strict ? 'pause (strict mode)' : 'long pause';
    if (estimated) note.estimated = true;
    const earlier = chosen.get(index);
    if (earlier && estimated && earlier.estimated && finished && earlier.finished && length + 0.001 >= limit && earlier.length + 0.001 >= limit) {
      // Two full-length pauses estimated onto one sentence end: the speech-time
      // estimate drifted by a sentence. Pauses arrive in time order, so the
      // earlier one belongs to the sentence end before, or this one to the one
      // after. (A short pause beside a long one is a hesitation at the same
      // place and is still dropped below.)
      let back = index - 1; while (back > 0 && !terminalAt[back - 1]) back--;
      let forward = index + 1; while (forward < tokens.length && !terminalAt[forward - 1]) forward++;
      let lastBefore = 0; for (const key of chosen.keys()) if (key < index && key > lastBefore) lastBefore = key;
      const free = at => at > 0 && at < tokens.length && !chosen.has(at) && !CORRECTION_AHEAD.test(raw.slice(tokens[at].start));
      if (back > lastBefore && free(back)) {
        earlier.note.word = back; chosen.set(back, earlier);
        chosen.set(index, { length, estimated, finished, note });
        continue;
      }
      if (free(forward)) { note.word = forward; chosen.set(forward, { length, estimated, finished, note }); continue; }
    }
    if (earlier && earlier.length >= length) { note.action = 'ignored'; note.reason = 'same place as another pause'; continue; }
    if (earlier) { earlier.note.action = 'ignored'; earlier.note.reason = 'same place as another pause'; }
    chosen.set(index, { length, estimated, finished, note });
  }
  // Natural mode, second look. When nearly every sentence in this dictation
  // ended a point, the speaker is listing points, and a shorter pause at the
  // one remaining sentence end is a point boundary too. The bar is set from
  // this dictation's own pauses, not a fixed number.
  if (!strict && nearMisses.length) {
    const made = [...chosen.values()].filter(entry => entry.finished).map(entry => entry.length).sort((a, b) => a - b);
    const sentencePauses = made.length + nearMisses.length;
    if (made.length >= 3 && made.length / sentencePauses >= 0.6) {
      const usual = made[Math.floor(made.length / 2)];
      const bar = Math.max(0.3, 0.33 * usual);
      for (const miss of nearMisses) {
        if (miss.length + 0.001 < bar || chosen.has(miss.index) || CONTINUES.has(miss.next)) continue;
        miss.note.action = 'break'; miss.note.kind = 'sentence'; miss.note.promoted = true;
        miss.note.reason = 'short pause, but the other sentences here each end a point';
        chosen.set(miss.index, { length: miss.length, estimated: false, finished: true, note: miss.note });
      }
    }
  }
  if (!chosen.size) {
    if (!pauses.length) {
      const legacy = timedLayout(raw, segments, words, 'paragraphs', Infinity);
      if (legacy !== raw) return { ...info, text: legacy, source: 'long-form' };
    }
    return info;
  }
  let result = raw;
  for (const index of [...chosen.keys()].sort((a, b) => b - a)) {
    const entry = chosen.get(index);
    let head = result.slice(0, tokens[index].start).trimEnd();
    // A comma before a new point reads as a mistake; the pause finished the thought.
    if (!entry.finished && /[,;،、]$/u.test(head)) head = head.slice(0, -1) + '.';
    result = head + '\n\n' + result.slice(tokens[index].start).trimStart();
    info.breaks++;
    if (entry.estimated) info.estimated++;
  }
  info.text = result;
  return info;
}

function renderPoints(text, mode) {
  if (mode === 'lines') return text.replace(/\n[ \t]*\n+/g, '\n');
  if (mode !== 'bullets' && mode !== 'numbered') return text;
  const blocks = text.split(/\n[ \t]*\n+/).map(s=>s.trim()).filter(Boolean);
  if (blocks.length < 2) return text;
  const marked = /^(?:[-*•]|\d+[.)])\s+/;
  if (mode === 'numbered') return blocks.map((s, i) => `${i + 1}. ${s.replace(marked, '')}`).join('\n');
  return blocks.map(s => marked.test(s) ? s : '• ' + s).join('\n');
}

// Indian digit grouping: 275000 -> 2,75,000.
function indianGroups(whole) {
  return whole.length > 3 ? whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + whole.slice(-3) : whole;
}

const GAP = '[ \\t\\u202f\\u00a0]';
const SCALES = { crore: 10000000, lakh: 100000, lac: 100000, thousand: 1000, hundred: 100 };

// "2 lakh 75 thousand", "2.75 lakh", "1 crore 20 lakh" -> rupees as a whole
// number, or null when the words do not add up to one exact amount.
function scaledAmount(phrase) {
  let total = 0, last = Infinity, found = 0;
  let rest = phrase.trim().toLowerCase().replace(/[  \t]/g, ' ').replace(/\band\b/g, ' ').replace(/ +/g, ' ');
  const part = /^(\d+(?:\.\d+)?) (crores?|lakhs?|lacs?|thousand|hundred) ?/;
  for (let match; (match = rest.match(part));) {
    const scale = SCALES[match[2].replace(/s$/, '')];
    if (scale >= last) return null;
    total += Number(match[1]) * scale; last = scale; found++;
    rest = rest.slice(match[0].length);
  }
  rest = rest.trim();
  if (rest) {
    const tail = Number(rest.replace(/,/g, ''));
    if (!/^(?:\d{1,3}(?:,\d{2,3})+|\d{1,5})$/.test(rest) || tail >= last) return null;
    total += tail;
  }
  const whole = Math.round(total);
  if (!found || Math.abs(total - whole) > 1e-6 || whole <= 0 || whole > 1e13) return null;
  return whole;
}

// A rupee amount written in words ("seventy-five thousand rupees") as a number,
// so the currency formatting below can write it. Only directly before "rupees".
const SMALL = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const BIG = { hundred: 100, thousand: 1000, lakh: 100000, lakhs: 100000, lac: 100000, lacs: 100000, crore: 10000000, crores: 10000000 };
const NUMBER_WORD = '(?:' + [...Object.keys(SMALL), ...Object.keys(BIG)].join('|') + ')';
const WORDED_RUPEES = new RegExp('(?<![\\p{L}\\p{N}-])(' + NUMBER_WORD + '(?:(?:[ -]| and )' + NUMBER_WORD + ')*) (?=(?:Indian )?rupees?\\b)', 'giu');
function wordedNumber(phrase) {
  let total = 0, group = 0, lastScale = Infinity, seenSmall = false;
  for (const word of phrase.toLowerCase().split(/[ -]/)) {
    if (word === 'and') continue;
    if (word in SMALL) {
      const value = SMALL[word];
      const units = group % 100;
      // "twenty five" adds; "five twenty" or "two three" is not one number.
      if (seenSmall && !(units >= 20 && units % 10 === 0 && value < 10)) return null;
      group += value; seenSmall = true;
    } else if (word === 'hundred') {
      if (!group || group > 99) return null;
      group *= 100; seenSmall = false;
    } else {
      const scale = BIG[word];
      if (!group || scale >= lastScale) return null;
      total += group * scale; group = 0; lastScale = scale; seenSmall = false;
    }
  }
  total += group;
  return total > 0 && total <= 1e13 ? total : null;
}
const wordedRupees = text => text.replace(WORDED_RUPEES, (whole, phrase) => { const value = /hundred|thousand|lakh|lac|crore/i.test(phrase) ? wordedNumber(phrase) : null; return value === null ? whole : value + ' '; });

// A mailbox name the recogniser could not hear cleanly. Used only for the
// word directly before "at <domain>" in a sentence about an email address.
const MAILBOX_SOUNDS = new Map(Object.entries({ put: 'support', port: 'support', sport: 'support', pport: 'support', '4th': 'support', fourth: 'support', forth: 'support', posted: 'support', quoted: 'support', ported: 'support', sported: 'support', supported: 'support', sapport: 'support', supports: 'support', cells: 'sales', sails: 'sales', sale: 'sales', inf: 'info', 'in-fo': 'info', billings: 'billing' }));
const TLD = '(?:com|in|org|net|io|co|ai|dev|app|edu|gov|info|biz|me|tech|co\\.in|co\\.uk)';
// "support at example dot com" -> "support@example.com". Only inside a
// sentence that is about an email address, so "look at example.com" stays.
function spokenEmails(text) {
  const address = new RegExp('(?<![\\p{L}\\p{N}@.])((?:[A-Za-z0-9][A-Za-z0-9_+-]*(?:[ \\t]+dot[ \\t]+|\\.))*[A-Za-z0-9][A-Za-z0-9_+-]*)[ \\t]+at(?:[ \\t]+the[ \\t]+rate(?:[ \\t]+of)?)?[ \\t]+((?:[A-Za-z0-9-]+(?:[ \\t]+dot[ \\t]+|\\.))+' + TLD + ')(?![\\p{L}\\p{N}])', 'giu');
  return text.replace(address, (all, local, domain, offset, whole) => {
    const sentence = whole.slice(Math.max(0, whole.lastIndexOf('\n', offset), whole.slice(0, offset).search(/[^.!?]*$/)), offset);
    if (!/\be-?mail\b|\bmail\s+(?:id|address)\b/i.test(sentence)) return all;
    let name = local.replace(/[ \t]+dot[ \t]+/gi, '.');
    if (/^(?:me|us|him|her|them|it|is|are|was|look|available|live|hosted|found|here|there|address|email|id|mail)$/i.test(name)) return all;
    if (/\b(?:is|:)\s*$/i.test(sentence) && MAILBOX_SOUNDS.has(name.toLowerCase())) name = MAILBOX_SOUNDS.get(name.toLowerCase());
    return name.toLowerCase() + '@' + domain.replace(/[ \t]+dot[ \t]+/gi, '.').toLowerCase();
  })
    // "…is support@example.com. And the official website is…": one sentence,
    // split by the recogniser at the end of the address.
    .replace(/(@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)\.[ \t]+And[ \t]+(?=(?:the|our|their|his|her|my|its)[ \t]+[^.?!\n]{0,40}\b(?:website|site|web[ \t]+address|phone|number|contact)\b)/gu, '$1 and ');
}

const COMMON_NOUNS = 'project|cost|costs|revenue|team|company|meeting|invoice|budget|plan|plans|planning|report|customer|customers|employee|employees|financial|operational|efficiency|product|development|training|acquisition|management|department|process|processes|strategy|feedback|service|services|business|quality|support|experience|performance|infrastructure|productivity';
// Punctuation and capitals the recogniser gets wrong in the same few ways.
function tidyEnglish(text) {
  return text
    // A request phrased as a question ends with a question mark.
    .replace(/(^|[.!?]\s+|\n+)((?:Could|Can|Would|Will)\s+you\b(?:[^.!?\n]|\.(?=\d))*)\.(?=\s|$)/g, '$1$2?')
    // "Although, we planned" -> "Although we planned".
    .replace(/(^|[.!?]\s+|\n+)(Although|Though|Because|Whereas|Unless|While|Since),(?=\s+(?:we|i|you|they|he|she|it|the|our|my|this|that|there)\b)/gi, '$1$2')
    // "And actually, Let's make it" -> "…, let's make it".
    .replace(/(?<=[\p{Ll}\d],\s)(Let['’]s|We|The|It|This|That|And|But|So|Our|They|You|There|Then|If|When|Please)(?=\s+[\p{Ll}\d])/gu, word => word.toLowerCase())
    // "the estimated Project cost" -> "…project cost": an everyday noun
    // capitalised between two lower-case words is not a name.
    .replace(new RegExp('(?<=\\p{Ll}\\s)(' + COMMON_NOUNS.split('|').map(word => word[0].toUpperCase() + word.slice(1)).join('|') + ')(?=\\s+\\p{Ll}|[,.;:!?])', 'gu'), word => word.toLowerCase());
}

function formatEnglish(text) {
  // "Rupees, 1 crore 75,50,000": the recogniser wrote the crore apart from
  // the lakhs. Only when the second number is a complete lakh figure.
  text = text.replace(/\b(?:Rupees?|Rupes|Rs\.?)[,.]?\s+(\d{1,3})\s+crores?[,]?\s+(\d{1,2}),(\d{2}),(\d{3})(?![\d,])/gi, (_, crore, lakh, thousand, rest) => '₹' + crore + ',' + lakh.padStart(2, '0') + ',' + thousand + ',' + rest);
  // "The cost is Rs 18,75,450 … while the revenue is approximately 2.5 crore.":
  // an amount in crore or lakh directly after "is/of/approximately…", in a
  // sentence that already gives a rupee amount, is rupees as well.
  // "2.5 rupees crore": the unit said, or heard, before the scale.
  text = text.replace(/(?<![\d.,])(\d+(?:\.\d+)?)[ \t]+rupees?[ \t]+(crores?|lakhs?|lacs?)\b/giu, 'Rs $1 $2');
  text = text.replace(/[^\n]+/gu, line => line.split(/(?<=[.?!])(\s+)(?=\p{Lu})/u).map(sentence => (/₹|\bRs\.?|\bINR\b|\brupees?\b/iu.test(sentence)
    ? sentence.replace(/(\b(?:is|was|of|to|at|approximately|about|around|nearly|almost|roughly)\s+)(\d+(?:\.\d+)?\s+(?:crores?|lakhs?|lacs?))(?=[.,;?!]|\s+(?:and|while|whereas|but|with|in|for|by|this|next|last|per)\b|$)/giu, '$1Rs $2')
    : sentence)).join(''));
  text = tidyEnglish(spokenEmails(wordedRupees(text)));
  // Convert explicit Indian currency only. Other currencies, ranges and
  // amounts without a rupee marker are left exactly as dictated.
  const amount = '(?:\\d{1,3}(?:,\\d{2,3})+|\\d+)(?:\\.\\d{1,2})?';
  const money = (_, value) => {
    const [whole, fraction] = value.replace(/,/g,'').split('.');
    return '₹' + indianGroups(whole) + (fraction ? '.' + fraction : '');
  };
  // An amount said with lakh, crore or thousand, with the rupee marker on
  // either side: "2 lakh 75 thousand rupees", "Rs 2.75 lakh".
  const scaled = '\\d+(?:\\.\\d+)?' + GAP + '+(?:crores?|lakhs?|lacs?|thousand)(?:' + GAP + '+(?:and' + GAP + '+)?\\d+(?:\\.\\d+)?' + GAP + '+(?:lakhs?|lacs?|thousand|hundred))*(?:' + GAP + '+(?:and' + GAP + '+)?(?:\\d{1,3}(?:,\\d{2,3})+|\\d{1,5})(?![\\d.,]|' + GAP + '+(?:crore|lakh|lac|thousand|hundred|million|billion)))?';
  const scaledMoney = (all, phrase) => { const value = scaledAmount(phrase); return value === null ? all : '₹' + indianGroups(String(value)); };
  return text
    .replace(new RegExp('(?<![\\d.,])(' + scaled + ')' + GAP + '+(?:Indian' + GAP + '+)?rupees?\\b', 'gi'), scaledMoney)
    .replace(new RegExp('(?:\\bINR\\b|\\bRs\\.?|₹)' + GAP + '*(' + scaled + ')(?!' + GAP + '*(?:crore|lakh|lac|thousand|hundred|million|billion))\\b', 'gi'), scaledMoney)
    .replace(new RegExp('(?<![\\d.,]|(?:crore|lakh|lac|thousand|hundred)s?' + GAP + ')('+amount+')[ \\t\\u202f\\u00a0]+(?:Indian[ \\t]+)?rupees?\\b','gi'),money)
    .replace(new RegExp('(?:\\bINR\\b|\\bRs\\.?|₹)[ \\t\\u202f\\u00a0]*('+amount+')(?!\\d|[.,]\\d|\\s*(?:lakh|lac|crore|thousand|hundred|million|billion))','gi'),money)
    // "17.5 percent" -> "17.5%".
    .replace(new RegExp('(?<![\\d.,])(\\d+(?:\\.\\d+)?)' + GAP + '+per' + GAP + '?cent\\b', 'gi'), '$1%')
    .replace(/\b(1[0-2]|0?[1-9])[.:]([0-5]\d)[ \t  ]*(am|pm)\b/gi,
      (_,h,m,p)=>h+':'+m+' '+p.toUpperCase())
    // "5 pm", "5pm", "5:30 p.m." -> "5 PM", "5:30 PM". A dotted form that
    // ends the sentence keeps its full stop.
    .replace(/\b(1[0-2]|0?[1-9])((?::[0-5]\d)?)[ \t  ]*([aApP])\.[mM]\./g,
      (all,h,m,p,offset,whole)=>h+m+' '+p.toUpperCase()+'M'+(/^(?:\s+\p{Lu}|\s*$|[ \t]*\n)/u.test(whole.slice(offset+all.length))?'.':''))
    .replace(/\b(1[0-2]|0?[1-9])[ \t  ]*(am|pm)\b(?!\.\w)/gi, (_,h,p)=>h+' '+p.toUpperCase())
    .replace(/(^|[.!?]\s+|\n+)Lets (?=(?:go|meet|start|launch|try|discuss|schedule|move|send|review|do|make)\b)/g,"$1Let's ");
}

// Accepts only a well-formed pause timeline from the renderer.
function sanitizeTimeline(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.pauses) || value.pauses.length > 400) return null;
  const duration = Number(value.duration);
  const speech = value.speech;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 86400 || !speech || !Number.isFinite(speech.start) || !Number.isFinite(speech.end) || speech.start < 0 || speech.end < speech.start) return null;
  const pauses = [];
  let cursor = 0;
  for (const pause of value.pauses) {
    if (!pause || !Number.isFinite(pause.start) || !Number.isFinite(pause.end) || pause.start < cursor || pause.end <= pause.start || pause.end > duration + 1) return null;
    pauses.push({ start: pause.start, end: pause.end });
    cursor = pause.end;
  }
  const clean = { version: 1, duration, pauses, speech: { start: speech.start, end: speech.end } };
  // Optional loudness envelope (dB per step), used only by the diagnostics view.
  const levels = value.levels;
  if (levels && Number.isFinite(levels.step) && levels.step > 0 && levels.step <= 5 && Array.isArray(levels.db) && levels.db.length <= 1200 && levels.db.every(n => Number.isFinite(n) && n >= -200 && n <= 20)) {
    clean.levels = { step: levels.step, db: levels.db.map(n => Math.round(n)) };
    if (Number.isFinite(value.noiseDb)) clean.noiseDb = value.noiseDb;
    if (Number.isFinite(value.speechDb)) clean.speechDb = value.speechDb;
  }
  return clean;
}

const { editProblem } = require('./edit-guard.cjs');
module.exports = {timedLayout,pauseLayout,renderPoints,formatEnglish,editProblem,sanitizeTimeline};
