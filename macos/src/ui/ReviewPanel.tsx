import { useState } from 'react';

export type DictationReview = { raw:string; cleaned:string; engine:string; model:string; editor:string };

const tokens = (s:string) => s.normalize('NFKC').toLowerCase().replace(/['’]/gu,'').match(/[\p{L}\p{N}\p{M}]+/gu) || [];
export function wordError(reference:string, output:string) {
  const a = tokens(reference), b = tokens(output);
  if (!a.length || a.length*b.length > 2000000) return null;
  let row = Array.from({length:b.length+1}, (_,i)=>i);
  for (let i=0;i<a.length;i++) {
    const next = [i+1];
    for (let j=0;j<b.length;j++) next.push(Math.min(row[j]+Number(a[i]!==b[j]), row[j+1]+1, next[j]+1));
    row=next;
  }
  return {errors:row[b.length],words:a.length};
}

export function ReviewPanel({review,finalText,recording,ms}:{review:DictationReview;finalText:string;recording:string;ms?:number}) {
  const [reference,setReference]=useState('');
  const score=wordError(reference,review.raw);
  const sample=JSON.stringify({recording,transcript:reference.trim()},null,2);
  return <details style={{margin:'12px 0',overflowWrap:'anywhere'}}>
    <summary style={{cursor:'pointer'}}>Compare stages and check recognition</summary>
    <p>{review.engine} · {review.model} · AI editing {review.editor.toLowerCase()} {ms!=null && '· '+ms+' ms processing'}</p>
    <strong>Speech recognition</strong><p>{review.raw}</p>
    <strong>After local cleanup and vocabulary</strong><p>{review.cleaned}</p>
    <strong>Final text</strong><p>{finalText}</p>
    <label>What you actually said, including restarts
      <textarea className="search-input" style={{width:'100%',height:100}} value={reference} onChange={e=>setReference(e.target.value)} placeholder="Type a verbatim reference to measure recognition errors locally."/>
    </label>
    {score ? <p>Raw word error rate {(100*score.errors/score.words).toFixed(1)}% · {score.errors} edits across {score.words} reference words. Ignores case and punctuation. Write numbers consistently.</p> : reference && <p>Use a shorter reference containing words.</p>}
    {score && recording && <><a download={recording+'.json'} href={'data:application/json;charset=utf-8,'+encodeURIComponent(sample)}>Save reviewed example</a><p>Downloads your reference and recording filename only. Keep the matching audio separately for local evaluation. Nothing is uploaded or trained here.</p></>}
  </details>;
}
