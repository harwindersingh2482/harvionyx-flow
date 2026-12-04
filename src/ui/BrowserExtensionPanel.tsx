import {useEffect,useState} from 'react';

type BridgeInfo={code:string;folder:string;listening:boolean;port:number};

/** Settings card for the right-click browser extension: shows the pairing code and where the extension lives. */
export function BrowserExtensionPanel({onMessage}:{onMessage:(text:string)=>void}){
  const [info,setInfo]=useState<BridgeInfo|null>(null);
  const [shown,setShown]=useState(false);
  useEffect(()=>{let live=true;void Promise.resolve(window.flow?.browserBridgeInfo?.()).then(value=>{if(live&&value)setInfo(value)}).catch(()=>{});return()=>{live=false}},[]);
  const copy=async()=>{if(!info)return;try{await navigator.clipboard.writeText(info.code);onMessage('Pairing code copied. Paste it in the extension’s options page.')}catch{setShown(true);onMessage('Could not copy. The code is shown so you can type it.')}};
  const renew=async()=>{try{const value=await window.flow?.renewBrowserBridgeCode?.();if(value){setInfo(value);onMessage('New pairing code created. Paste it in the extension again.')}}catch{onMessage('Could not create a new code.')}};
  const openFolder=async()=>{try{await window.flow?.openBrowserExtensionFolder?.()}catch{onMessage('The extension folder could not be opened.')}};
  return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">BROWSER EXTENSION</p><h2>Right-click replies in your browser</h2></div></div>
    <p className="settings-note">Select a message on any web page, right-click it and choose <strong>Harvionyx Flow</strong> to draft a reply, summarise, translate or rewrite it. Works in Chrome, Brave and Edge. The selected text goes to this app on your PC, which uses the AI provider you chose above.</p>
    <ol className="settings-note">
      <li>Open <code>chrome://extensions</code> (or <code>brave://extensions</code>, <code>edge://extensions</code>) and switch on <strong>Developer mode</strong>.</li>
      <li>Click <strong>Load unpacked</strong> and pick the extension folder.</li>
      <li>Open the extension&rsquo;s options and paste the pairing code.</li>
    </ol>
    {info?<>
      <p className="settings-note">Pairing code: <code>{shown?info.code:'•'.repeat(12)}</code> <button type="button" className="button button-secondary button-small" onClick={()=>setShown(value=>!value)}>{shown?'Hide':'Show'}</button></p>
      <div className="model-actions"><button type="button" className="button button-secondary button-small" onClick={()=>void copy()}>Copy pairing code</button><button type="button" className="button button-secondary button-small" onClick={()=>void openFolder()}>Open extension folder</button><button type="button" className="button button-secondary button-small" onClick={()=>void renew()}>Create new code</button></div>
      <p className="settings-note" role="status">{info.listening?`Ready. The extension connects to this PC only (127.0.0.1:${info.port}).`:`Not available: another program is using port ${info.port}. Close it and restart Harvionyx Flow.`}</p>
    </>:<p className="settings-note">Open this page in the desktop app to see your pairing code.</p>}
  </article>;
}
