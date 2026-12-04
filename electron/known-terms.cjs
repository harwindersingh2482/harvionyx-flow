// Widely used technical terms and Indian names that are not in the user's own
// dictionary. Three careful uses of the bundled lists (known-terms-data.cjs):
//
//   1. Casing: a term written with the right letters but the wrong capitals
//      ("Langchain", "N8n", "Postgresql") gets its usual form.
//   2. A near miss of a technical term ("Pinecon") is corrected only when it
//      is written as a name, sounds the same, differs by one letter from
//      exactly one known term, and the sentence already names another one.
//   3. A surname directly after a known Indian given name ("Vaishnavi Ayer")
//      is corrected only when it is not a known name itself and sounds the
//      same as, and is one letter from, exactly one known surname.
//
//   4. In a list of people given by full name, "Aishwarya, Venkatesh" is one
//      person when it is the only pair of single names, the first is a known
//      given name and the second a known surname.
//
// Anything else is left as recognised. The user's dictionary always wins.

const { TECH_TERMS, INDIAN_GIVEN_NAMES, INDIAN_SURNAMES } = require('./known-terms-data.cjs');
const { accentKey } = require('./pronunciation.cjs');

const fold = text => text.toLocaleLowerCase();
const techSingle = new Map();
const techPhrases = [];
for (const term of TECH_TERMS) {
  if (/\s/.test(term)) techPhrases.push(term);
  else techSingle.set(fold(term), term);
}
// "Nextjs" and "Next js" for "Next.js": terms written with a dot or hyphen,
// looked up without it.
const squash = text => fold(text).replace(/[^\p{L}\p{N}]/gu, '');
const techSquashed = new Map();
const clashes = new Set();
for (const term of techSingle.values()) {
  if (!/[.-]/.test(term)) continue;
  const key = squash(term);
  if (key.length < 5 || techSingle.has(key)) continue;
  if (techSquashed.has(key)) clashes.add(key); else techSquashed.set(key, term);
}
for (const key of clashes) techSquashed.delete(key);
const givenNames = new Set(INDIAN_GIVEN_NAMES.map(fold));
const surnames = new Map(INDIAN_SURNAMES.map(name => [fold(name), name]));
// Near-miss candidates, grouped by how they sound.
const techBySound = new Map();
for (const term of techSingle.values()) {
  if (term.length < 6 || !/^\p{L}+$/u.test(term)) continue;
  const key = accentKey(term);
  if (!techBySound.has(key)) techBySound.set(key, []);
  techBySound.get(key).push(term);
}
const surnamesBySound = new Map();
for (const name of surnames.values()) {
  const key = accentKey(name);
  if (!surnamesBySound.has(key)) surnamesBySound.set(key, []);
  surnamesBySound.get(key).push(name);
}

function editDistance(a, b) {
  if (a === b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length];
}

// A term whose capitals carry information: "GitHub", "n8n", "API", "PostgreSQL".
const distinctiveCasing = term => /.\p{Lu}/u.test(term) || /\p{N}/u.test(term) || /^\p{Ll}/u.test(term);

function onlyMatch(candidates, heard, maxDistance) {
  const lower = fold(heard);
  let best = null, bestDistance = Infinity, tie = false;
  for (const candidate of candidates || []) {
    const other = fold(candidate);
    if (other[0] !== lower[0] && candidate.length < 6) { /* first letter may differ for vowels only */ }
    const distance = editDistance(lower, other);
    if (distance === 0 || distance > maxDistance) continue;
    if (distance < bestDistance) { best = candidate; bestDistance = distance; tie = false; }
    else if (distance === bestDistance) tie = true;
  }
  return best && !tie ? best : null;
}

// Ambiguous recognizer spellings are local to a software discussion.
// Never teach these as unconditional replacements.
const toolAliases = new Map(['n10', 'anatan', 'anetan', 'anadan', 'enetan', 'netan', 'anaten', 'netent', 'nn', 'n8', 'nhn'].map(alias => [alias, 'n8n']));
function toolContext(sentence, word, own) {
  if (!toolAliases.has(fold(word))) return null;
  if (/\b(?:model|serial|part|route|bus|road|highway|postcode|address|device|phone|chip|board|version|code|identifier|named|called|person|contact)\b/i.test(sentence)) return null;
  const software = /\b(?:integrat\w*|automat\w*|workflows?|tools?|platforms?|webhooks?|pipelines?|software|orchestrat\w*|stack|plugins?|nodes?)\b/i.test(sentence);
  const peers = new Set((sentence.match(TOKEN) || []).map(fold).filter(k=>techSingle.has(k) && k.length>=5));
  if (!(peers.size >= 2 || (software && peers.size >= 1) || /\b(?:workflow automation|automation workflows?|webhook nodes?)\b/i.test(sentence))) return null;
  const target = toolAliases.get(fold(word));
  return own.has(fold(word)) ? null : target;
}

const TOKEN = /[\p{L}\p{N}]+(?:[.+#'’-][\p{L}\p{N}]+)*[+#]*/gu;

function applyKnownTerms(text, { vocabulary = [], casingOnly = false } = {}) {
  if (typeof text !== 'string' || !text.trim()) return { text: typeof text === 'string' ? text : '', corrections: [] };
  const own = new Set((Array.isArray(vocabulary) ? vocabulary : []).filter(term => typeof term === 'string').flatMap(term => fold(term).split(/\s+/)));
  const corrections = [];
  const edits = [];
  const matches = [...text.matchAll(TOKEN)];
  const sentenceOf = index => {
    const start = Math.max(text.lastIndexOf('. ', index), text.lastIndexOf('\n', index), text.lastIndexOf('? ', index), text.lastIndexOf('! ', index)) + 1;
    const stops = [text.indexOf('. ', index), text.indexOf('\n', index), text.indexOf('? ', index), text.indexOf('! ', index)].filter(at => at >= 0);
    return text.slice(start, stops.length ? Math.min(...stops) : text.length);
  };
  const startsSentence = index => index === 0 || /(?:[.!?]\s+|\n\s*|^\s*)$/.test(text.slice(0, index));
  const namesTech = sentence => (sentence.match(TOKEN) || []).filter(word => { const term = techSingle.get(fold(word)); return term && distinctiveCasing(term) && term.length >= 4; });
  for (let i = 0; i < matches.length; i += 1) {
    const word = matches[i][0];
    const at = matches[i].index;
    const lower = fold(word);
    if (own.has(lower)) continue;
    if (!casingOnly && toolAliases.has(lower) && !/[@/#\\._-]/.test(text[at-1] || '') &&
        !/[@/\\_-]/.test(text[at+word.length] || '')) {
      const term = toolContext(sentenceOf(at), word, own);
      if (term) {
        edits.push({ at, end: at + word.length, term, heard: word, kind: 'contextual-tool' });
        continue;
      }
    }
    const known = techSingle.get(lower);
    if (known) {
      if (known === word || !distinctiveCasing(known)) continue;
      // Short acronyms collide with ordinary words and abbreviations ("Md", "it").
      if (known.length <= 3 && !/\p{N}/u.test(known)) continue;
      const lowercase = word === lower;
      // A plain lowercase word is respelled only when it cannot be an ordinary
      // word: long enough and its usual form has an inner capital or a digit.
      if (lowercase && !(known.length >= 5 && (/.\p{Lu}/u.test(known) || /\p{N}/u.test(known)))) continue;
      // "Dbt" starting a sentence may simply be the sentence capital.
      if (!lowercase && /^\p{Ll}/u.test(known) && startsSentence(at) && word === known[0].toLocaleUpperCase() + known.slice(1) && !/\p{N}/u.test(known)) continue;
      edits.push({ at, end: at + word.length, term: known, heard: word, kind: 'casing' });
      continue;
    }
    // Written without its dot or hyphen, as one word or as two.
    const following = matches[i + 1];
    if (following && text.slice(at + word.length, following.index) === ' ' && /^\p{L}{2,3}$/u.test(following[0])) {
      const pair = techSquashed.get(lower + fold(following[0]));
      if (pair && fold(pair) === lower + '.' + fold(following[0]) && (word !== lower || following[0] !== fold(following[0])) && !startsSentence(at)) { edits.push({ at, end: following.index + following[0].length, term: pair, heard: word + ' ' + following[0], kind: 'casing' }); i += 1; continue; }
    }
    const joined = /^[\p{L}\p{N}]+$/u.test(word) ? techSquashed.get(lower) : null;
    if (joined) { edits.push({ at, end: at + word.length, term: joined, heard: word, kind: 'casing' }); continue; }
    if (casingOnly) continue;
    const named = /^\p{Lu}\p{Ll}+$/u.test(word);
    if (!named) continue;
    // 3) Surname after a known given name.
    const previous = i > 0 ? matches[i - 1] : null;
    if (previous && /^\s+$/.test(text.slice(previous.index + previous[0].length, at)) && givenNames.has(fold(previous[0])) && /^\p{Lu}/u.test(previous[0])
        && !surnames.has(lower) && !givenNames.has(lower) && word.length >= 4) {
      const match = onlyMatch(surnamesBySound.get(accentKey(word)), word, 1);
      if (match && Math.abs(match.length - word.length) <= 1) { edits.push({ at, end: at + word.length, term: match, heard: word, kind: 'name' }); continue; }
    }
    // 2) Near miss of a technical term, among other technical terms.
    if (word.length >= 6 && !startsSentence(at) && !givenNames.has(lower) && !surnames.has(lower)) {
      const match = onlyMatch(techBySound.get(accentKey(word)), word, word.length >= 9 ? 2 : 1);
      if (match && fold(match)[0] === lower[0] && namesTech(sentenceOf(at)).some(other => fold(other) !== lower)) edits.push({ at, end: at + word.length, term: match, heard: word, kind: 'term' });
    }
  }
  // Multi-word terms: casing only ("google cloud platform" is left alone unless capitalised somewhere).
  let result = '';
  let cursor = 0;
  for (const edit of edits) {
    result += text.slice(cursor, edit.at) + edit.term;
    cursor = edit.end;
    corrections.push({ heard: edit.heard, term: edit.term, kind: edit.kind });
  }
  result += text.slice(cursor);
  for (const phrase of techPhrases) {
    if (!distinctiveCasing(phrase.replace(/\s/g, ''))) continue;
    const pattern = new RegExp('(?<![\\p{L}\\p{N}])' + phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '(?![\\p{L}\\p{N}])', 'giu');
    result = result.replace(pattern, found => {
      if (found === phrase || found === fold(found)) return found;
      corrections.push({ heard: found, term: phrase, kind: 'casing' });
      return phrase;
    });
  }
  if (!casingOnly) result = joinSplitName(result, own, corrections);
  return { text: result, corrections };
}

// 4) "Harpreet Sandhu, Aishwarya, Venkatesh, and Rishabh Choudhary".
function joinSplitName(text, own, corrections) {
  const NAME = String.raw`\p{Lu}[\p{L}'’-]+`;
  const list = new RegExp(String.raw`(?<![\p{L}\p{N}])(` + NAME + '(?: ' + NAME + ')?(?:, ' + NAME + '(?: ' + NAME + ')?){2,},? and ' + NAME + '(?: ' + NAME + String.raw`)?)(?![\p{L}\p{N}])`, 'gu');
  return text.replace(list, whole => {
    const items = whole.split(/,? and |, /u);
    const single = items.map((item, index) => (item.includes(' ') ? -1 : index)).filter(index => index >= 0);
    if (items.length < 4 || single.length !== 2 || single[1] !== single[0] + 1 || items.length - 2 < 2) return whole;
    const [given, family] = [items[single[0]], items[single[1]]];
    if (!givenNames.has(fold(given)) || surnames.has(fold(given)) || !surnames.has(fold(family)) || own.has(fold(given)) || own.has(fold(family))) return whole;
    // Every other entry must look like a full name with a known part.
    if (!items.every((item, index) => single.includes(index) || item.split(' ').some(part => givenNames.has(fold(part)) || surnames.has(fold(part))))) return whole;
    corrections.push({ heard: given + ', ' + family, term: given + ' ' + family, kind: 'name' });
    return whole.replace(given + ', ' + family, given + ' ' + family);
  });
}

module.exports = { applyKnownTerms };
