// Auto-learn: after Syllorbit inserts text, the user often fixes a misheard
// name in place. Comparing what we inserted with what the field contains a few
// seconds later reveals those fixes ("Harvey onyx" -> "Harvionyx"). Only
// small, word-level substitutions that look like recognition errors are
// learned; rewrites, deletions and new sentences are ignored.

const TOKEN = /[\p{L}\p{N}][\p{L}\p{N}'’_.-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu;
const COMMON = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'to', 'of', 'in', 'on', 'at', 'for', 'is', 'it', 'this', 'that', 'i', 'you', 'we', 'they', 'he', 'she', 'be', 'was', 'are', 'with', 'as', 'not', 'no', 'yes', 'so', 'do', 'if']);

// "Ã©", "â€™" and the replacement character: UTF-8 read with the wrong code page.
const DAMAGED = /�|[ÂÃ](?![\p{L}])|[ÂÃâ][\u0080-¿€‚-›ŒœŠšŽžˆ˜™]/u;

function tokens(text) {
  return Array.from(String(text || '').matchAll(TOKEN), match => match[0]);
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_v, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const saved = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = saved;
    }
  }
  return row[b.length];
}

function similarity(a, b) {
  const x = a.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const y = b.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  if (!x || !y) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

// Locates the inserted text inside the field: exact match first, otherwise the
// window of tokens that shares its first and last tokens.
function locate(insertedTokens, fieldTokens) {
  const n = insertedTokens.length;
  const lower = list => list.map(item => item.toLocaleLowerCase());
  const ins = lower(insertedTokens);
  const field = lower(fieldTokens);
  let best = null;
  for (let start = 0; start < field.length; start += 1) {
    if (field[start] !== ins[0]) continue;
    for (let end = Math.min(field.length, start + n + 6); end >= start + Math.max(1, n - 6); end -= 1) {
      if (field[end - 1] === ins[n - 1]) {
        const span = end - start;
        if (!best || Math.abs(span - n) < Math.abs(best.end - best.start - n)) best = { start, end };
        break;
      }
    }
  }
  return best;
}

// Word-level diff (LCS) that returns replaced runs as { from, to } arrays.
function replacedRuns(a, b) {
  const lowerA = a.map(item => item.toLocaleLowerCase());
  const lowerB = b.map(item => item.toLocaleLowerCase());
  const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = lowerA[i] === lowerB[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const runs = [];
  let i = 0;
  let j = 0;
  let from = [];
  let to = [];
  const flush = () => { if (from.length || to.length) runs.push({ from, to }); from = []; to = []; };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && lowerA[i] === lowerB[j]) { flush(); i += 1; j += 1; }
    else if (j < b.length && (i >= a.length || table[i][j + 1] >= table[i + 1][j])) { to.push(b[j]); j += 1; }
    else { from.push(a[i]); i += 1; }
  }
  flush();
  return { runs, common: table[0][0] };
}

function looksLikeTerm(word) {
  return /^\p{Lu}/u.test(word) || /\p{N}/u.test(word) || /[a-z][A-Z]/.test(word) || /_/.test(word) || word.length >= 6;
}

// Returns learned corrections [{ from, to }] (at most 3).
function learnCorrections(insertedText, fieldText, vocabulary = []) {
  const inserted = tokens(insertedText);
  const field = tokens(fieldText);
  if (inserted.length < 1 || inserted.length > 400 || !field.length) return [];
  const span = locate(inserted, field) || (field.length <= inserted.length + 6 ? { start: 0, end: field.length } : null);
  if (!span) return [];
  const edited = field.slice(span.start, span.end);
  const { runs, common } = replacedRuns(inserted, edited);
  // A heavy rewrite is not a recognition fix.
  if (common < Math.max(1, Math.floor(inserted.length * 0.6))) return [];
  const known = new Set(vocabulary.map(item => String(item).toLocaleLowerCase()));
  const learned = [];
  for (const run of runs) {
    if (!run.from.length || !run.to.length || run.from.length > 3 || run.to.length > 3) continue;
    const from = run.from.join(' ');
    const to = run.to.join(' ');
    if (from.toLocaleLowerCase() === to.toLocaleLowerCase()) continue;
    // Text damaged by a wrong character encoding is never a spelling to learn.
    if (DAMAGED.test(from) || DAMAGED.test(to)) continue;
    if (run.to.every(word => COMMON.has(word.toLocaleLowerCase()))) continue;
    if (!run.to.some(looksLikeTerm)) continue;
    if (similarity(from, to) < 0.45) continue;
    // Multiple pronunciations of the same saved name can occur in one dictation.
    if (learned.some(item => item.from === from)) continue;
    if (known.has(from.toLocaleLowerCase()) && known.has(to.toLocaleLowerCase())) continue;
    learned.push({ from, to });
    if (learned.length >= 3) break;
  }
  return learned;
}

module.exports = { learnCorrections, similarity };
