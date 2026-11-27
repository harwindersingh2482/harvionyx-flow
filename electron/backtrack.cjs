// Backtrack: when a speaker corrects themselves mid-sentence ("at 2, actually
// 3" or "send it to the team, no wait, the manager"), keep only the corrected
// version. It runs offline before any AI edit and only rewrites when it can
// find what the correction replaces, so ordinary uses of "actually" survive.

const CUE = String.raw`(?:no\s+wait|wait\s+no|no\s+sorry|sorry\s+no|or\s+rather|i\s+mean|i\s+meant|make\s+that|correction|actually|no)`;
// The cue must follow a pause (comma, dash or ellipsis) so "I actually like it"
// and "say no to that" are untouched.
const CUE_PATTERN = new RegExp(String.raw`\s*(?:,|—|–|-{1,2}|\.\.\.|…)\s*${CUE}\b[,.:]?\s+`, 'giu');
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’:.-]*/gu;
const NUMBER = /^(?:\d[\d:.,]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|quarter)$/i;
const NUMBER_TAIL = /^(?:am|pm|a\.m\.|p\.m\.|o['’]clock|percent|%|hours?|minutes?|days?|weeks?|dollars?|rupees?|k)$/i;
const MAX_LOOKBACK_WORDS = 8;

function wordsWithOffsets(text) {
  const words = [];
  for (const match of text.matchAll(WORD)) words.push({ word: match[0].replace(/[.:]+$/, ''), start: match.index, end: match.index + match[0].length });
  return words;
}

// Weak cues ("actually", "I mean", "no") also appear in ordinary speech, so
// they only rewrite on strong evidence: a number for a number, a name for a
// name, or a short restatement that restarts on a content word.
const WEAK_CUES = new Set(['actually', 'i mean', 'no']);

// Returns the offset in `before` where the abandoned phrase starts, or -1.
function findAbandonedStart(before, correction, weak = false) {
  const clauseStart = Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), before.lastIndexOf('! '), before.lastIndexOf('\n')) + 1;
  const clause = before.slice(clauseStart);
  const words = wordsWithOffsets(clause).slice(-MAX_LOOKBACK_WORDS);
  const next = wordsWithOffsets(correction);
  if (!words.length || !next.length) return -1;
  const first = next[0].word.toLocaleLowerCase();
  // 1) The correction restarts with a word that was just said: "to the team, no, the manager".
  const restartAllowed = !weak || (first.length >= 4 && next.length <= 4);
  for (let i = words.length - 1; restartAllowed && i >= 0; i -= 1) {
    if (words[i].word.toLocaleLowerCase() === first) return clauseStart + words[i].start;
  }
  // 2) A number replaces the last number: "at 2, actually 3", "five, no, six people".
  if (NUMBER.test(first)) {
    for (let i = words.length - 1; i >= 0; i -= 1) {
      if (NUMBER.test(words[i].word)) {
        const tailIsUnit = words[i + 1] && NUMBER_TAIL.test(words[i + 1].word) && i + 1 === words.length - 1;
        if (i === words.length - 1 || tailIsUnit) return clauseStart + words[i].start;
        break;
      }
    }
  }
  // 3) A single replacement word for the last word of a short phrase: "Tuesday, no, Wednesday".
  if (next.length <= 2 && /^\p{Lu}/u.test(next[0].word) && /^\p{Lu}/u.test(words[words.length - 1].word) && words.length > 1) {
    return clauseStart + words[words.length - 1].start;
  }
  return -1;
}

function applyBacktrack(text) {
  if (typeof text !== 'string' || !text) return text;
  let result = text;
  for (let guard = 0; guard < 10; guard += 1) {
    CUE_PATTERN.lastIndex = 0;
    let changed = false;
    let match;
    while ((match = CUE_PATTERN.exec(result))) {
      const before = result.slice(0, match.index);
      const after = result.slice(match.index + match[0].length);
      const cueWord = match[0].trim().replace(/^[,—–.…-]+\s*/, '').replace(/[,.:]+$/, '').replace(/\s+/g, ' ').toLocaleLowerCase();
      const start = findAbandonedStart(before, after, WEAK_CUES.has(cueWord));
      if (start < 0) continue;
      result = before.slice(0, start) + after;
      changed = true;
      break;
    }
    if (!changed) break;
  }
  return result;
}

module.exports = { applyBacktrack };
