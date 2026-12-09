import {useEffect,useRef,useState} from 'react';

type Row={key:string;id?:string;title:string;instruction:string};
let nextKey=0;
const rowOf=(item:{id?:string;title:string;instruction:string}):Row=>({key:`row-${nextKey+=1}`,id:item.id,title:item.title,instruction:item.instruction});

const DIRECT_LABELS:Record<string,string>={'reply-yes':'Reply: yes, I am interested','reply-no':'Reply: decline politely','read':'Read aloud','summarise':'Summarise','translate':'Translate to English (replaces the selection)','rewrite':'Rewrite clearly (replaces the selection)','reply-details':'Reply: ask for more details','podcast-short':'Podcast: quick explanation','podcast-full':'Podcast: full explanation'};

/** Settings card for the quick menu (the actions menu in any desktop app) and the user's own menu items. */
export function QuickMenuPanel({onMessage}:{onMessage:(text:string)=>void}){
  const [info,setInfo]=useState<QuickMenuInfo|null>(null);
  const [rows,setRows]=useState<Row[]>([]);
  const [max,setMax]=useState(12);
  const [dirty,setDirty]=useState(false);
  const [saving,setSaving]=useState(false);
  const live=useRef(true);
  useEffect(()=>{live.current=true;
    Promise.resolve(window.flow?.quickMenuInfo?.()).then(value=>{if(live.current&&value)setInfo(value)}).catch(()=>{});
    Promise.resolve(window.flow?.customActions?.()).then(value=>{if(live.current&&value){setRows(value.items.map(rowOf));setMax(value.max)}}).catch(()=>{});
    return()=>{live.current=false}},[]);
  const update=async(patch:{enabled?:boolean;shortcut?:string;direct?:boolean})=>{try{const value=await window.flow?.setQuickMenu?.(patch);if(value){setInfo(value);if(value.moved)onMessage('Another app already uses that shortcut, so the quick menu uses '+value.shortcut+' instead.');else if(value.enabled&&value.failed)onMessage(`${value.shortcut} is already used by another app. Pick a different shortcut.`)}}catch{onMessage('The quick menu setting could not be saved.')}};
  const edit=(key:string,patch:Partial<Row>)=>{setRows(list=>list.map(row=>row.key===key?{...row,...patch}:row));setDirty(true)};
  const remove=(key:string)=>{setRows(list=>list.filter(row=>row.key!==key));setDirty(true)};
  const add=()=>{setRows(list=>[...list,rowOf({title:'',instruction:''})]);setDirty(true)};
  const save=async()=>{
    const incomplete=rows.some(row=>Boolean(row.title.trim())!==Boolean(row.instruction.trim()));
    if(incomplete){onMessage('Each menu item needs both a name and an instruction.');return}
    setSaving(true);
    try{const value=await window.flow?.saveCustomActions?.(rows.filter(row=>row.title.trim()).map(row=>({id:row.id,title:row.title,instruction:row.instruction})));if(value){setRows(value.items.map(rowOf));setMax(value.max);setDirty(false);onMessage('Your menu items are saved. They appear in the quick menu and the browser right-click menu.')}}
    catch{onMessage('Your menu items could not be saved.')}
    finally{setSaving(false)}};
  if(!info)return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">QUICK MENU</p><h2>Reply, summarise and listen in any app</h2></div></div><p className="settings-note">Open this page in the desktop app to set up the quick menu.</p></article>;
  return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">QUICK MENU</p><h2>Reply, summarise and listen in any app</h2></div></div>
    <p className="settings-note">Select text in any app (WhatsApp, Outlook, Word, a PDF), then point at the floating bar and click its <strong>text button</strong> (the lines with a sparkle). No keys needed; you can also right-click the bar and choose <strong>Selected text</strong>, or press <strong>{info.shortcut}</strong>. If another app already uses a shortcut, Syllorbit moves to the next free one and shows it here. A small menu opens at the pointer with the same choices as the browser right-click menu: reply, summarise, translate, rewrite, read aloud and podcast. Replies are written in the language of the message; press <strong>In English</strong> on the draft to switch.</p>
    <label className="control-label checkbox-setting"><span><input type="checkbox" checked={info.enabled} onChange={event=>void update({enabled:event.target.checked})}/> Turn on the quick menu shortcut</span></label>
    <label className="control-label">Shortcut<select aria-label="Quick menu shortcut" value={info.shortcut} disabled={!info.enabled} onChange={event=>void update({shortcut:event.target.value})}>{info.shortcuts.map(key=><option key={key} value={key}>{key}</option>)}</select></label>
    {info.enabled&&info.failed&&<p className="settings-note" role="alert">{info.shortcut} is already used by another app, so it will not open the menu. Pick a different shortcut.</p>}
    <h3>Skip the menu</h3>
    <p className="settings-note">Two faster ways to do the same things. <strong>Say it:</strong> select the text, press your AI command shortcut and say what you want, for example <strong>&ldquo;reply I am interested&rdquo;</strong>, <strong>&ldquo;say no politely&rdquo;</strong>, <strong>&ldquo;summarise this&rdquo;</strong> or <strong>&ldquo;read this&rdquo;</strong>. <strong>Press one key:</strong> select the text and press a direct shortcut below; the action starts straight away, with no menu. A reply is shown on the floating bar and copied: click where it should go and press <strong>Insert</strong>.</p>
    <label className="control-label checkbox-setting"><span><input type="checkbox" checked={info.direct} onChange={event=>void update({direct:event.target.checked})}/> Turn on the direct shortcuts</span></label>
    {info.direct&&<ul className="settings-note">{info.directKeys.map(item=><li key={item.id}><strong>{item.label}</strong> {DIRECT_LABELS[item.id]||item.id}{item.registered?'':' (used by another app, so it is not active)'}</li>)}</ul>}
    <h3>Your own menu items</h3>
    <p className="settings-note">Add your own actions, for example &ldquo;Make it formal&rdquo;, &ldquo;Translate to Punjabi&rdquo; or &ldquo;Turn into a WhatsApp message&rdquo;. Give each a short name and say what the AI should do with the selected text. Up to {max} items.</p>
    {rows.map((row,index)=><div className="custom-action-row" key={row.key}>
      <label className="control-label">Name<input type="text" maxLength={40} aria-label={`Menu item ${index+1} name`} placeholder="Make it formal" value={row.title} onChange={event=>edit(row.key,{title:event.target.value})}/></label>
      <label className="control-label">Instruction<textarea rows={2} maxLength={600} aria-label={`Menu item ${index+1} instruction`} placeholder="Rewrite the text in a formal, polite business tone." value={row.instruction} onChange={event=>edit(row.key,{instruction:event.target.value})}/></label>
      <button type="button" className="button button-secondary button-small" aria-label={`Remove menu item ${index+1}`} onClick={()=>remove(row.key)}>Remove</button>
    </div>)}
    <div className="model-actions"><button type="button" className="button button-secondary button-small" disabled={rows.length>=max} onClick={add}>Add menu item</button><button type="button" className="button button-secondary button-small" disabled={!dirty||saving} onClick={()=>void save()}>{saving?'Saving…':'Save menu items'}</button></div>
  </article>;
}
