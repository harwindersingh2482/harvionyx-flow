// Deterministic, offline cleanup applied to every dictation before (optional)
// AI editing. It must never change meaning: it only removes hesitation sounds,
// applies explicit spoken commands, fixes spacing/capitalisation, and expands
// the user's own snippets and replacements.

const { applyBacktrack } = require('./backtrack.cjs');
const { repairSpeech } = require('./speech-repair.cjs');

const FILLER_PATTERN = /(^|[\s,.;!?])(?:u+m+|u+h+|e+r+m+|e+r+|h+m+m*|m+h+m+|a+h+)(?=$|[\s,.;!?])[,]?/gi;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function phrasePattern(phrase) {
  return phrase.trim().split(/\s+/).map(escapeRegExp).join('[\\s,]+');
}

// Words after which "okay" carries meaning ("is that okay", "it's OK with
// me", "are you OK", "the OK button").
const OK_KEEP_BEFORE = new Set(['is', "it's", 'it’s', 'its', 'it', 'be', 'been', 'being', 'was', 'were', 'are', 'am', "i'm", 'i’m', "we're", 'we’re', "you're", 'you’re', "they're", 'they’re', "that's", 'that’s', 'that', 'this', 'everything', 'anything', 'something', 'you', 'me', 'us', 'them', 'him', 'feel', 'feels', 'felt', 'look', 'looks', 'seem', 'seems', 'sound', 'sounds', 'all', 'fine', 'totally', 'perfectly', 'pretty', 'mostly', 'not', 'quite', 'say', 'said', 'says', 'an', 'if', 'get', 'got', 'gets', 'very', 'really', 'so', 'just', 'stay', 'stays', 'the', 'our', 'your', 'their', 'his', 'her', 'my']);
const OK_TIC = /(^|[^\p{L}\p{N}'’]+)(okay|o\.k\.|ok)(?=$|[^\p{L}\p{N}'’])([,.!?]?)/giu;
// Words that are legitimately doubled in English.
const DOUBLE_OK = new Set(['had', 'that', 'is', 'do', 'very', 'bye', 'no', 'yes', 'ha', 'so', 'really', 'many', 'far', 'more']);

// Removes "OK"/"okay" used as a verbal tic in the middle or at the end of a
// clause ("put that in my app OK make sure") while keeping it where it carries
// meaning ("is that OK?", "it's OK", or a reply that starts with "Okay,").
function removeOkTics(text) {
  return text.replace(OK_TIC, (match, lead, _word, punct, offset, whole) => {
    const before = whole.slice(0, offset + lead.length);
    const previous = /([\p{L}\p{N}'’]+)[^\p{L}\p{N}'’]*$/u.exec(before);
    if (!previous) return match; // starts the dictation
    if (/[.!?]\s*$/.test(before)) return match; // starts a sentence: "Okay, next point"
    if (OK_KEEP_BEFORE.has(previous[1].toLocaleLowerCase())) return match;
    if (punct === '?') return match;
    const trimmedLead = lead.replace(/[\s,]+$/, '');
    // Keep sentence-ending punctuation so the next words still start a sentence.
    if (punct === '.' || punct === '!') return trimmedLead + punct;
    const rest = whole.slice(offset + match.length);
    return rest.trim() && !/^\s/.test(rest) ? trimmedLead + ' ' : trimmedLead;
  });
}

// "the the plan" -> "the plan", "I I think" -> "I think".
function removeStutters(text) {
  return text.replace(/(?<![\p{L}\p{N}'’])([\p{L}'’]+)(?:[ \t,]+\1(?![\p{L}\p{N}'’]))+/giu, (match, word) => (DOUBLE_OK.has(word.toLocaleLowerCase()) ? match : word));
}

function removeFillers(text) {
  return removeStutters(removeOkTics(text.replace(FILLER_PATTERN, (_match, lead) => lead)));
}

function applyVoiceCommands(text) {
  let result = text;
  // "scratch that" removes the sentence (or clause) spoken right before it.
  const scratch = /([^.!?\n]*[.!?]?)[\s,]*\bscratch\s+that\b[.,!?]?/i;
  let guard = 0;
  while (scratch.test(result) && guard < 20) {
    result = result.replace(scratch, '');
    guard += 1;
  }
  result = result
    .replace(/[\s,]*\b(?:start\s+a\s+new\s+paragraph|new\s+paragraph|new\s+point)\b[\s,.]*/gi, '\n\n')
    .replace(/[\s,.]*\bnew\s+line\b[\s,.]*/gi, '\n');
  return result;
}

function tidySpacing(text) {
  return text
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])(?=[^\s\d])/g, '$1 ')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/^[\s,.;:]+/, '')
    .replace(/[\s,;:]+$/, '')
    .trim();
}

function capitaliseSentences(text) {
  return text.replace(/(^|[.!?]\s+|\n+)(\p{Ll})/gu, (_m, lead, letter) => lead + letter.toLocaleUpperCase());
}

function normaliseList(items, keyA, keyB, limit) {
  if (!Array.isArray(items)) return [];
  return items
    .filter(item => item && typeof item[keyA] === 'string' && typeof item[keyB] === 'string' && item[keyA].trim())
    .slice(0, limit)
    .map(item => ({ [keyA]: item[keyA].trim(), [keyB]: item[keyB] }));
}

function applySnippets(text, snippets) {
  const list = normaliseList(snippets, 'trigger', 'expansion', 100)
    .sort((a, b) => b.trigger.length - a.trigger.length);
  let result = text;
  for (const { trigger, expansion } of list) {
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${phrasePattern(trigger)}(?=$|[^\\p{L}\\p{N}])[.!?]?`, 'giu');
    result = result.replace(pattern, (_m, lead) => lead + expansion);
  }
  return result;
}

function applyReplacements(text, replacements) {
  const list = normaliseList(replacements, 'from', 'to', 200)
    .sort((a, b) => b.from.length - a.from.length);
  let result = text;
  for (const { from, to } of list) {
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${phrasePattern(from)}(?=$|[^\\p{L}\\p{N}])`, 'giu');
    result = result.replace(pattern, (_m, lead) => lead + to);
  }
  return result;
}

// Builds paragraphs from recognised segments the way a person would write
// them: a pause after a finished sentence starts a new paragraph once the
// current one has some substance, and very long paragraphs break at the next
// sentence end. Short dictations stay as one paragraph.
function paragraphsFromSegments(segments, fallbackText = '') {
  const list = Array.isArray(segments)
    ? segments.filter(item => item && typeof item.text === 'string' && item.text.trim() && Number.isFinite(item.start) && Number.isFinite(item.end))
    : [];
  if (list.length < 2) return typeof fallbackText === 'string' ? fallbackText : '';
  const total = list.reduce((sum, item) => sum + countWords(item.text), 0);
  if (total < 45) return list.map(item => item.text.trim()).join(' ');
  const paragraphs = [];
  let current = [];
  let words = 0;
  list.forEach((segment, index) => {
    const piece = segment.text.trim();
    current.push(piece);
    words += countWords(piece);
    const next = list[index + 1];
    if (!next) return;
    const endsSentence = /[.!?]["'”’)]?$/.test(piece);
    const gap = next.start - segment.end;
    if (endsSentence && ((gap >= 1.2 && words >= 22) || words >= 80)) {
      paragraphs.push(current.join(' '));
      current = [];
      words = 0;
    }
  });
  if (current.length) paragraphs.push(current.join(' '));
  return paragraphs.join('\n\n');
}

function formatDictation(text, options = {}) {
  if (typeof text !== 'string') return '';
  let result = text.replace(/\r\n?/g, '\n');
  if (options.removeFillers !== false) result = removeFillers(result);
  if (options.voiceCommands !== false) result = applyVoiceCommands(result);
  if (options.backtrack) {
    // Restarts, restated instructions and doubled words first; the short
    // in-clause corrections after.
    const repaired = repairSpeech(result, { words: options.words });
    if (typeof options.onRepairs === 'function' && repaired.repairs.length) options.onRepairs(repaired.repairs);
    result = applyBacktrack(repaired.text);
  } else if (options.removeFillers !== false) {
    const repaired = repairSpeech(result, { words: options.words, corrections: false });
    if (typeof options.onRepairs === 'function' && repaired.repairs.length) options.onRepairs(repaired.repairs);
    result = repaired.text;
  }
  result = tidySpacing(result);
  if (result) result = capitaliseSentences(result);
  result = applySnippets(result, options.snippets);
  result = applyReplacements(result, options.replacements);
  return result.trim();
}

function countWords(text) {
  if (typeof text !== 'string') return 0;
  const words = text.trim().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return words ? words.length : 0;
}

module.exports = { formatDictation, paragraphsFromSegments, removeOkTics, removeStutters, removeFillers, applyVoiceCommands, applySnippets, applyReplacements, countWords };
