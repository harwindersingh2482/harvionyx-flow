// A second reading is advisory. Different spellings can identify different
// people, and a genuine question must never silently become an assertion.
const { INDIAN_GIVEN_NAMES, INDIAN_SURNAMES } = require('./known-terms-data.cjs');
const { accentKey } = require('./pronunciation.cjs');
const { formatLists, separateTopics } = require('./list-format.cjs');
const names = [...new Set([...INDIAN_GIVEN_NAMES,...INDIAN_SURNAMES])];
const tokens = s => s.match(/\p{L}+/gu) || [];
const lower = s => s.toLowerCase();
function closeName(a,b) {
  a=lower(a); b=lower(b);
  if (a[0]!==b[0] || Math.abs(a.length-b.length)>2) return false;
  if (a.length>=6 && (a.startsWith(b) || b.startsWith(a))) return true;
  return accentKey(a)===accentKey(b);
}
function secondReading(text, other, vocabulary=[], options={}) {
  const formatted = options.lists===false ? text : formatLists(text).text;
  const draft = options.topics===false ? formatted : separateTopics(formatted);
  const suggestions=[];
  const audioWords=tokens(other);
  const neighbors=new Map();
  for (let i=0;i<audioWords.length;i++) {
    const k=lower(audioWords[i]);
    if (!neighbors.has(k)) neighbors.set(k,new Set());
    if (i) neighbors.get(k).add('before '+lower(audioWords[i-1]));
    if (i+1<audioWords.length) neighbors.get(k).add('after '+lower(audioWords[i+1]));
  }
  const personal = new Set(tokens(vocabulary.join(' ')).map(lower));
  const alternatives = new Map();
  for (const word of new Set([...audioWords,...tokens(vocabulary.join(' ')),...names])) {
    if (!/^\p{Lu}\p{Ll}+$/u.test(word)) continue;
    if (!alternatives.has(word[0])) alternatives.set(word[0],[]);
    alternatives.get(word[0]).push(word);
  }
  for (const match of draft.matchAll(/\b\p{Lu}\p{Ll}{4,}\b/gu)) {
    const from=match[0], start=match.index;
    if (personal.has(lower(from))) continue;
    const before=draft.slice(Math.max(0,start-40),start);
    const after=draft.slice(start+from.length,start+from.length+35);
    if (!/(?:\b(?:to|with|from|contact|call|ask|email|and)|\b\p{Lu}\p{Ll}{2,})\s+$/u.test(before) &&
        !/^\s+\p{Lu}\p{Ll}+/u.test(after)) continue;
    // A similar-sounding word elsewhere in a long recording is not evidence
    // for a name here. Require a shared neighbor in the same position.
    const left='before '+lower(tokens(before).at(-1)||'');
    const right='after '+lower(tokens(after)[0]||'');
    const heard=key=>Boolean(neighbors.get(key)?.has(left)||neighbors.get(key)?.has(right));
    const candidates=(alternatives.get(from[0])||[]).filter(to=>lower(to)!==lower(from) && closeName(from,to));
    const score=to=>Number(heard(lower(to)))*2+Number(personal.has(lower(to)));
    const plausible=candidates.filter(to=>score(to)>0 || (!names.includes(from) && lower(to).startsWith(lower(from))));
    for (const to of plausible.sort((a,b)=>score(b)-score(a)).slice(0,2)) {
      suggestions.push({start,from,to,reason:heard(lower(to))?'Local recording comparison':personal.has(lower(to))?'Personal vocabulary':'Possible name spelling'});
    }
  }
  const subjects={companies:'company',teams:'team',clients:'client',customers:'customer',businesses:'business',departments:'department',partners:'partner',organizations:'organization'};
  for (const m of draft.matchAll(/\bAre (companies|teams|clients|customers|businesses|departments|partners|organizations) (expecting|planning|considering|preparing|working|looking|going|trying|using)\b[^?!\n]{1,300}\?/gi)) {
    const prefix='Our '+subjects[lower(m[1])]+' is '+lower(m[2]);
    if (!lower(other).includes(lower(prefix))) continue;
    const to=prefix+m[0].slice(('Are '+m[1]+' '+m[2]).length,-1)+'.';
    suggestions.push({start:m.index,from:m[0],to,reason:'Local audio suggests a statement. Check the intended meaning.'});
  }
  return {draft,suggestions};
}
module.exports={secondReading};
