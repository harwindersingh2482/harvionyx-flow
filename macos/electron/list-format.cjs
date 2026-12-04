// Automatic lists. A sentence that announces a list ("we should prioritise
// three things") followed by its items is written as a lead-in line and one
// item per line; "First… Second… Third…" becomes a numbered list. Short word
// lists ("red, green and blue") and ordinary sentences stay as prose: a list is
// only made when the speaker announced one or numbered the items aloud.

const COUNTS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COUNT = String.raw`(?:two|three|four|five|six|seven|eight|nine|ten|[2-9]|10|a\s+few|several|multiple|a\s+couple\s+of|the\s+following|following|these|some\s+key|the\s+main|key|main)`;
const NOUN = String.raw`(?:things|points|items|steps|areas|priorities|goals|reasons|options|tasks|topics|questions|issues|changes|objectives|requirements|features|ways|factors|parts|phases|stages|risks|benefits|problems|challenges|ideas|updates|deliverables|actions|action\s+items|takeaways|concerns|improvements|milestones|criteria|categories|components|activities|initiatives|decisions|suggestions|recommendations|rules|principles|pillars|aspects|elements|agenda\s+items|to-?dos)`;
// The announcement ends the clause: "...three things", "...three key areas are".
const INTRO_END = new RegExp(String.raw`(?<![\p{L}\p{N}])(${COUNT})\s+(?:[\p{L}-]+\s+){0,2}?${NOUN}(?:\s+(?:are|is|were|namely|which\s+are|as\s+follows|below|here|today|this\s+(?:week|month|quarter|year)))?$`, 'iu');
const FOLLOWS = /(?:^|[\s,])(?:as\s+follows|the\s+following)$/i;
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ORDINAL = new RegExp(String.raw`^(?:and\s+)?(?:(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?:ly)?(?:\s+of\s+all)?|(?:number|point|step|item)\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})|(finally|lastly|last(?:\s+of\s+all)?|and\s+finally))(?:\s+is(?:\s+to)?|\s+we\s+(?:need|have)\s+to(?=\s))?\s*[,:.-]?\s+`, 'i');

function sentences(paragraph) {
  // Splitting only at terminal punctuation keeps decimal amounts and dotted names intact.
  const parts = paragraph.split(/(?<=[.!?])(?=\s)/u);
  const merged = [];
  for (const part of parts) {
    // "5 p.m. tomorrow", "Dr. Rao", "e.g. this" do not end a sentence.
    if (merged.length && /(?:\b\p{L}\.\p{L}?\.?|\b(?:dr|mr|mrs|ms|prof|sr|jr|vs|etc|no|inc|ltd|st)\.)\s*$/iu.test(merged[merged.length - 1])) merged[merged.length - 1] += part;
    else merged.push(part);
  }
  return merged.map(part => part.trim()).filter(Boolean);
}

const words = text => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’%.,:-]*/gu) || []).length;
const stripEnd = text => text.replace(/[\s,;:.]+$/, '');

function tidyItem(text) {
  let item = stripEnd(text.trim().replace(/^(?:and|or|then|plus)\s+/i, ''));
  if (!item) return '';
  // Sentence case for common business nouns. Preserve unfamiliar names,
  // acronyms and mixed-case product spellings.
  item = item.replace(/\b(?:Employee|Productivity|Financial|Management|Technical|Infrastructure|Customer|Acquisition|Retention|Operational|Efficiency|Relationships|Expenses|Planning|Development|Support|Experience|Improvement|Training|Costs|Quality)\b/g, word => word.toLowerCase());
  item = item[0].toLocaleUpperCase() + item.slice(1);
  return /[!?]$/.test(item) ? item : item + '.';
}

// "a, b, and c" / "a, b and c" -> items. Returns null when it is not a list.
function splitItems(text) {
  const body = stripEnd(text.trim());
  if (!body || /[.!?]\s/.test(body)) return null;
  let parts = body.split(/\s*(?:;|,(?!\d))\s*/).filter(Boolean);
  if (parts.length < 2) {
    const pair = body.split(/\s+(?:and|or)\s+/i);
    return pair.length === 2 ? pair : null;
  }
  const last = parts[parts.length - 1];
  if (!/^(?:and|or)\s+/i.test(last)) {
    const at = Math.max(last.toLowerCase().lastIndexOf(' and '), last.toLowerCase().lastIndexOf(' or '));
    if (at > 0) parts = [...parts.slice(0, -1), last.slice(0, at), last.slice(at + 1)];
  }
  return parts;
}

function announced(sentence) {
  const clause = stripEnd(sentence).replace(/\s+(?:(?:that|which)\s+)?(?:we|you|they|i)\s+(?:(?:need|want|have|plan|intend)\s+to|should|must|can|will|could)\s+(?:improve|change|review|discuss|fix|address|consider|cover|complete|prioriti[sz]e|focus on|work on|do|resolve|implement)$/i,'');
  const match = INTRO_END.exec(clause);
  if (match) {
    const word = match[1].toLowerCase();
    return { count: COUNTS[word] || (/^\d+$/.test(word) ? Number(word) : 0) };
  }
  return FOLLOWS.test(clause) ? { count: 0 } : null;
}

// Items must be worth a line each: not single words, not whole paragraphs.
function acceptable(items, count) {
  if (!items || items.length < 2 || items.length > 10) return false;
  if (count ? items.length !== count : items.length < 3) return false;
  const sizes = items.map(words);
  if (sizes.some(size => size < 1 || size > 18)) return false;
  return sizes.reduce((sum, size) => sum + size, 0) >= items.length * 2 && sizes.filter(size => size >= 2).length >= items.length - 1;
}

// The items of an announced list, spoken with pauses, arrive as several
// fragments: "Product development, customer acquisition, employee training."
// then "Financial planning and operational efficiency." Fragments are joined
// only until they make exactly the number of items that was announced.
const NOT_ITEM = /^(?:i|we|you|they|he|she|it|this|that|these|those|there|here|could|can|would|will|should|please|let['’]?s|however|but|so|because|although|if|when|what|why|how|who|where|is|are|do|does|did|actually|sorry)\b/i;
function gatherItems(pieces, count) {
  if (!count || pieces.length < 2) return null;
  let joined = '';
  for (let taken = 1; taken <= Math.min(pieces.length, 4); taken += 1) {
    const piece = stripEnd(pieces[taken - 1]);
    if (!piece || words(piece) > 14 || NOT_ITEM.test(piece) || /[?!]$/.test(pieces[taken - 1].trim()) || announced(pieces[taken - 1])) return null;
    joined = joined ? joined + ', ' + piece : piece;
    if (taken < 2) continue;
    const items = splitItems(joined);
    if (items && items.length > count) return null;
    if (acceptable(items, count)) return { items, taken };
  }
  return null;
}

function ordinalRank(sentence, expected) {
  const match = ORDINAL.exec(sentence);
  if (!match) return null;
  let rank = 0;
  if (match[1]) rank = ORDINALS.indexOf(match[1].toLowerCase()) + 1;
  else if (match[2]) rank = /^\d+$/.test(match[2]) ? Number(match[2]) : NUMBER_WORDS.indexOf(match[2].toLowerCase()) + 1;
  else rank = expected >= 3 ? expected : 0; // "finally" closes a list that has two items already
  if (rank !== expected) return null;
  const rest = sentence.slice(match[0].length);
  return words(rest) >= 2 ? rest : null;
}

// Consecutive "First…, Second…, Third…" sentences starting at `from`.
function ordinalRun(list, from) {
  const items = [];
  for (let i = from; i < list.length; i += 1) {
    const rest = ordinalRank(list[i], items.length + 1);
    if (rest === null) break;
    items.push(rest);
  }
  return items;
}

function render(intro, items, numbered) {
  const lines = items.map(tidyItem).filter(Boolean).map((item, index) => (numbered ? `${index + 1}. ` : '- ') + item);
  return (intro ? stripEnd(intro) + ':\n' : '') + lines.join('\n');
}

function formatParagraph(paragraph, following, found) {
  if (/^\s*(?:[-*•]|\d+[.)])\s/m.test(paragraph)) return { blocks: [paragraph], used: 0 };
  const list = sentences(paragraph);
  for (let i = 0; i < list.length; i += 1) {
    const sentence = list[i];
    const before = list.slice(0, i).join(' ');
    const out = (block, after, used = 0) => ({ blocks: [before, block, after].filter(part => part && part.trim()), used });
    // 1) Announcement and items in one sentence: "…three things, a, b and c."
    const marks = [...sentence.matchAll(/\s*[:,—–]\s*|\s+-\s+/g)];
    // A recognizer may omit the colon after "things we need to improve".
    // Try that boundary only when the announced count matches the items.
    for (const verb of sentence.matchAll(/\b(?:improve|review|discuss|address|consider|prioritize|prioritise|focus on|work on|implement)(\s+)/gi)) {
      const index=verb.index+verb[0].length-verb[1].length;
      if (announced(sentence.slice(0,index))?.count) marks.push({index,0:verb[1]});
    }
    for (const mark of marks) {
      const intro = sentence.slice(0, mark.index);
      const info = announced(intro);
      if (!info) continue;
      const items = splitItems(sentence.slice(mark.index + mark[0].length));
      if (!acceptable(items, info.count)) continue;
      found.push({ kind: 'bullets', items: items.length });
      return out(render(intro, items, false), list.slice(i + 1).join(' '));
    }
    const info = announced(sentence);
    if (info) {
      const rest = list.slice(i + 1);
      // 2) Announcement, then numbered sentences.
      const run = ordinalRun(rest, 0);
      if (run.length >= 2 && (!info.count || run.length === info.count)) {
        found.push({ kind: 'numbered', items: run.length });
        return out(render(sentence, run, true), rest.slice(run.length).join(' '));
      }
      // 3) Announcement, then the items in the next sentence.
      if (rest.length) {
        const items = splitItems(rest[0]);
        if (acceptable(items, info.count) && items.length >= 3) {
          found.push({ kind: 'bullets', items: items.length });
          return out(render(sentence, items, false), rest.slice(1).join(' '));
        }
      }
      // 3b) …or spread over the next few fragments.
      if (rest.length >= 2) {
        const gathered = gatherItems(rest, info.count);
        if (gathered) {
          found.push({ kind: 'bullets', items: gathered.items.length });
          return out(render(sentence, gathered.items, false), rest.slice(gathered.taken).join(' '));
        }
      }
      // 4) Announcement with a count, then exactly that many short sentences.
      if (info.count && rest.length === info.count && rest.every(item => words(item) <= 12 && words(item) >= 2)) {
        found.push({ kind: 'bullets', items: rest.length });
        return out(render(sentence, rest, false), '');
      }
      // A pause after the introduction can put the entire enumeration in
      // the next paragraph. Consume only its first sentence, keeping any
      // follow-up as prose. Require the announced count and a list conjunction.
      if (info.count && !rest.length && following.length && !/\n|^\s*(?:[-*•]|\d+[.)])\s/.test(following[0])) {
        const [body, ...tail] = sentences(following[0]);
        const items = body && splitItems(body);
        if (acceptable(items, info.count) && /\b(?:and|or)\s+/i.test(body) &&
            !/\bor\s+/i.test(body) && (items.length >= 3 || /[,;]/.test(body))) {
          found.push({ kind: 'bullets', items: items.length });
          return out(render(sentence, items, false), tail.join(' '), 1);
        }
      }
      // The enumeration can also be spread over the next paragraphs, one
      // fragment each, when the speaker paused inside it.
      if (info.count && !rest.length && following.length >= 2) {
        const flat = [];
        for (let p = 0; p < Math.min(following.length, 4) && !/\n|^\s*(?:[-*•]|\d+[.)])\s/.test(following[p]); p += 1) for (const piece of sentences(following[p])) flat.push({ piece, p });
        const gathered = gatherItems(flat.map(item => item.piece), info.count);
        if (gathered) {
          const lastPara = flat[gathered.taken - 1].p;
          const tail = flat.slice(gathered.taken).filter(item => item.p === lastPara).map(item => item.piece).join(' ');
          found.push({ kind: 'bullets', items: gathered.items.length });
          return out(render(sentence, gathered.items, false), tail, lastPara + 1);
        }
      }
      // 5) Announcement ends the paragraph and each item was spoken as its own point.
      if (info.count && !rest.length && following.length >= info.count) {
        const next = following.slice(0, info.count);
        const ranked = next.map((item, index) => ordinalRank(item, index + 1));
        const single = next.every(item => sentences(item).length === 1 && words(item) <= 16 && !announced(item));
        if (single) {
          const numbered = ranked.every(item => item !== null);
          found.push({ kind: numbered ? 'numbered' : 'bullets', items: next.length });
          return out(render(sentence, numbered ? ranked : next, numbered), '', info.count);
        }
      }
    }
    // 6) No announcement, but the items were numbered aloud.
    const run = ordinalRun(list, i);
    if (run.length >= 3) {
      found.push({ kind: 'numbered', items: run.length });
      return out(render('', run, true), list.slice(i + run.length).join(' '));
    }
  }
  return { blocks: [paragraph], used: 0 };
}

// Reconnect ordinal runs split by pauses. Keep unrelated surrounding
// sentences and existing lists in their original paragraphs.
function joinOrdinalRuns(text) {
  const pieces = [...text.matchAll(/(?:^|(?<=[.!?])\s+|\n[ \t]*\n+)(\S[\s\S]*?)(?=[.!?](?:\s|$)|\n[ \t]*\n+|$)[.!?]?/gu)];
  const joins = [];
  for (let i=0; i<pieces.length; i++) {
    if (!ordinalRank(pieces[i][1],1)) continue;
    let end=i+1;
    while (end<pieces.length && ordinalRank(pieces[end][1],end-i+1)) end++;
    if (end-i<3) continue;
    for (let j=i+1; j<end; j++) {
      const piece=pieces[j], gap=piece[0].indexOf(piece[1]);
      if (/\n\s*\n/.test(piece[0].slice(0,gap))) joins.push([piece.index,piece.index+gap]);
    }
    i=end-1;
  }
  for (const [start,end] of joins.reverse()) {
    const stop = /[.!?]$/.test(text.slice(0,start)) ? ' ' : '. ';
    text=text.slice(0,start)+stop+text.slice(end);
  }
  return text;
}

// The recogniser sometimes writes the numbers itself: "1. Analyze the
// workflow. 2. Identify the bottlenecks. 3. …". Three or more one-sentence
// items counting up from one become a list, wherever pauses had split them.
function layOutNumberedRuns(text, found) {
  const items = [...text.matchAll(/(?:^|(?<=[.!?])\s+|\n[ \t]*\n+)(\d{1,2})\.[ \t]+(\p{Lu}(?:[^.!?\n]|\.(?=\d))*[.!?])/gu)];
  const runs = [];
  for (let i = 0; i < items.length; i += 1) {
    if (Number(items[i][1]) !== 1) continue;
    let end = i + 1;
    while (end < items.length && Number(items[end][1]) === end - i + 1 && items[end].index === items[end - 1].index + items[end - 1][0].length) end += 1;
    if (end - i >= 3 && items.slice(i, end).every(item => item[2].split(/\s+/).length <= 25)) runs.push([i, end]);
    i = end - 1;
  }
  for (const [from, end] of runs.reverse()) {
    const start = items[from].index;
    const stop = items[end - 1].index + items[end - 1][0].length;
    const lines = items.slice(from, end).map(item => item[1] + '. ' + item[2]).join('\n');
    if (text.slice(start, stop).trim() === lines) continue;
    const head = text.slice(0, start).trimEnd();
    const rest = text.slice(stop).trimStart();
    text = (head ? head + '\n\n' : '') + lines + (rest ? '\n\n' + rest : '');
    found.push({ kind: 'numbered', items: end - from });
  }
  return text;
}

function formatLists(text) {
  if (typeof text !== 'string' || !text.trim()) return { text: typeof text === 'string' ? text : '', lists: [] };
  const found = [];
  text = layOutNumberedRuns(text, found);
  const paragraphs = joinOrdinalRuns(text).split(/\n[ \t]*\n+/);
  const result = [];
  for (let i = 0; i < paragraphs.length; i += 1) {
    // A paragraph with its own line breaks was laid out on purpose.
    if (/\n/.test(paragraphs[i].trim())) { result.push(paragraphs[i]); continue; }
    const outcome = formatParagraph(paragraphs[i].trim(), paragraphs.slice(i + 1).map(item => item.trim()), found);
    // A paragraph can contain more than one independent list. Revisit only
    // the unformatted trailing prose, never the list just emitted.
    const tail=outcome.blocks.at(-1);
    if (outcome.blocks.length>1 && !tail.includes('\n') && outcome.blocks.some(b=>b.includes('\n'))) {
      result.push(...outcome.blocks.slice(0,-1));
      paragraphs.splice(i+outcome.used+1,0,tail);
    } else result.push(...outcome.blocks);
    i += outcome.used;
  }
  if (!found.length) return { text, lists: [] };
  return { text: result.join('\n\n'), lists: found };
}

// In long, already segmented dictation, restore topic changes that became
// visible only after punctuation was added. Keep dependent continuations,
// short messages, explicit lines and formatted lists intact.
function separateTopics(text) {
  if (words(text)<80 || !text.includes('\n\n')) return text;
  return text.split(/\n[ \t]*\n+/).map(block => {
    if (block.includes('\n') || words(block)<24) return block;
    const parts = sentences(block);
    if (parts.length<2) return block;
    const result = [];
    for (const part of parts) {
      const prior = result.at(-1);
      const shift = /^(?:although\b|meanwhile\b|separately\b|on another note\b|please\s+(?:send|arrange|book|schedule|review|prepare|share|confirm|contact)\b|(?:are|will|should|can|do|does|is|how|when|why|what)\b[^?]*\?$)/i.test(part);
      const changeOfSubject = /^(?:we|our (?:team|company|department))\s+(?:are|is|will|plan|intend|expect|should|need)\b/i.test(part)
        && /^(?:(?:yesterday|today|this|last week)(?: (?:morning|afternoon|evening|night))?[ ,]+)?I\b/i.test(prior||'');
      if (!prior || ((shift || changeOfSubject) && words(prior)>=6 && words(part)>=5)) result.push(part);
      else result[result.length-1] += ' '+part;
    }
    return result.join('\n\n');
  }).join('\n\n');
}

module.exports = { formatLists, separateTopics };
