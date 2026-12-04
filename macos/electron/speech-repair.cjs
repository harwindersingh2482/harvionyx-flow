// Conversational repair: resolves what a speaker meant when they restart,
// repeat or correct themselves, before any AI editing. It works on structure
// (which words are repeated, which slot of the sentence was said again) and
// not on particular sentences. Every rule needs evidence that the later words
// replace the earlier ones; without it the text is left for the next stage.
//
// It runs before backtrack.cjs, which keeps handling the short in-clause
// corrections it always did ("at 2, actually 3").

const STOP = new Set(('a an and are as at be but by can do for from had has have he her his i if in is it its me my no not of on or our she so that the their them then there they this to up us was we were what when which who will with you your yes ok okay hi hey am been being did does would should could may might must shall than too very just also all any some').split(' '));
const PREPOSITIONS = new Set(['to', 'for', 'on', 'at', 'in', 'with', 'by', 'from', 'before', 'after', 'until', 'till', 'into', 'through', 'via', 'about']);
const PRONOUNS = new Set(['it', 'that', 'this', 'them', 'those', 'these', 'him', 'her']);
const SUBJECTS = new Set(['i', 'we', 'you', 'they', 'he', 'she', 'it']);
const ADDITIVE = /(?<![\p{L}\p{N}])(?:also|too|as well|another|separate|separately|additionally|in addition|and then|plus|both|again)(?![\p{L}\p{N}])/iu;
const LEAD_IN = /^(?:(?:please|just|maybe|instead|rather|let['’]?s|let us|we should|we can|we could|you can|you should|can you|could you|kindly)\s+)+/i;
const MAKE_THAT = /^(?:make|change|move|shift|switch|set)\s+(?:that|it|this)\s+(?:(?:to|into|for)\s+)?/i;
const DAY = /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|tonight|yesterday|january|february|march|april|june|july|august|september|october|november|december|\d{1,2}(?:st|nd|rd|th))$/i;
const DAYPART = /^(?:morning|afternoon|evening|night|noon|midnight|eod|weekend)$/i;
const CLOCK = /^(?:\d{1,2}(?:[:.]\d{2})?(?:am|pm)?|am|pm|a\.m|p\.m|o['’]clock)$/i;
const SPAN = /^(?:week|month|year|quarter|days?|weeks?|months?|hours?|minutes?)$/i;
const NUMBER = /^(?:\d[\d:.,]*%?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|lakhs|crore|crores|million|billion|half|quarter)$/i;
// Words a sentence cannot sensibly stop on; a short opening that stops on one
// and is followed by a fresh start was abandoned.
const DANGLING = new Set(['to', 'the', 'a', 'an', 'of', 'for', 'with', 'that', 'and', 'but', 'my', 'our', 'your', 'their', 'is', 'are', 'was', 'were', 'be', 'will', 'would', 'should', 'can', 'could', 'if', 'because', 'so', 'about']);
// "I wanted to, I really did": the second clause answers the first.
const ELLIPSIS_REPLY = new Set(['just', 'really', 'do', 'did', 'can', "can't", 'can’t', 'cannot', "couldn't", 'couldn’t', 'will', "won't", 'won’t', 'promise', 'swear', 'tried', 'have', "haven't", 'haven’t', 'am', 'was', 'would', "wouldn't", 'wouldn’t']);
const DOUBLE_OK = new Set(['had', 'that', 'is', 'do', 'very', 'bye', 'no', 'yes', 'ha', 'so', 'really', 'many', 'far', 'more', 'and', 'or', 'by', 'to', 'on', 'in', 'again', 'never', 'much', 'long', 'now', 'well', 'big', 'wait', 'please', 'okay', 'ok', 'thank', 'thanks', 'you']);

const WORD = /[\p{L}\p{N}]+(?:['’.:,-][\p{L}\p{N}]+)*%?/gu;

function tokens(text, offset = 0) {
  const list = [];
  for (const match of text.matchAll(WORD)) list.push({ w: match[0], k: match[0].toLocaleLowerCase(), s: offset + match.index, e: offset + match.index + match[0].length });
  return list;
}

const isNumber = token => token.k.split('-').every(part => NUMBER.test(part));
const isName = token => /^\p{Lu}[\p{L}'’-]+$/u.test(token.w) && !STOP.has(token.k) && !DAY.test(token.k) && !isNumber(token) && !/^(?:sorry|actually|rather|correction|please|instead)$/.test(token.k);
const isTimeWord = token => DAY.test(token.k) || DAYPART.test(token.k) || CLOCK.test(token.k);

function timeKind(list) {
  if (list.some(token => DAY.test(token.k) || DAYPART.test(token.k))) return 'time:day';
  if (list.some(token => /^(?:am|pm|a\.m|p\.m|o['’]clock|noon|midnight)$/i.test(token.k) || /^\d{1,2}(?:[:.]\d{2})?(?:am|pm)$/i.test(token.k) || /^\d{1,2}:\d{2}$/.test(token.k))) return 'time:clock';
  if (list.some(token => SPAN.test(token.k)) && list.some(token => /^(?:next|this|last|coming|end)$/.test(token.k) || isNumber(token))) return 'time:span';
  return '';
}

// Splits a clause that starts with its verb into the head ("send the invoice")
// and the slots that follow ("to accounting", "tomorrow").
function parseClause(list) {
  const slots = [];
  let headEnd = list.length;
  let index = 1;
  const opensSlot = at => PREPOSITIONS.has(list[at].k) || isTimeWord(list[at]) || (/^(?:next|this|last|every)$/.test(list[at].k) && list[at + 1] && (SPAN.test(list[at + 1].k) || DAY.test(list[at + 1].k) || DAYPART.test(list[at + 1].k)));
  while (index < list.length) {
    if (!opensSlot(index)) { index += 1; continue; }
    if (headEnd === list.length) headEnd = index;
    let end = index + 1;
    while (end < list.length) {
      // A slot runs until the next preposition; a time word directly after a
      // time word ("Friday afternoon", "next week") stays in the same slot.
      if (PREPOSITIONS.has(list[end].k)) break;
      // "to the sales team | this evening": a time phrase after a finished place or person.
      if (/^(?:next|this|last|every)$/.test(list[end].k) && list[end + 1] && (isTimeWord(list[end + 1]) || SPAN.test(list[end + 1].k))
        && PREPOSITIONS.has(list[index].k) && end - index >= 2 && !/^(?:of|the|by|on|at|until|till|before|after|for|in)$/.test(list[end - 1].k) && !timeKind(list.slice(index, end))) break;
      if (isTimeWord(list[end]) && !isTimeWord(list[end - 1]) && !/^(?:next|this|last|by|on|at|the|of|every)$/.test(list[end - 1].k) && !isNumber(list[end - 1])) break;
      end += 1;
    }
    const part = list.slice(index, end);
    const preposition = PREPOSITIONS.has(part[0].k) ? part[0].k : '';
    const kind = timeKind(part);
    slots.push({ key: kind || preposition || 'time:day', preposition, from: index, to: end });
    index = end;
  }
  return { headEnd, slots };
}

const slice = (text, list, from, to) => (from < to ? text.slice(list[from].s, list[to - 1].e) : '');

// "send X to A by Wednesday" restated as "send it to B by Friday": the new
// slots replace the old ones of the same kind and everything else is kept.
function mergeRestatement(text, said, next, { allowObject }) {
  if (!next.length || next.length > 16) return null;
  const verb = next[0];
  if (verb.k.length < 3 || STOP.has(verb.k) || /['’]/.test(verb.k) || SUBJECTS.has(verb.k) || PREPOSITIONS.has(verb.k) || isNumber(verb) || isTimeWord(verb)) return null;
  let at = -1;
  for (let i = said.length - 2; i >= 0; i -= 1) if (said[i].k === verb.k) { at = i; break; }
  if (at < 0) return null;
  const old = said.slice(at);
  const a = parseClause(old);
  const b = parseClause(next);
  if (!b.slots.length) return null;
  const oldObject = old.slice(1, a.headEnd);
  const newObject = next.slice(1, b.headEnd);
  const sameObject = !newObject.length || newObject.every(token => PRONOUNS.has(token.k)) || newObject.map(token => token.k).join(' ') === oldObject.map(token => token.k).join(' ');
  if (!sameObject && (!allowObject || !oldObject.length || oldObject.every(token => PRONOUNS.has(token.k)))) return null;
  // A pronoun needs something to stand for.
  if (newObject.length && newObject.every(token => PRONOUNS.has(token.k)) && !oldObject.length) return null;
  const pieces = a.slots.map(slot => ({ key: slot.key, text: slice(text, old, slot.from, slot.to) }));
  let replaced = sameObject ? 0 : 1;
  for (const slot of b.slots) {
    const value = slice(text, next, slot.from, slot.to);
    const same = pieces.filter(piece => piece.key === slot.key && !piece.fresh);
    if (same.length) {
      same[0].text = value; same[0].fresh = true; replaced += 1;
      // "tomorrow at 5" restated as one time keeps a single time.
      for (const extra of same.slice(1)) extra.drop = true;
    } else pieces.push({ key: slot.key, text: value, fresh: true });
  }
  if (!replaced) return null;
  const head = sameObject ? slice(text, old, 0, a.headEnd) : text.slice(old[0].s, old[0].e) + ' ' + slice(text, next, 1, b.headEnd);
  return { start: old[0].s, text: [head, ...pieces.filter(piece => !piece.drop).map(piece => piece.text)].join(' ') };
}

// "on Tuesday at 10 am" corrected to "Thursday at 3.30 pm": a new time that
// names both a day and an hour replaces both, not only the first of them.
function replaceTimes(text, said, next) {
  const blank = { k: '', w: '', s: 0, e: 0 };
  const value = parseClause([blank, ...next]);
  if (value.headEnd !== 1 || !value.slots.length || value.slots.some(slot => !slot.key.startsWith('time:'))) return null;
  const parsed = parseClause([blank, ...said]);
  const hits = [];
  for (const slot of value.slots) {
    for (let i = parsed.slots.length - 1; i >= 0; i -= 1) if (parsed.slots[i].key === slot.key) { hits.push(i); break; }
  }
  if (!hits.length) return null;
  const lo = Math.min(...hits), hi = Math.max(...hits);
  if (hi === lo && value.slots.length === 1) return null; // the single-slot rule below handles it
  for (let i = lo; i <= hi; i += 1) if (!parsed.slots[i].key.startsWith('time:')) return null;
  // A day alone followed by an hour: the old hour goes with the old day.
  let last = hi;
  while (value.slots.length > 1 && last + 1 < parsed.slots.length && parsed.slots[last + 1].key.startsWith('time:')) last += 1;
  const first = parsed.slots[lo], end = parsed.slots[last];
  if (said.length - (end.to - 1) > 4) return null;
  const keepPreposition = !PREPOSITIONS.has(next[0].k) && first.preposition;
  return { start: keepPreposition ? said[first.from].s : said[first.from - 1].s, end: said[end.to - 2].e, text: text.slice(next[0].s, next[next.length - 1].e) };
}

// A short replacement of the same kind as the last thing said: a number for a
// number, a name for a name, a day for a day.
function replaceSameKind(text, said, next, { strong = false } = {}) {
  if (!next.length || next.length > 6 || !said.length) return null;
  const last = said.length - 1;
  let from = 0;
  const preposition = PREPOSITIONS.has(next[0].k) ? next[0] : null;
  if (preposition) from = 1;
  const body = next.slice(from);
  if (!body.length) return null;
  // Number phrase, optionally with the thing counted ("twenty five chairs").
  let count = 0;
  while (count < body.length && (isNumber(body[count]) || (count > 0 && body[count].k === 'and' && body[count + 1] && isNumber(body[count + 1])))) count += 1;
  if (count && !timeKind(body)) {
    const rest = body.slice(count);
    if (rest.length > 2 || rest.some(token => STOP.has(token.k))) return null;
    for (let end = last; end >= Math.max(0, last - 4); end -= 1) {
      if (!isNumber(said[end])) continue;
      let start = end;
      while (start > 0 && (isNumber(said[start - 1]) || (said[start - 1].k === 'and' && start > 1 && isNumber(said[start - 2])))) start -= 1;
      const tail = said.slice(end + 1);
      if (tail.length > 3) return null;
      const value = text.slice(body[0].s, body[count - 1].e);
      if (!rest.length) return { start: said[start].s, end: said[end].e, text: value };
      return { start: said[start].s, end: said[last].e, text: text.slice(body[0].s, body[body.length - 1].e) };
    }
    return null;
  }
  const kind = timeKind(body);
  if (kind) { const times = replaceTimes(text, said, next); if (times) return times; }
  if (kind && body.every(token => isTimeWord(token) || isNumber(token) || SPAN.test(token.k) || /^(?:next|this|last|the|end|of)$/.test(token.k))) {
    const parsed = parseClause([{ k: '', w: '', s: 0, e: 0 }, ...said]);
    for (let i = parsed.slots.length - 1; i >= 0; i -= 1) {
      const slot = parsed.slots[i];
      if (slot.key !== kind) continue;
      if (said.length - (slot.to - 1) > 4) return null;
      const first = said[slot.from - 1];
      const keepPreposition = !preposition && slot.preposition;
      return { start: keepPreposition ? said[slot.from].s : first.s, end: said[slot.to - 2].e, text: text.slice(next[0].s, next[next.length - 1].e) };
    }
    return null;
  }
  if (body.length <= 3 && body.every(isName)) {
    if (last < 1) return null;
    if (!isName(said[last])) {
      // "Ask Karthik to review it, I mean Deepak": after a clear cue, the one
      // name in the sentence is the one being corrected.
      if (!strong) return null;
      const runs = [];
      for (let i = 1; i <= last; i += 1) if (isName(said[i])) { if (runs.length && runs[runs.length - 1].to === i - 1) runs[runs.length - 1].to = i; else runs.push({ from: i, to: i }); }
      if (runs.length !== 1 || runs[0].to - runs[0].from + 1 > body.length + 1 || last - runs[0].to > 5) return null;
      return { start: said[runs[0].from].s, end: said[runs[0].to].e, text: text.slice(body[0].s, body[body.length - 1].e), keepRest: true };
    }
    let start = last;
    while (start > 1 && isName(said[start - 1]) && last - start + 1 < body.length) start -= 1;
    return { start: said[start].s, end: said[last].e, text: text.slice(body[0].s, body[body.length - 1].e) };
  }
  if (preposition && body.length <= 4) {
    for (let i = last - 1; i >= Math.max(0, last - 5); i -= 1) {
      if (said[i].k === preposition.k) return { start: said[i].s, end: said[last].e, text: text.slice(next[0].s, next[next.length - 1].e) };
    }
  }
  return null;
}

// The repair starts again with words that were just said.
function alignRestart(said, next, { lenient }) {
  if (next.length < 3 || said.length < 2) return null;
  for (let i = said.length - 2; i >= 0; i -= 1) {
    if (said[i].k !== next[0].k || said[i + 1].k !== next[1].k) continue;
    const oldRest = said.slice(i + 2);
    const newRest = next.slice(2);
    if (oldRest.length > 9) return null;
    if (lenient) return said[i];
    const fresh = new Set(newRest.map(token => token.k));
    const content = oldRest.filter(token => !STOP.has(token.k));
    const covered = content.every(token => fresh.has(token.k));
    const lastOld = oldRest[oldRest.length - 1];
    const sameKind = lastOld && newRest.length <= oldRest.length + 2 && (
      (isNumber(lastOld) && newRest.some(isNumber))
      || (isName(lastOld) && newRest.length && isName(newRest[newRest.length - 1]))
      || (timeKind(oldRest) && timeKind(oldRest) === timeKind(newRest)));
    return covered || sameKind ? said[i] : null;
  }
  return null;
}

// --- Cue detection ---------------------------------------------------------

const DROP_CUE = String.raw`no[,\s]+that(?:['’]s|\s+is)\s+not\s+(?:right|correct|what\s+i\s+meant)|let\s+me\s+(?:rephrase|restate|reword|correct)(?:\s+that)?|let\s+me\s+(?:start|say\s+that|try\s+that)\s+(?:again|over)|what\s+i\s+(?:meant|mean)\s+(?:was|is|to\s+say\s+(?:was|is))|i\s+meant\s+to\s+say`;
const CORE_CUE = String.raw`no[,\s]+wait|wait[,\s]+no|i\s+mean[t]?|or\s+rather|rather|correction|sorry|actually|no`;
const CUE_AT = new RegExp(String.raw`(^|\n|[,;—–]|\s-{1,2}(?=\s)|\.\.\.|…|[.!](?=\s)|\?(?=\s+(?:(?:oh|actually|sorry|no)[,\s]+)*i\s+mean))(\s*)((?:(?:oh|actually|sorry|no|wait)[,\s]+)*(?:${DROP_CUE}|${CORE_CUE}))(?![\p{L}\p{N}'’])\s*[,.:!]?\s+`, 'giu');
const NESTED_CUE = new RegExp(String.raw`,\s*(?:(?:oh|actually|sorry|no)[,\s]+)*(?:${CORE_CUE})(?![\p{L}\p{N}'’])`, 'iu');
const SENTENCE_END = /(?<![\s.]\p{L})[.!?](?=\s|$)|\n/u;

function sentenceStart(before) {
  let at = 0;
  const pattern = /(?<![\s.]\p{L})[.!?]\s+|\n+/gu;
  let match;
  while ((match = pattern.exec(before))) at = match.index + match[0].length;
  return at;
}

function splitRepair(after) {
  const end = after.search(SENTENCE_END);
  let stop = end < 0 ? after.length : end;
  const nested = NESTED_CUE.exec(after.slice(0, stop));
  if (nested) stop = nested.index;
  // "…I mean Arjun, and make that tomorrow evening": a second change follows.
  // The comma is often missing: "I mean Rohit and actually let's make it Thursday".
  const follow = /(?:,\s*|\s+)(?:and|but)\s+(?:(?:actually|please|just|let['’]?s)\s+)*(?:make|change|move|shift|switch|set)\s+(?:that|it|this)(?![\p{L}\p{N}])/iu.exec(after.slice(0, stop));
  if (follow) stop = follow.index;
  const tail = after.slice(stop);
  return { repair: after.slice(0, stop), tail: follow && !tail.startsWith(',') ? ',' + tail : tail };
}

function matchCase(word, like) {
  if (!word) return word;
  if (/^\p{Lu}/u.test(like) && !/^\p{Lu}/u.test(word)) return word[0].toLocaleUpperCase() + word.slice(1);
  if (/^\p{Ll}/u.test(like) && /^\p{Lu}\p{Ll}/u.test(word) && word !== 'I' && !/^I['’]/.test(word)) return word[0].toLocaleLowerCase() + word.slice(1);
  return word;
}

function resolveCue(text, match) {
  const boundary = match[1];
  const cue = match[3].toLocaleLowerCase().replace(/[,\s]+/g, ' ').trim();
  const cueEnd = match.index + match[0].length;
  const before = text.slice(0, match.index);
  const opensSentence = boundary === '' || boundary === '\n' || /^[.!?]$/.test(boundary);
  // The sentence being corrected: the one in progress, or the one just ended.
  const start = sentenceStart(before);
  const reparandum = before.slice(start);
  if (!reparandum.trim() || /\?\s*$/.test(reparandum)) return null;
  const { repair: rawRepair, tail } = splitRepair(text.slice(cueEnd));
  const drop = new RegExp('(?:' + DROP_CUE + ')$', 'iu').test(cue);
  const strong = drop || /wait|i mean|or rather|correction/.test(cue);
  const said = tokens(reparandum, start);
  if (drop) {
    if (tokens(rawRepair).length < 3) return null;
    const fresh = rawRepair.replace(/^\s+/, '').replace(/^that\s+(?=(?:i|we|you|they|he|she|it|the|this|our|my|there)\b)/i, '');
    const opener = (fresh.match(/^[\p{L}'’]+/u) || [''])[0];
    return { kind: 'rephrase', text: before.slice(0, start) + matchCase(opener, reparandum.trim()) + fresh.slice(opener.length) + tail, from: reparandum.trim(), to: rawRepair.trim() };
  }
  // Leading "please", "let's" and a trailing "instead" are not part of what replaces.
  let repairStart = cueEnd;
  let repair = rawRepair;
  const lead = LEAD_IN.exec(repair);
  if (lead) { repair = repair.slice(lead[0].length); repairStart += lead[0].length; }
  const trimmed = repair.replace(/[\s,]+(?:instead|rather)\s*$/i, '');
  const hadInstead = trimmed.length !== repair.length;
  repair = trimmed.replace(/[\s,]+$/, '');
  if (!repair.trim() || ADDITIVE.test(repair)) return null;
  const done = (kind, result) => ({ kind, text: result, from: reparandum.trim(), to: repair.trim() });
  const makeThat = MAKE_THAT.exec(repair);
  if (makeThat) {
    const value = tokens(repair.slice(makeThat[0].length), repairStart + makeThat[0].length);
    const swap = replaceSameKind(text, said, value);
    if (swap) return done('replace', text.slice(0, swap.start) + swap.text + text.slice(swap.end, match.index) + tail);
  }
  const next = tokens(repair, repairStart);
  if (!next.length) return null;
  const merged = mergeRestatement(text, said, next, { allowObject: !opensSentence || strong });
  if (merged) return done('merge', text.slice(0, merged.start) + merged.text + tail);
  if (!opensSentence || strong || hadInstead) {
    const swap = replaceSameKind(text, said, next, { strong: strong || /sorry/.test(cue) });
    if (swap) return done('replace', text.slice(0, swap.start) + swap.text + text.slice(swap.end, match.index) + tail);
  }
  const lenient = !opensSentence && (strong || /sorry|^no$|rather/.test(cue));
  const anchor = alignRestart(said, next, { lenient });
  if (anchor) {
    const first = matchCase(next[0].w, anchor.w);
    return done('restart', text.slice(0, anchor.s) + first + text.slice(next[0].e, repairStart + repair.length) + tail);
  }
  return null;
}

// "Send it Monday. Send it Tuesday instead.": the closing "instead" marks the
// second sentence as a replacement for the first.
function resolveInstead(text) {
  const pattern = /([^.!?\n]+)[.!]\s+([^.!?\n]+?)[\s,]+instead(?=[.!]|\s*$)/giu;
  let match;
  while ((match = pattern.exec(text))) {
    const first = match[1];
    const firstStart = match.index + (first.length - first.trimStart().length);
    const secondStart = match.index + match[0].indexOf(match[2], match[1].length);
    if (ADDITIVE.test(match[2])) continue;
    let repair = match[2];
    let offset = secondStart;
    const lead = LEAD_IN.exec(repair);
    if (lead) { repair = repair.slice(lead[0].length); offset += lead[0].length; }
    const merged = mergeRestatement(text, tokens(first.trimStart(), firstStart), tokens(repair, offset), { allowObject: true });
    if (merged) return { kind: 'merge', text: text.slice(0, merged.start) + merged.text + text.slice(match.index + match[0].length), from: first.trim(), to: match[2].trim() };
    pattern.lastIndex = match.index + match[1].length + 1;
  }
  return null;
}

// "…on Tuesday at 10 am. And actually, let's make it Thursday at 3.30 pm
// instead.": a follow-up that only changes one detail of the sentence before
// it. The detail is replaced there and the follow-up goes.
const MAKE_FOLLOW = /([^.!?\n]+)([.!?,])(\s+)((?:and[,\s]+|but[,\s]+|oh[,\s]+)?(?:(?:actually|sorry|no|wait)[,\s]+)*)((?:(?:please|just|let['’]?s|let us|can you|could you)\s+)*)(make|change|move|shift|switch|set)\s+(that|it|this)\s+(?:(?:to|into|for)\s+)?([^.!?\n]*?(?:\.\d[^.!?\n]*?)*)([\s,]+instead)?(?=[.!?](?:\s|$)|\s*$)[.!?]?/giu;
function resolveMakeThat(text) {
  MAKE_FOLLOW.lastIndex = 0;
  let match;
  while ((match = MAKE_FOLLOW.exec(text))) {
    const [whole, first, mark, , cue, , verb, pronoun, rawValue, instead] = match;
    MAKE_FOLLOW.lastIndex = match.index + first.length + 1;
    const cued = /actually|sorry|no|wait/i.test(cue) || Boolean(instead) || (/^make$/i.test(verb) && /^that$/i.test(pronoun));
    if (!cued || !rawValue.trim() || ADDITIVE.test(rawValue)) continue;
    const firstStart = match.index + (first.length - first.trimStart().length);
    const valueStart = match.index + whole.indexOf(rawValue, first.length + 1 + cue.length);
    const said = tokens(first.trimStart(), firstStart);
    const value = tokens(rawValue, valueStart);
    if (said.length < 3 || !value.length) continue;
    const swap = replaceSameKind(text, said, value, { strong: true });
    if (!swap) continue;
    const firstEnd = match.index + first.length;
    const close = mark === ',' ? (text[match.index + whole.length - 1] || '.') : mark;
    return { kind: 'replace', text: text.slice(0, swap.start) + swap.text + text.slice(swap.end, firstEnd).replace(/\s+$/, '') + (/[.!?]/.test(close) ? close : '.') + text.slice(match.index + whole.length), from: first.trim(), to: rawValue.trim() };
  }
  return null;
}

// "Send the invoice to accounts. Actually, don't send it yet. Wait until I
// confirm.": the instruction was withdrawn, so it must not survive as an
// instruction. What remains is the hold, with the reason kept beside it.
const WITHDRAW = /(^|[.!?]\s+|\n+)((?:please\s+|kindly\s+)?)([\p{L}]+)(\s+[^.!?\n]+?)[.!](\s+)(?:(?:actually|sorry|no|wait|oh|hold on|on second thought)[,.\s]+)+(?:please\s+)?(?:don['’]?t|do\s+not)\s+([\p{L}]+)(?:\s+(?:it|that|this|them|those|these))?((?:\s+(?:just\s+yet|yet|right\s+now|for\s+now|now|today|at\s+all|until[^.!?\n]+|till[^.!?\n]+|before[^.!?\n]+))?)\s*[.!](\s*)/giu;
function resolveWithdrawn(text) {
  WITHDRAW.lastIndex = 0;
  let match;
  while ((match = WITHDRAW.exec(text))) {
    const [whole, lead, polite, verb, rest, , again, when, gap] = match;
    if (verb.toLocaleLowerCase() !== again.toLocaleLowerCase() || STOP.has(verb.toLocaleLowerCase()) || SUBJECTS.has(verb.toLocaleLowerCase())) { WITHDRAW.lastIndex = match.index + lead.length + 1; continue; }
    const opener = polite ? polite.trim() + " don't " : "Don't ";
    const held = opener + verb.toLocaleLowerCase() + rest.replace(/\s+$/, '') + when.replace(/\s+/g, ' ').replace(/^ ?/, ' ').replace(/^ $/, '') + '.';
    const after = text.slice(match.index + whole.length);
    // The condition for sending it later belongs to the same thought.
    const joins = /^(?:wait|hold|not\s+until|only\s+after|i['’]ll|i\s+will|let\s+me)\b/i.test(after);
    const spacer = !after ? '' : (joins ? ' ' : (gap || ' '));
    return { kind: 'withdrawn', text: text.slice(0, match.index) + lead + held + spacer + after, from: whole.trim(), to: held };
  }
  return null;
}

// "I was planning to, I think we should postpone": a short opening that stops
// on a word no sentence ends with, followed by a fresh start.
function resolveAbandoned(text) {
  const pattern = /(^|[.!?]\s+|\n+)([^,.!?\n]{2,48}),\s+(?=\S)/gu;
  let match;
  while ((match = pattern.exec(text))) {
    const start = match.index + match[1].length;
    const fragment = tokens(match[2], start);
    const restAt = match.index + match[0].length;
    const sentence = text.slice(restAt).match(/^[^.!?\n]*/)[0];
    const rest = tokens(sentence, restAt);
    pattern.lastIndex = start + 1;
    if (fragment.length < 2 || fragment.length > 6 || rest.length < 4) continue;
    const modal = /^(?:can|could|would|will)$/;
    const repeatedRequest = fragment.length === 2 && modal.test(fragment[0].k) &&
      modal.test(rest[0].k) && fragment[1].k === 'you' && rest[1].k === 'you';
    const unfinishedPlan = /^(?:i was|we were) (?:going|planning|hoping|intending) to$/i.test(match[2].trim()) &&
      /^(?:i|we|you)$/.test(rest[0].k) && /^(?:should|must|need|plan|intend)$/.test(rest[1].k);
    if (repeatedRequest || unfinishedPlan) {
      return {kind:'abandoned',text:text.slice(0,start)+matchCase(rest[0].w,fragment[0].w)+text.slice(rest[0].e),from:match[2].trim(),to:sentence.trim()};
    }
    const lastWord = fragment[fragment.length - 1].k;
    if (!DANGLING.has(lastWord)) continue;
    const base = word => word.replace(/['’].*$/, '');
    const a = base(fragment[0].k), b = base(rest[0].k);
    if (!(a === b && (SUBJECTS.has(a) || a.length >= 4))) continue;
    if (ELLIPSIS_REPLY.has(rest[1].k) || ELLIPSIS_REPLY.has(rest[0].k.replace(/^[^'’]*/, '').replace(/^['’]/, ''))) continue;
    // "If we want to, we can": a condition, not an abandoned start.
    if (/^(?:if|when|while|since|because|although|though|unless|once|as|before|after)$/.test(fragment[0].k)) continue;
    return { kind: 'abandoned', text: text.slice(0, start) + matchCase(rest[0].w, fragment[0].w) + text.slice(rest[0].e), from: match[2].trim(), to: sentence.trim() };
  }
  return null;
}

// --- Duplicates ------------------------------------------------------------

// A word the recogniser wrote twice across a sentence end it invented:
// "the finance department. Department by Friday". The second sentence must be
// a fragment that continues the first (it carries on with a preposition or
// conjunction), or the word times must show the two words are one.
const CONTINUES = new Set(['by', 'to', 'for', 'at', 'on', 'in', 'with', 'from', 'of', 'and', 'or', 'before', 'after', 'until', 'into', 'as', 'than', 'which', 'that', 'who', 'because', 'so', 'but', 'instead', 'tomorrow', 'today', 'tonight', 'next']);

function removeSeamDuplicates(text, suspects, repairs) {
  return text.replace(/(?<![\p{L}\p{N}'’])([\p{L}][\p{L}'’-]{2,})([.!?,;])(\s+)\1(?![\p{L}\p{N}'’])(\s+)([\p{L}\p{N}'’-]+)?/giu, (whole, word, mark, gap, _space, following, offset, all) => {
    const key = word.toLocaleLowerCase();
    if (DOUBLE_OK.has(key) || STOP.has(key) || /\n/.test(gap)) return whole;
    const second = whole.slice(word.length + mark.length + gap.length, word.length + mark.length + gap.length + word.length);
    const timed = suspects && suspects.has(key);
    if (mark === ',' || mark === ';') {
      // "the plan, plan B" is rare; a comma between the same word is a stutter
      // unless the second one is written as a name.
      if (!timed && /^\p{Lu}/u.test(second) && !/^\p{Lu}/u.test(word)) return whole;
    } else {
      const next = (following || '').toLocaleLowerCase();
      const fragment = CONTINUES.has(next) && !/^\p{Lu}/u.test(following || '');
      if (!timed && !fragment) return whole;
      // "…more time. Time is short" — a real sentence has a verb close by.
      if (!timed && /^(?:is|are|was|were|has|have|will|can|should)$/i.test(next)) return whole;
    }
    repairs.push({ kind: 'duplicate', from: word + mark + ' ' + second, to: word });
    return word + whole.slice(word.length + mark.length + gap.length + word.length);
  });
}

// "we need to we need to finish", "I think, I think we should".
function removeRepeatedPhrases(text, repairs) {
  let result = text;
  for (let size = 5; size >= 2; size -= 1) {
    const unit = String.raw`[\p{L}\p{N}'’-]+`;
    const phrase = Array.from({ length: size }, () => unit).join(String.raw`[ \t]+`);
    const pattern = new RegExp(String.raw`(?<![\p{L}\p{N}'’])(${phrase})([ \t]*[,—–-]?[ \t]+)\1(?![\p{L}\p{N}'’])`, 'giu');
    result = result.replace(pattern, (whole, first, _gap, offset) => {
      const words = first.toLocaleLowerCase().split(/\s+/);
      // "again and again", "more and more", "step by step by step".
      if (words.some(word => /^(?:and|or|by|after|upon)$/.test(word)) && size <= 2) return whole;
      if (words.every(word => DOUBLE_OK.has(word))) return whole;
      if (words.every(word => NUMBER.test(word))) return whole;
      repairs.push({ kind: 'duplicate', from: whole, to: first });
      return first;
    });
  }
  return result;
}

// Words the recogniser timed as (nearly) the same instant: the same word twice
// in a row where one copy lasts almost no time.
function seamSuspects(words) {
  const suspects = new Set();
  if (!Array.isArray(words)) return suspects;
  const key = item => String(item.word ?? item.text ?? '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  for (let i = 0; i + 1 < words.length; i += 1) {
    const a = words[i], b = words[i + 1];
    if (!a || !b || !Number.isFinite(a.start) || !Number.isFinite(a.end) || !Number.isFinite(b.start) || !Number.isFinite(b.end)) continue;
    const word = key(a);
    if (word.length < 3 || word !== key(b)) continue;
    if (a.end - a.start <= 0.08 || b.end - b.start <= 0.08) suspects.add(word);
  }
  return suspects;
}

function repairSpeech(text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) return { text: typeof text === 'string' ? text : '', repairs: [] };
  const repairs = [];
  let result = removeSeamDuplicates(text, seamSuspects(options.words), repairs);
  result = removeRepeatedPhrases(result, repairs);
  if (options.corrections === false) return { text: result, repairs };
  // "Actually, I meet Arjun, and make that…": "I mean" misheard before a name.
  result = result.replace(/(?<=(?:^|[.!?,]\s+)(?:actually|sorry|no)[,\s]+)I meet(?=\s+\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?\s*(?:,\s+and\s+(?:make|change|move)\s+(?:that|it)\b|[.!]?\s*$))/giu, 'I mean');
  result = result.replace(/(?<=[\p{L}\p{N}])(\s+)(?=(?:sorry|oh\s+sorry|no)[,\s]+(?:i\s+mean[t]?|wait)(?![\p{L}\p{N}'’]))/giu, ',$1');
  for (let guard = 0; guard < 12; guard += 1) {
    let outcome = null;
    CUE_AT.lastIndex = 0;
    let match;
    while (!outcome && (match = CUE_AT.exec(result))) {
      outcome = resolveCue(result, match);
      if (!outcome) CUE_AT.lastIndex = match.index + match[1].length + match[2].length + 1;
    }
    if (!outcome) outcome = resolveMakeThat(result);
    if (!outcome) outcome = resolveWithdrawn(result);
    if (!outcome) outcome = resolveInstead(result);
    if (!outcome) outcome = resolveAbandoned(result);
    if (!outcome) break;
    repairs.push({ kind: outcome.kind, from: outcome.from.slice(0, 200), to: outcome.to.slice(0, 200) });
    result = outcome.text;
  }
  return { text: result, repairs };
}

module.exports = { repairSpeech, seamSuspects };
