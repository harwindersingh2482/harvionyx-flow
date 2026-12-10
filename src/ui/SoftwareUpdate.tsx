import {useState} from 'react';
import Markdown from './Markdown';

type Preferences=Pick<FlowSettings,'checkForUpdates'|'autoDownload'|'installOnExit'|'updateNotifications'>;
type Props={info:UpdateInfo|null;preferences?:Preferences;save?:(patch:Partial<FlowSettings>)=>void;dismiss?:()=>void};

const LABELS:[keyof Preferences,string,string][]=[
  ['checkForUpdates','Check for updates automatically','When Syllorbit starts and every six hours while it is open.'],
  ['autoDownload','Download updates in the background','Dictation keeps working while an update downloads.'],
  ['installOnExit','Install downloaded updates when I quit Syllorbit','Closing the window to the tray does not count as quitting.'],
  ['updateNotifications','Notify me when an update is ready','A desktop notification, once per version.'],
];
const megabytes=(bytes?:number)=>bytes?`${Math.max(1,Math.round(bytes/1048576))} MB`:'';
const reason=(error:unknown)=>(error instanceof Error?error.message:String(error)).replace(/^Error invoking remote method '[^']+': /,'').replace(/^(Error: )+/,'')||'Something went wrong. Try again.';

function statusText(info:UpdateInfo|null){
  if(!info)return '';
  const size=megabytes(info.size);
  switch(info.stage){
    case 'checking':return 'Checking for updates…';
    case 'downloading':return `Downloading Syllorbit ${info.latest}… ${info.progress??0}%${size?` of ${size}`:''}`;
    case 'current':return 'You have the latest version.';
    case 'available':return `Syllorbit ${info.latest} is available${size?` (${size})`:''}.`;
    case 'error':return info.ready?`Syllorbit ${info.latest} is downloaded and verified.`:info.available?`Syllorbit ${info.latest} is available.`:'';
    default:break;
  }
  if(info.ready)return info.autoInstall===false
    ?`Syllorbit ${info.latest} is downloaded and verified. Follow the steps below to install it.`
    :`Syllorbit ${info.latest} is downloaded and verified. Restart to install it.`;
  return '';
}

/** The update banner (no preferences) and the Software updates panel in Settings. */
export function SoftwareUpdate({info,preferences,save,dismiss}:Props){
  const [error,setError]=useState(''),[working,setWorking]=useState(false);
  const stage=info?.stage,ready=Boolean(info?.ready),mac=Boolean(info?.mac),manualOnly=mac&&info?.autoInstall===false;
  const pending=working||stage==='checking'||stage==='downloading';
  const run=async(action?:()=>Promise<unknown>)=>{
    if(!action)return;
    setError('');setWorking(true);
    try{await action()}catch(failure){setError(reason(failure))}finally{setWorking(false)}
  };
  const status=statusText(info);
  const secondary='button button-secondary button-small';
  const checked=info?.checked?`Last checked ${new Date(info.checked).toLocaleString([], {dateStyle:'medium',timeStyle:'short'})}`:'Not checked yet';

  return <div className={`software-update${preferences?'':' is-banner'}`}>
    {preferences&&<div className="panel-heading"><div><p className="eyebrow">UPDATES</p><h2>Software updates</h2></div>
      <button className={secondary} disabled={pending} onClick={()=>void run(window.flow.checkForUpdates)}>Check for updates</button></div>}
    {preferences&&<p className="settings-note">Version {info?.current||'…'} · {checked}</p>}
    <p className="update-status" role="status">{status}</p>
    {stage==='downloading'&&<div className="sw-progress" role="progressbar" aria-label="Update download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={info?.progress??0}><i style={{width:`${info?.progress??0}%`}}/></div>}
    {stage==='error'&&info?.error&&<p className="update-error">{info.error}</p>}
    {error&&<p className="update-error" role="alert">{error}</p>}
    {(info?.available||dismiss)&&<div className="button-row">
      {ready&&!manualOnly&&<button className="button button-primary button-small" disabled={pending} onClick={()=>void run(window.flow.installUpdate)}>Restart and update</button>}
      {ready&&mac&&<button className={manualOnly?'button button-primary button-small':secondary} disabled={pending} onClick={()=>void run(window.flow.guideUpdate)}>Open installer</button>}
      {ready&&mac&&<button className={secondary} disabled={pending} onClick={()=>void run(window.flow.revealUpdate)}>Show in Finder</button>}
      {info?.available&&!ready&&stage!=='downloading'&&stage!=='checking'&&<button className="button button-primary button-small" disabled={pending} onClick={()=>void run(window.flow.downloadUpdate)}>{stage==='error'?'Retry download':'Download update'}</button>}
      {dismiss&&<button className="button button-quiet button-small" onClick={dismiss}>Hide</button>}
    </div>}
    {mac&&ready&&<details className="mac-install-guide" open={manualOnly}>
      <summary>{manualOnly?'How to install this update':'Install by hand instead'}</summary>
      {manualOnly&&<p>Syllorbit can replace itself only when it runs from your Applications folder. This copy runs from somewhere else, so finish the update in Finder:</p>}
      <ol>
        <li>Choose <strong>Open installer</strong>. The verified disk image opens in Finder.</li>
        <li>Quit Syllorbit with ⌘Q.</li>
        <li>Drag Syllorbit onto the Applications folder in that window.</li>
        <li>Choose <strong>Replace</strong> when Finder asks about the previous version.</li>
        <li>Reopen Syllorbit from Applications, then eject the disk image.</li>
        <li>If dictation or pasting stops working, allow Syllorbit again under Microphone and Accessibility in System Settings.</li>
      </ol>
      <p>Syllorbit checks every update against its own release key before opening it. It is not notarized by Apple, so macOS may still block the first launch. If it does, open System Settings → Privacy &amp; Security, find Syllorbit under Security and choose Open Anyway. Do this only for a copy you got from Syllorbit itself or harvionyx.com.</p>
    </details>}
    {info?.available&&info.notes&&<details className="update-notes"><summary>What’s new in {info.latest}</summary><Markdown source={info.notes}/></details>}
    {preferences&&<>
      {LABELS.map(([key,label,hint])=><label key={key} className="control-label checkbox-setting"><span><input type="checkbox" aria-label={label} checked={preferences[key]!==false} onChange={event=>save?.({[key]:event.target.checked})}/> {label}</span><small>{hint}</small></label>)}
      <p className="settings-note">Checking contacts GitHub, where Syllorbit releases are published. Nothing about you or your dictation is sent. Every download is verified against the Syllorbit release key before it can be installed, and updates wait until recordings and transcriptions have finished. Your settings, history, recordings, dictionary and speech models are kept.</p>
    </>}
  </div>;
}
