// Guards between the AI editor and the text that gets inserted.
//
// The editor may tidy the speaker's words; it may not change what they said.
// Three independent checks:
//   1. editProblem      - no new numbers, days, times or negations; a fact may
//                         only disappear when the speaker corrected themselves.
//   2. revertWordSwaps  - a content word silently replaced by a different word
//                         ("expecting" -> "experiencing") is put back.
//   3. hasCorrectionCue - tells the editor (and the checks) that a spoken
//                         self-correction is present.

const CUE = /\b(?:actually|sorry|i mean|i meant|no wait|wait no|or rather|scratch that|correction|make that|make it|change (?:that|it)|instead|not \p{L}+,? but)\b|[,.]\s*no[,.]?\s/iu;

function hasCorrectionCue(text) {
  return typeof text === 'string' && CUE.test(text);
}

const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES = { hundred: 100, thousand: 1000, lakh: 100000, lakhs: 100000, million: 1000000, crore: 10000000, crores: 10000000, billion: 1000000000 };
const ORDINALS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30 };
const DAYS = /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|yesterday|tonight|january|february|march|april|june|july|august|september|october|november|december)\b/g;

// Every numeric value the text can be read as: digits as written, and number
// words alone ("twenty", "five") and combined ("twenty five" = 25, "one lakh
// twenty five thousand" = 125000, "two forty five" = 2, 45, 245).
function numberValues(text, groups) {
  const all = new Set();
  let values = all;
  const lower = text.toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  for (const match of lower.matchAll(/\d+(?:\.\d+)?/g)) {
    values.add(String(Number(match[0])));
    for (const part of match[0].split('.')) values.add(String(Number(part)));
  }
  const words = lower.match(/[\p{L}]+|\d+/gu) || [];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    values = new Set();
    let total = 0, current = 0, digits = '';
    for (const word of run) {
      const value = UNITS[word] ?? TENS[word] ?? ORDINALS[word];
      if (value !== undefined) { values.add(String(value)); current += value; digits += String(value); }
      else if (word === 'hundred') current = (current || 1) * 100;
      else { total += (current || 1) * SCALES[word]; current = 0; }
    }
    values.add(String(total + current));
    // "eleven thirty" is also 1130 / 11:30.
    if (digits) values.add(String(Number(digits)));
    // Tens followed by a unit inside a longer run: "two forty five" has 45.
    for (let i = 0; i + 1 < run.length; i++) if (TENS[run[i]] !== undefined && UNITS[run[i + 1]] !== undefined && UNITS[run[i + 1]] < 10) values.add(String(TENS[run[i]] + UNITS[run[i + 1]]));
    run = [];
    for (const value of values) all.add(value);
    // One spoken number, with every way it can be read.
    if (groups) groups.push(values);
    values = all;
  };
  for (const word of words) {
    if (UNITS[word] !== undefined || TENS[word] !== undefined || SCALES[word] !== undefined || ORDINALS[word] !== undefined) run.push(word);
    else if (word === 'and' && run.length) continue;
    else flush();
  }
  flush();
  if (/\bhalf\b/.test(lower)) { values.add('30'); values.add('5'); values.add('50'); }
  if (/\bquarter\b/.test(lower)) { values.add('15'); values.add('45'); values.add('25'); }
  if (/\b(?:noon|midnight)\b/.test(lower)) values.add('12');
  return all;
}

// Digits as the editor wrote them, split at time and decimal separators.
function writtenNumbers(text) {
  const out = [];
  for (const match of text.toLowerCase().replace(/(\d),(?=\d)/g, '$1').matchAll(/\d+(?:[.:]\d+)*/g)) {
    out.push({ whole: match[0], parts: match[0].split(/[.:]/).map(part => String(Number(part))) });
  }
  return out;
}

function negations(text) {
  return (text.match(/\b(?:not|never|without|cannot|no longer|nor|neither)\b|n['’]t\b|\b(?:dont|doesnt|didnt|cant|wont|isnt|arent|wasnt|werent|shouldnt|couldnt|wouldnt|havent|hasnt|hadnt)\b/gi) || []).length;
}

function pairProblem(a, b, allowRemoval) {
  const runs = [];
  const spoken = numberValues(a, runs);
  for (const number of writtenNumbers(b)) {
    const known = spoken.has(String(Number(number.whole.replace(/[.:]/g, '')))) || number.parts.every(part => spoken.has(part)) || spoken.has(number.whole);
    // "11:30" may come from "half past eleven"; "5:00 PM" from "5 PM".
    if (!known && !number.parts.every(part => spoken.has(part) || part === '0')) return 'changed a number, day or time';
  }
  const days = text => new Set(text.toLowerCase().match(DAYS) || []);
  const before = days(a), after = days(b);
  for (const day of after) if (!before.has(day)) return 'changed a number, day or time';
  const meridiem = text => new Set((text.toLowerCase().replace(/\./g, '').match(/(?<=\d\s?)(?:am|pm)\b|\b(?:morning|evening|afternoon|night)\b/g) || []).map(m => m[0] === 'a' || m === 'morning' ? 'am' : m[0] === 'p' || /evening|afternoon|night/.test(m) ? 'pm' : m));
  const half = meridiem(a);
  for (const part of meridiem(b)) if (half.size && !half.has(part)) return 'changed a number, day or time';
  if (!allowRemoval) {
    for (const day of before) if (!after.has(day)) return 'changed a number, day or time';
    const written = numberValues(b);
    for (const number of writtenNumbers(a)) if (!written.has(String(Number(number.whole.replace(/[.:]/g, '')))) && !number.parts.every(part => written.has(part))) return 'changed a number, day or time';
    // Each spoken number must survive in one of its readings ("twenty five" as 25,
    // "eleven thirty" as 11 and 30), or inside a larger number it was merged into.
    const digits = [...written].join(' ');
    for (const run of runs) {
      const readings = [...run].filter(value => value !== '0');
      if (readings.length && !readings.some(value => written.has(value)) && !readings.every(value => digits.includes(value))) return 'changed a number, day or time';
    }
  }
  const lost = negations(a) - negations(b);
  if (lost < 0 || (lost > 0 && !allowRemoval)) return 'changed a negation';
  const subordinate = /[.!?]\s+(although|while|because|whereas|even though|however|meanwhile|despite)\b/gi;
  for (const match of a.matchAll(subordinate)) {
    const connector = match[1].toLowerCase();
    if (b.toLowerCase().includes(', ' + connector + ' ') && ![...b.matchAll(subordinate)].some(m => m[1].toLowerCase() === connector)) return 'joined separate thoughts';
  }
  return '';
}

const splitBlocks = text => text.trim().split(/\n[ \t]*\n+/);

// `pairs` (optional): [[beforeBlock, afterBlock], ...] when the editor returned
// its paragraphs individually; an emptied paragraph is then a resolved correction.
// An editor can move a clause without changing the number of paragraphs.
function crossedBoundary(original, edited) {
  if (original.length !== edited.length || original.length < 2) return false;
  const words = s => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const a = original.map(words), b = edited.map(words);
  const contains = (block, phrase) => (' '+block.join(' ')+' ').includes(' '+phrase+' ');
  for (let i=1; i<a.length; i++) {
    for (const [from,to] of [[i-1,i],[i,i-1]]) {
      if (a[from].length < 3) continue;
      const phrase = (from < to ? a[from].slice(-3) : a[from].slice(0,3)).join(' ');
      if (!contains(b[from],phrase) && !contains(a[to],phrase) && contains(b[to],phrase)) return true;
    }
  }
  return false;
}

function editProblem(before, after, clean, pairs) {
  const original = splitBlocks(before), edited = splitBlocks(after);
  if (!pairs) {
    if (original.length > 1 && original.length !== edited.length) return 'changed the paused paragraphs';
    if ((before.match(/\n/g) || []).length > (after.match(/\n/g) || []).length) return 'removed a line break';
  }
  if (!clean) return '';
  const corrected = hasCorrectionCue(before);
  // Do not let polishing turn a clear assertion into a question, or vice versa.
  const questions = s => (s.match(/\?(?=\s|$)/g) || []).length;
  if (!corrected && questions(before) !== questions(after) &&
      /[.!?]$/.test(before.trim()) && /[.!?]$/.test(after.trim())) return 'changed statement or question intent';
  if (!corrected && crossedBoundary(original, edited)) return 'moved words between paragraphs';
  if (pairs) {
    // A correction may move a fact between neighbouring paragraphs, so facts
    // are checked across the whole dictation and negations per paragraph.
    if (pairs.some(([a, b]) => !b.trim() && !hasCorrectionCue(a) && !corrected)) return 'changed the paused paragraphs';
    if (corrected) return pairProblem(before, after, true);
    for (const [a, b] of pairs) { const problem = pairProblem(a, b, false); if (problem) return problem; }
    return '';
  }
  const list = original.length === edited.length && !corrected ? original.map((block, i) => [block, edited[i]]) : [[before, after]];
  for (const [a, b] of list) { const problem = pairProblem(a, b, corrected); if (problem) return problem; }
  return '';
}

// ---------------------------------------------------------------------------
const CLOSED = new Set(('about above after again against because before being below between could doing during every from further having itself might other ought should their theirs there these those through under until where which while would yours whose shall never always still since').split(' '));

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 6) return 9;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = row;
  }
  return previous[b.length];
}

const stem = word => word.replace(/(?:ing|ed|es|s|ly|er|est)$/u, '');

// A different word, not a spelling, inflection or sound-alike fix.
function isDifferentWord(from, to, sameSound) {
  if (from === to || stem(from) === stem(to)) return false;
  if (from.length < 5 || to.length < 5 || CLOSED.has(from) || CLOSED.has(to)) return false;
  if (/\d/.test(from + to)) return false;
  if (UNITS[from] !== undefined || TENS[from] !== undefined || SCALES[from] !== undefined || ORDINALS[from] !== undefined) return false;
  const edits = distance(from, to);
  if (edits <= 2 || edits / Math.max(from.length, to.length) <= 0.34) return false;
  if (sameSound && sameSound(from, to)) return false;
  return true;
}

// Puts back content words the editor swapped for a different word. Only exact
// one-for-one swaps between unchanged neighbours are touched, so reordering,
// removed fillers and added punctuation are left alone.
function revertWordSwaps(before, after, { allowed = [], sameSound } = {}) {
  const tokenize = text => [...text.matchAll(/[\p{L}\p{M}][\p{L}\p{M}'’-]*/gu)].map(m => ({ word: m[0], key: m[0].toLowerCase().replace(/['’-]/g, ''), index: m.index }));
  const a = tokenize(before), b = tokenize(after);
  if (!a.length || !b.length || a.length * b.length > 2500000) return { text: after, reverted: [] };
  const known = new Set(allowed.flatMap(term => String(term).toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter(Boolean));
  const spoken = new Set(a.map(token => token.key));
  // Longest common subsequence over words.
  const rows = a.length + 1, cols = b.length + 1;
  const table = new Uint16Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i * cols + j] = a[i].key === b[j].key ? table[(i + 1) * cols + j + 1] + 1 : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
  const swaps = [];
  let i = 0, j = 0, gapA = [], gapB = [];
  const close = () => {
    if (gapA.length === 1 && gapB.length === 1) swaps.push([gapA[0], gapB[0]]);
    gapA = []; gapB = [];
  };
  while (i < a.length && j < b.length) {
    if (a[i].key === b[j].key) { close(); i++; j++; }
    else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) gapA.push(a[i++]);
    else gapB.push(b[j++]);
  }
  while (i < a.length) gapA.push(a[i++]);
  while (j < b.length) gapB.push(b[j++]);
  close();
  let text = after;
  const reverted = [];
  for (const [from, to] of swaps.sort((x, y) => y[1].index - x[1].index)) {
    if (known.has(to.key) || spoken.has(to.key) || !isDifferentWord(from.key, to.key, sameSound)) continue;
    const original = /^\p{Lu}/u.test(to.word) && !/^\p{Lu}/u.test(from.word) && (to.index === 0 || /[.!?]\s+$|\n\s*$/.test(text.slice(0, to.index))) ? from.word[0].toUpperCase() + from.word.slice(1) : from.word;
    text = text.slice(0, to.index) + original + text.slice(to.index + to.word.length);
    reverted.push({ from: to.word, to: original });
  }
  return { text, reverted: reverted.reverse() };
}

module.exports = { editProblem, revertWordSwaps, hasCorrectionCue, numberValues };
