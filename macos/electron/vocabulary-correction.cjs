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

const { accentKey } = require('./pronunciation.cjs');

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
  // Three characters are enough only for an identifier with a digit ("n8n").
  if (letters.length < 3 || (letters.length < 4 && !/\p{N}/u.test(term))) return false;
  return /\p{Lu}/u.test(term) || /\p{N}/u.test(term) || /\s/.test(term.trim());
}

function prepareTerms(vocabulary, aliases) {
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
    // Forms this term was heard as before (taught by voice, or learned from a fix).
    const heard = aliases instanceof Map ? (aliases.get(key) || []) : [];
    terms.push({
      term, words, letters: lettersOnly(term), sound: soundKey(term), accent: accentKey(term),
      aliases: heard.map(item => ({ letters: lettersOnly(item), accent: accentKey(item) })).filter(alias => alias.letters.length >= 3),
    });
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
  // A form this term was heard as before. The exact form is trusted; a close
  // variant of it must be written like a name.
  for (const alias of entry.aliases || []) {
    if (letters === alias.letters) return 0.97;
    if (Math.abs(letters.length - alias.letters.length) <= 2 && similarity(letters, alias.letters) >= 0.75 && accentKey(candidate) === alias.accent && (size > 1 || /^\p{Lu}/u.test(candidate))) return 0.84;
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
  // One of the user's own names heard with a commonly confused sound (b/v,
  // d/t) and otherwise spelled the same: "Baibhav" for "Vaibhav".
  if (entry.personal && size === 1 && entry.words === 1 && spelling >= 0.8 && /^\p{Lu}/u.test(candidate) && accentKey(candidate) === entry.accent) return 0.84;
  // A full name of several words where one word was heard with a commonly
  // confused sound (b/v, d/t). Several words agreeing is strong evidence.
  if (size > 1 && entry.words > 1 && size === entry.words && spelling >= 0.7 && /^\p{Lu}/u.test(candidate) && accentKey(candidate) === entry.accent) return 0.83;
  // For long proper names, allow one missing interior consonant when
  // both ends agree. Restrict this weaker evidence to personal terms.
  if (entry.personal && size === 1 && entry.words === 1 && /^\p{Lu}\p{L}{7,}$/u.test(candidate)
      && entry.letters.length >= 8 && spelling >= 0.62 && letters.slice(0, 3) === entry.letters.slice(0, 3)) {
    const key = soundKey(candidate);
    if (key.length >= 5 && entry.sound.length >= 5 && key.endsWith(entry.sound.slice(-3))
        && editDistance(key, entry.sound) <= 1) return sound ? 0.81 : 0.78;
  }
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

function correctVocabulary(text, vocabulary, { maxCorrections = 20, personal = vocabulary, aliases } = {}) {
  if (typeof text !== 'string' || !text.trim()) return { text: typeof text === 'string' ? text : '', corrections: [] };
  const terms = prepareTerms(vocabulary, aliases);
  const trusted = new Set(Array.isArray(personal) ? personal : []);
  for (const entry of terms) entry.personal = trusted.has(entry.term);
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
        if (best && score >= 0.78 && score <= 0.81 && best.score >= 0.78 && best.score <= 0.81 && best.entry !== entry) {
          best.ambiguous = true;
          continue;
        }
        if (score > 0 && (!best || score > best.score || (score === best.score && size > best.size))) best = { size, entry, score, heard };
      }
      if (best?.score === 2) break;
    }
    if (best && !best.ambiguous) {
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

// Writes a dictionary term with the user's own capitalisation when the same
// letters were written in another case ("N8N" -> "n8n", "github" -> "GitHub").
// Only terms with unusual casing qualify, so an ordinary word in the
// dictionary never recapitalises normal prose.
function restoreTermCasing(text, vocabulary) {
  if (typeof text !== 'string' || !Array.isArray(vocabulary)) return text;
  let result = text;
  for (const raw of vocabulary) {
    const term = typeof raw === 'string' ? raw.trim() : '';
    if (term.length < 2 || term.length > 80 || /\s/.test(term) || /^\p{Lu}?\p{Ll}+$/u.test(term) || !/^[\p{L}\p{N}][\p{L}\p{N}._+#-]*$/u.test(term)) continue;
    const pattern = new RegExp('(?<![\\p{L}\\p{N}])' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'giu');
    result = result.replace(pattern, term);
  }
  return result;
}

module.exports = { correctVocabulary, prioritiseVocabulary, soundKey, similarity, isDistinctive, restoreTermCasing };
