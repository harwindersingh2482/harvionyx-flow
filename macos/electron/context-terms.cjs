// Picks the words on screen most likely to be misheard - names, product
// terms and code identifiers - from the focused field's text. They are used
// only locally, as recognition hints and spelling targets.

const WORD = /[\p{L}\p{N}_][\p{L}\p{N}_'’.-]*[\p{L}\p{N}_]|[\p{L}\p{N}_]/gu;
const STOP = new Set(['The', 'This', 'That', 'These', 'Those', 'There', 'Then', 'When', 'What', 'Where', 'Which', 'While', 'With', 'From', 'Your', 'You', 'And', 'But', 'For', 'Not', 'Yes', 'Hello', 'Thanks', 'Thank', 'Please', 'Dear', 'Regards', 'Best', 'Hi', 'Hey', 'I', 'We', 'It', 'If', 'In', 'On', 'At', 'To', 'Of', 'A', 'An', 'Is', 'Are', 'So', 'Ok', 'OK', 'Okay', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'Also', 'Just', 'Here', 'They', 'She', 'He', 'My', 'Our', 'How', 'Why', 'Can', 'Will', 'Let', 'Sure', 'Good', 'Great', 'New', 'Re', 'Fwd', 'Sent', 'Subject', 'To', 'Cc']);
const KEYWORDS = new Set(['const', 'let', 'var', 'function', 'return', 'import', 'export', 'from', 'class', 'public', 'private', 'static', 'void', 'true', 'false', 'null', 'undefined', 'async', 'await', 'self', 'this', 'def', 'elif', 'else', 'while', 'for', 'string', 'number', 'boolean', 'int']);

function isIdentifier(word) {
  return /^[a-z]+[A-Z][A-Za-z0-9]*$/.test(word) || /^[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*$/.test(word) || /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/i.test(word);
}

function extractContextTerms(text, { limit = 30 } = {}) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const counts = new Map();
  const sample = text.slice(-6000);
  const sentenceStart = new Set();
  for (const match of sample.matchAll(/(?:^|[.!?]\s+|\n\s*)([\p{Lu}][\p{L}]*)/gu)) sentenceStart.add(match.index + match[0].length - match[1].length);
  for (const match of sample.matchAll(WORD)) {
    const word = match[0].replace(/^[.'’-]+|[.'’-]+$/g, '');
    if (word.length < 3 || word.length > 40 || KEYWORDS.has(word) || /^\d+$/.test(word)) continue;
    let score = 0;
    if (isIdentifier(word)) score = 3;
    else if (/\p{L}/u.test(word) && /\p{N}/u.test(word)) score = 2;
    else if (/^\p{Lu}{2,}$/u.test(word) && word.length <= 8) score = 1.5;
    else if (/^\p{Lu}{2,}\p{Ll}{1,6}$/u.test(word)) score = 1.5; // OAuth, IDs
    else if (/^\p{Lu}\p{Ll}+$/u.test(word) && !STOP.has(word)) score = sentenceStart.has(match.index) ? 0.4 : 1.2;
    if (!score) continue;
    counts.set(word, (counts.get(word) || 0) + score);
  }
  return [...counts.entries()].filter(([, score]) => score >= 1).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([word]) => word);
}

// The user's own vocabulary comes first; screen terms only fill what is left.
function mergeVocabulary(userTerms, contextTerms, limit = 80) {
  const seen = new Set();
  const out = [];
  for (const term of [...(userTerms || []), ...(contextTerms || [])]) {
    const key = String(term).toLocaleLowerCase();
    if (!term || seen.has(key)) continue;
    seen.add(key);
    out.push(term);
    if (out.length >= limit) break;
  }
  return out;
}

module.exports = { extractContextTerms, mergeVocabulary, isIdentifier };
