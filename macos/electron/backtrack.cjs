// Backtrack: when a speaker corrects themselves mid-sentence ("at 2, actually
// 3" or "send it to the team, no wait, the manager"), keep only the corrected
// version. It runs offline before any AI edit and only rewrites when it can
// find what the correction replaces, so ordinary uses of "actually" survive.

// Cues that only ever mean "replace what I just said"; these may also open a
// new sentence ("... cafe. Actually no, make that the lobby.").
const STRONG = String.raw`(?:(?:actually|oh|sorry)[,\s]+)?(?:no[,\s]+wait|wait[,\s]+no|scratch\s+that|no[,\s]+sorry|sorry[,\s]+no|sorry[,\s]+i\s+mean[t]?|i\s+meant|or\s+rather|correction|no[,\s]+make\s+(?:that|it)|no[,\s]+i\s+mean[t]?|make\s+that)`;
const CUE = String.raw`(?:${STRONG}|i\s+mean|actually|no)`;
// The cue must follow a pause (comma, dash or ellipsis) so "I actually like it"
// and "say no to that" are untouched.
const CUE_PATTERN = new RegExp(String.raw`\s*(?:(?:,|—|–|-{1,2}|\.\.\.|…)\s*${CUE}|[.!?]\s*${STRONG})\b[,.:]?\s+(?:i\s+mean[t]?\s+)?`, 'giu');
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’:.-]*/gu;
const NUMBER = /^(?:\d[\d:.,]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|lakhs|crore|crores|million|half|quarter)$/i;
const PRONOUN = /^(?:it|that|this|them|they|he|she)$/i;
const PREPOSITION = /^(?:to|for|on|at|in|with|by|from|before|after|until|into)$/i;
const ADDITIVE = /\b(?:also|too|as well|another|and then|in addition)\b/i;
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
    if (words[i].word.toLocaleLowerCase() !== first) continue;
    // "send the invoice to A, no wait, send it to B": cutting here would lose
    // what "it" stands for, so this is left to the object-keeping rule.
    if (next[1] && PRONOUN.test(next[1].word) && words[i + 1] && words[i + 1].word.toLocaleLowerCase() !== next[1].word.toLocaleLowerCase()) return -1;
    return clauseStart + words[i].start;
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

// Corrections that keep part of the original statement. Returns the whole
// rewritten text, or null when none of the patterns applies.
function resolveKeeping(before, after) {
  const clauseStart = Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), before.lastIndexOf('! '), before.lastIndexOf('\n')) + 1;
  const clause = before.slice(clauseStart);
  const sentence = after.match(/^[^.!?\n]*/)[0];
  const tail = after.slice(sentence.length);
  const said = wordsWithOffsets(clause);
  const next = wordsWithOffsets(sentence);
  if (said.length < 2 || !next.length || next.length > 12) return null;
  const lower = item => item.word.toLocaleLowerCase();
  // A new count for the same thing: "fifteen chairs for the office, sorry, I mean twenty five chairs".
  let numbers = 0;
  while (numbers < next.length && NUMBER.test(next[numbers].word)) numbers += 1;
  if (numbers && numbers === next.length - 1) {
    for (let end = said.length - 2; end >= 0; end -= 1) {
      if (!NUMBER.test(said[end].word) || lower(said[end + 1]) !== lower(next[numbers])) continue;
      let first = end;
      while (first > 0 && NUMBER.test(said[first - 1].word)) first -= 1;
      return before.slice(0, clauseStart + said[first].start) + sentence.slice(next[0].start, next[numbers - 1].end) + clause.slice(said[end].end) + tail;
    }
  }
  // "The workshop starts at 9. Sorry, I meant it starts at 10": the pronoun stands for the original subject.
  if (next.length > 2 && PRONOUN.test(next[0].word) && next[1].word.length >= 3) {
    for (let i = said.length - 1; i >= 1; i -= 1) {
      if (lower(said[i]) === lower(next[1])) return before.slice(0, clauseStart + said[i].start) + sentence.slice(next[1].start) + tail;
    }
  }
  // "Send the invoice to Priya, no wait, send it to Karan": keep the object the pronoun stands for.
  if (next.length > 3 && PRONOUN.test(next[1].word) && PREPOSITION.test(next[2].word)) {
    for (let i = said.length - 3; i >= 0; i -= 1) {
      if (lower(said[i]) !== lower(next[0]) || PRONOUN.test(said[i + 1].word)) continue;
      let stop = i + 2;
      while (stop < said.length && !PREPOSITION.test(said[stop].word)) stop += 1;
      if (stop >= said.length) return null;
      return before.slice(0, clauseStart + said[i].start) + clause.slice(said[i].start, said[stop - 1].end) + ' ' + sentence.slice(next[2].start) + tail;
    }
  }
  return null;
}

function applyBacktrack(text) {
  if (typeof text !== 'string' || !text) return text;
  // A repeated action and matching time slot establish what was abandoned,
  // even when speech recognition puts the pause after the correction cue.
  const day = '(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today)';
  // Replace the appointment slot only when the speaker moves the same event.
  const clock = '(?:[01]?\\d|2[0-3])(?:[:.]\\d{2})?(?:[ \\t\\u202f\\u00a0]*[ap]\\.?m\\.?)?';
  const slot = '(?:(?:on\\s+)?'+day+'(?:\\s+at\\s+'+clock+')?|at\\s+'+clock+')';
  const move = new RegExp(
    '\\b((?:schedule|book|arrange|plan|hold|set up|move|reschedule|set)\\s+[^.!?;\\n]{1,90}?\\s+)(for\\s+)?('+slot+')'+
    '[\\s,.:!—–-]+(?:actually|sorry|no wait|i mean|correction)[\\s,.:!—–-]+'+
    '(?:(?:let[\\x27’]?s|we should|please|can we)\\s+)?(?:move|shift|reschedule|change|push|switch|make)\\s+(?:it|that)\\s+(?:(?:to|for)\\s+)?('+slot+')'+
    '(?=\\s+instead\\b|[.!?](?:\\s|$)|$)', 'giu');
  text = text.replace(move, (whole, subject, prep, previous, replacement) => {
    if (/\b(?:not|never|or|if|unless)\b/i.test(subject)) return whole;
    if (/^at\s/i.test(replacement) && !/^at\s/i.test(previous)) {
      replacement = previous.split(/\s+at\s/i)[0] + ' ' + replacement;
    }
    return subject + (prep || '') + replacement;
  });
  const restart = new RegExp(
    String.raw`\b(launch|ship|publish|release|schedule|move|send|hold|book|meet|start|finish|deliver|deploy|post|call|visit)(\s+(?:(?:the|our|this|that|my|your)\s+[\p{L}\d-]+|it))?(\s+on)?\s+(${day})[\s,.:!—–-]+(?:actually|sorry|no wait|i mean)[\s,.:!—–-]+(?:(?:let['’]?s|we should|we can|please)\s+)?\1(\s+it)?(\s+on)?\s+(${day})\b`,
    'giu',
  );
  let result = text.replace(restart, (whole, verb, object, on, oldDay, pronoun, newOn, dayName) => {
    if (pronoun && !object) return whole;
    const preposition = /^(today|tomorrow)$/i.test(dayName) ? '' : (newOn || on || '');
    return verb + (object || '') + preposition + ' ' + dayName;
  });
  // A day corrected in passing, with the sentence carrying on afterwards:
  // "on Tuesday, actually Friday, at 4 PM" -> "on Friday at 4 PM".
  const weekday = '(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)';
  result = result.replace(
    new RegExp('\\b' + weekday + '\\s*[,—–-]\\s*(?:actually|sorry|no wait|no|i mean|make that)[,\\s]+(' + weekday + ')\\s*,(?=\\s+\\S)', 'giu'),
    (_, replacement) => replacement,
  );
  for (let guard = 0; guard < 10; guard += 1) {
    CUE_PATTERN.lastIndex = 0;
    let changed = false;
    let match;
    while ((match = CUE_PATTERN.exec(result))) {
      const before = result.slice(0, match.index);
      const after = result.slice(match.index + match[0].length);
      const cueText = match[0].trim().replace(/^[,—–.…!?-]+\s*/, '').replace(/[,.:]+$/, '').toLocaleLowerCase();
      const cueWord = cueText.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
      const weak = WEAK_CUES.has(cueWord);
      const kept = weak && cueWord !== 'i mean' ? null : resolveKeeping(before, after);
      if (kept !== null) { result = kept; changed = true; break; }
      // After a full stop only a short restatement is a correction; a longer
      // or additive sentence is new information.
      const opensSentence = /^\s*[.!?]/.test(match[0]);
      if (opensSentence && (ADDITIVE.test(after.match(/^[^.!?\n]*/)[0]) || wordsWithOffsets(after.match(/^[^.!?\n]*/)[0]).length > 8)) continue;
      const start = findAbandonedStart(before, after, weak);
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
