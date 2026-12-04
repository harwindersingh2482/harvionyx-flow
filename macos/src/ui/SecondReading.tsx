import {useState} from 'react';

type Suggestion={start:number;from:string;to:string;reason:string};
export type Reading={draft:string;alternate:string;suggestions:Suggestion[]};

export function selectedText(draft:string, selected:Suggestion[]) {
  return [...selected].sort((a,b)=>b.start-a.start).reduce((s,item)=>
    s.slice(0,item.start)+item.to+s.slice(item.start+item.from.length),draft);
}

export function SecondReading({id,models}:{id:string;models:string[]}) {
  const [model,setModel]=useState('');
  const [reading,setReading]=useState<Reading>();
  const [selected,setSelected]=useState<Suggestion[]>([]);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const choice=models.includes(model)?model:models.includes('medium')?'medium':models[0];
  const preview=reading?selectedText(reading.draft,selected):'';
  async function compare(){
    setBusy(true);setStatus('Listening again on this PC. Longer recordings can take several minutes.');
    try {
      const next=await window.flow.secondReading(id,choice);
      setReading(next);setSelected([]);setStatus('Review the wording before copying. The original stays unchanged.');
    } catch(e){setStatus(e instanceof Error?e.message:'The local comparison failed.');}
    finally{setBusy(false);}
  }
  return <details style={{margin:'12px 0'}}>
    <summary style={{cursor:'pointer'}}>Check against recording</summary>
    <p>Compare the saved audio with another local transcription. Suggestions can be wrong, especially for names. This does not upload audio or change your dictionary.</p>
    {choice?<div className="actions">
      <select aria-label="Local comparison model" value={choice} disabled={busy} onChange={e=>setModel(e.target.value)}>
        {models.map(m=><option key={m} value={m}>{m}</option>)}
      </select>
      <button className="button button-quiet button-small" disabled={busy} onClick={()=>void compare()}>Compare locally</button>
    </div>:<p>Download a local model in Settings to compare recordings.</p>}
    <p role="status">{status}</p>
    {reading&&<>
      <details><summary>Local transcription</summary><p>{reading.alternate}</p></details>
      {reading.suggestions.map(item=><label key={item.start+item.to} style={{display:'block',margin:'12px 0'}}>
        <input type="checkbox" checked={selected.includes(item)} onChange={e=>{
          const rest=selected.filter(s=>s.start+s.from.length<=item.start || item.start+item.from.length<=s.start);
          setSelected(e.target.checked?[...rest,item]:rest);
        }}/> {item.from} → {item.to} <small>({item.reason})</small>
      </label>)}
      <strong>Reviewed copy</strong>
      <p style={{whiteSpace:'pre-wrap'}}>{preview}</p>
      <button className="button button-primary button-small" onClick={()=>void window.flow.copyText(preview).then(()=>setStatus('Reviewed text copied.')).catch(()=>setStatus('Could not copy. Select the preview to copy manually.'))}>Copy reviewed text</button>
    </>}
  </details>;
}
