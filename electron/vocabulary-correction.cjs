// Fixes near-misses of the user's custom vocabulary after speech-to-text.
// Whisper only treats vocabulary as a hint, so a name like "Harvionyx" often
// comes back as "Harvey onyx" or "Harvionix". This pass compares short runs of
// recognised words with each dictionary term by spelling and by sound, and
// swaps in the exact spelling only when the match is close. It is
// deliberately strict: it never touches common words, never crosses
// punctuation, and leaves anything that is not clearly the same term alone.

// Words that are never part of a misheard term. Matching them would turn
// everyday speech into dictionary terms ("the" + "sis" -> "Thesis").
const STOPWORDS = new Set(('a an and are as at be but by can do for from had has have he her his i if in is it its me my no not of on or our she so that the their them then there they this to up us was we were what when which who will with you your yes ok okay hi hey').split(' '));

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’]*/gu;

function lettersOnly(text) {
  return text.toLocaleLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
}

// A small English-leaning sound key (in the spirit of Metaphone): it maps
// spellings that sound alike to the same key, e.g. "Harvionix" and
// "Harvionyx", or "Kloud" and "Cloud".
function soundKey(text) {
  let s = lettersOnly(text);
  if (!s) return '';
  s = s
    .replace(/ph/g, 'f')
    .replace(/gh/g, 'g')
    .replace(/ck/g, 'k')
    .replace(/sch/g, 'sk')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/z/g, 's')
    .replace(/w(?=[aeiou])/g, 'v')
    .replace(/y/g, 'i')
    .replace(/([^aeiou])h/g, '$1');
  const first = s[0];
  // Keep the first letter, drop later vowels, collapse repeats.
  const rest = s.slice(1).replace(/[aeiou]/g, '');
  return (first + rest).replace(/(.)\1+/g, '$1');
}

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

function similarity(a, b) {
  const longest = Math.max(a.length, b.length);
  return longest ? 1 - editDistance(a, b) / longest : 0;
}

// Only distinctive terms are corrected: names, brands, acronyms and jargon.
// A plain lowercase dictionary word ("budget") is left to Whisper's hint.
function isDistinctive(term) {
  const letters = lettersOnly(term);
  if (letters.length < 4) return false;
  return /\p{Lu}/u.test(term) || /\p{N}/u.test(term) || /\s/.test(term.trim());
}

function prepareTerms(vocabulary) {
  if (!Array.isArray(vocabulary)) return [];
  const seen = new Set();
  const terms = [];
  for (const raw of vocabulary) {
    if (typeof raw !== 'string') continue;
    const term = raw.trim();
    const key = term.toLocaleLowerCase();
    if (!term || seen.has(key) || !isDistinctive(term)) continue;
    seen.add(key);
    const words = term.split(/\s+/).length;
    terms.push({ term, words, letters: lettersOnly(term), sound: soundKey(term) });
  }
  return terms;
}

// Score how likely a run of heard words is the dictionary term.
function matchScore(candidate, entry, size) {
  const letters = lettersOnly(candidate);
  if (!letters) return 0;
  if (letters === entry.letters) {
    // Same letters, different case or spacing ("chat GPT" -> "ChatGPT").
    // A lone lowercase word that matches a Title-case term ("century" vs
    // the brand "Century") may just be the ordinary word, so leave it.
    const ordinaryWord = size === 1 && entry.words === 1 && !/[\p{N}]/u.test(entry.term) && !/.\p{Lu}/u.test(entry.term);
    return ordinaryWord ? 0 : 1;
  }
  // Very different lengths are different words.
  if (Math.abs(letters.length - entry.letters.length) > Math.max(2, Math.round(entry.letters.length * 0.3))) return 0;
  const spelling = similarity(letters, entry.letters);
  const sound = soundKey(candidate) === entry.sound;
  if (spelling >= 0.86) return spelling;
  // Sounding alike is enough only when Whisper already treated the heard
  // words as a name (capitalised) or split the term into several words. A
  // lone lowercase word is usually a real word ("sentry" is not "Century").
  const looksLikeName = size > 1 || /^\p{Lu}/u.test(candidate);
  if (sound && spelling >= 0.7 && looksLikeName) return 0.85 + spelling / 100;
  return 0;
}

// Split text into word tokens with positions, marking where punctuation sits
// between words so a match never spans two sentences or clauses.
function tokenize(text) {
  const tokens = [];
  for (const match of text.matchAll(WORD)) {
    const start = match.index;
    const previous = tokens[tokens.length - 1];
    const gap = previous ? text.slice(previous.end, start) : '';
    tokens.push({ text: match[0], start, end: start + match[0].length, joined: !previous || /^[\s-]*$/.test(gap) });
  }
  return tokens;
}

function correctVocabulary(text, vocabulary, { maxCorrections = 20 } = {}) {
  if (typeof text !== 'string' || !text.trim()) return { text: typeof text === 'string' ? text : '', corrections: [] };
  const terms = prepareTerms(vocabulary);
  if (!terms.length) return { text, corrections: [] };
  const tokens = tokenize(text);
  const edits = [];
  let index = 0;
  while (index < tokens.length && edits.length < maxCorrections) {
    let best = null;
    for (const entry of terms) {
      // A one-word term can be heard as one to three words; a multi-word
      // term as one word fewer or more than it has.
      const min = Math.max(1, entry.words - 1);
      const max = Math.min(tokens.length - index, entry.words + (entry.words === 1 ? 2 : 1));
      for (let size = min; size <= max; size += 1) {
        const run = tokens.slice(index, index + size);
        if (run.slice(1).some(token => !token.joined)) break;
        if (size > 1 && run.some(token => STOPWORDS.has(token.text.toLocaleLowerCase()))) continue;
        if (size === 1 && STOPWORDS.has(run[0].text.toLocaleLowerCase())) continue;
        const heard = text.slice(run[0].start, run[run.length - 1].end);
        if (heard === entry.term) { best = { size, entry, score: 2, heard }; break; }
        const score = matchScore(heard, entry, size);
        if (score > 0 && (!best || score > best.score || (score === best.score && size > best.size))) best = { size, entry, score, heard };
      }
      if (best?.score === 2) break;
    }
    if (best) {
      const run = tokens.slice(index, index + best.size);
      if (best.heard !== best.entry.term) {
        edits.push({ start: run[0].start, end: run[run.length - 1].end, heard: best.heard, term: best.entry.term });
      }
      index += best.size;
    } else {
      index += 1;
    }
  }
  if (!edits.length) return { text, corrections: [] };
  let result = '';
  let cursor = 0;
  for (const edit of edits) {
    result += text.slice(cursor, edit.start) + edit.term;
    cursor = edit.end;
  }
  result += text.slice(cursor);
  return { text: result, corrections: edits.map(({ heard, term }) => ({ heard, term })) };
}

// Orders vocabulary for the recogniser's limited hint space. Whisper reads
// only about 220 tokens of hints and silently drops the rest, so the newest
// terms (most likely to matter now) go first and the list stops at a budget
// instead of being cut mid-way.
function prioritiseVocabulary(vocabulary, budgetChars = 600) {
  if (!Array.isArray(vocabulary)) return [];
  const unique = [];
  const seen = new Set();
  for (let i = vocabulary.length - 1; i >= 0; i -= 1) {
    const term = typeof vocabulary[i] === 'string' ? vocabulary[i].trim() : '';
    const key = term.toLocaleLowerCase();
    if (!term || seen.has(key)) continue;
    seen.add(key);
    unique.push(term);
  }
  const chosen = [];
  let used = 0;
  for (const term of unique) {
    const cost = term.length + 2;
    if (used + cost > budgetChars) continue;
    chosen.push(term);
    used += cost;
  }
  return chosen;
}

module.exports = { correctVocabulary, prioritiseVocabulary, soundKey, similarity, isDistinctive };
