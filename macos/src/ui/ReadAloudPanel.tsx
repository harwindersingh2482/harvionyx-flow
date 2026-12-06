import {useEffect,useRef,useState} from 'react';

/** Settings card for read aloud and podcast mode: download the voice, pick the two host voices and the speed. */
export function ReadAloudPanel({onMessage}:{onMessage:(text:string)=>void}){
  const [info,setInfo]=useState<SpeechInfo|null>(null);
  const [busy,setBusy]=useState(false);
  const live=useRef(true);
  const refresh=()=>Promise.resolve(window.flow?.speechInfo?.()).then(value=>{if(live.current&&value)setInfo(value)}).catch(()=>{});
  useEffect(()=>{live.current=true;void refresh();return()=>{live.current=false}},[]);
  // While the voice downloads, or something is playing, keep the card up to date.
  const active=Boolean(info&&(info.loading||busy||info.state!=='idle'));
  useEffect(()=>{if(!active)return;const timer=window.setInterval(()=>void refresh(),1000);return()=>window.clearInterval(timer)},[active]);
  const download=async()=>{setBusy(true);try{const value=await window.flow?.downloadVoice?.();if(value)setInfo(value);onMessage('The voice is ready. Select text and say "read this aloud" in AI command mode.')}catch(error){onMessage(error instanceof Error&&/internet/.test(error.message)?'The voice could not be downloaded. Check your internet connection and try again.':'The voice could not be set up. Try again.')}finally{setBusy(false);void refresh()}};
  const change=async(patch:{voice?:string;voiceB?:string;voiceIndic?:string;voiceIndicB?:string;podcastLanguage?:string;speed?:number;spokenReplies?:boolean})=>{try{const value=await window.flow?.setSpeechPreferences?.(patch);if(value)setInfo(value)}catch{onMessage('That voice setting could not be saved.')}};
  const test=async(which:'a'|'b'|'hi'|'hi-b')=>{try{const value=await window.flow?.testVoice?.(which);if(value)setInfo(value)}catch{onMessage('The voice could not be played. Download it first.')}};
  const [saving,setSaving]=useState(false);
  const save=async()=>{setSaving(true);try{const saved=await window.flow?.saveSpeechAudio?.();if(saved)onMessage(`Saved "${saved.name}" in your Music folder, under Harvionyx Flow.`)}catch(error){onMessage(error instanceof Error&&/nothing to save/i.test(error.message)?'There is nothing to save yet. Play something first.':'The audio could not be saved.')}finally{setSaving(false);void refresh()}};
  const openFolder=async()=>{try{await window.flow?.openAudioFolder?.()}catch{onMessage('The folder could not be opened.')}};
  const stop=async()=>{try{const value=await window.flow?.stopSpeech?.();if(value)setInfo(value)}catch{/* nothing playing */}};
  if(!info)return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">READ ALOUD</p><h2>Natural voice and podcast mode</h2></div></div><p className="settings-note">Open this page in the desktop app to set up the voice.</p></article>;
  const ready=info.downloaded&&!info.loading&&!busy;
  const downloading=!info.downloaded&&(info.loading||busy);
  const voiceSelect=(label:string,value:string,key:'voice'|'voiceB'|'voiceIndic'|'voiceIndicB',which:'a'|'b'|'hi'|'hi-b')=><label className="control-label">{label}<select aria-label={label} value={value} onChange={event=>void change({[key]:event.target.value})}>{(which==='hi'||which==='hi-b'?info.indicVoices:info.voices).map(voice=><option key={voice.id} value={voice.id}>{voice.label}</option>)}</select><button type="button" className="button button-secondary button-small" disabled={!ready} onClick={()=>void test(which)}>Listen</button></label>;
  return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">READ ALOUD</p><h2>Natural voice and podcast mode</h2></div></div>
    <p className="settings-note">Select text anywhere, press your AI command shortcut and say <strong>&ldquo;read this aloud&rdquo;</strong> or <strong>&ldquo;explain this as a podcast&rdquo;</strong>. In the browser, right-click the text and choose <strong>Harvionyx Flow</strong>. Say <strong>&ldquo;stop reading&rdquo;</strong> or click Stop on the floating bar to end it. The voice runs on this PC and speaks English, Hindi and Punjabi (Punjabi is spoken by the Hindi voices, so it has a Hindi accent).</p>
    {info.downloaded?<p className="settings-note" role="status">{info.loading||busy?'Starting the voice…':'The voice is installed on this PC.'}</p>:<>
      <p className="settings-note" role="status">{downloading?`Downloading the voice… ${Math.round(info.percent)}%`:'The voice is a one-time download of about 330 MB. After that it works offline.'}</p>
      {downloading&&<progress max={100} value={info.percent} aria-label="Voice download progress"/>}
      <div className="model-actions"><button type="button" className="button button-secondary button-small" disabled={downloading} onClick={()=>void download()}>{downloading?'Downloading…':'Download voice'}</button></div>
    </>}
    {voiceSelect('Reading voice and podcast host A',info.preferences.voice,'voice','a')}
    {voiceSelect('Podcast host B',info.preferences.voiceB,'voiceB','b')}
    {voiceSelect('Hindi and Punjabi voice, host A',info.preferences.voiceIndic,'voiceIndic','hi')}
    {voiceSelect('Hindi and Punjabi voice, host B',info.preferences.voiceIndicB,'voiceIndicB','hi-b')}
    <label className="control-label">Podcast language<select aria-label="Podcast language" value={info.preferences.podcastLanguage} onChange={event=>void change({podcastLanguage:event.target.value})}>{info.podcastLanguages.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
    <label className="control-label">Speaking speed<select aria-label="Speaking speed" value={String(info.preferences.speed)} onChange={event=>void change({speed:Number(event.target.value)})}>{[0.8,0.9,1,1.1,1.2,1.3].map(speed=><option key={speed} value={String(speed)}>{speed===1?'Normal':`${speed}×`}</option>)}</select></label>
    <label className="control-label checkbox-setting"><span><input type="checkbox" checked={info.preferences.spokenReplies} onChange={event=>void change({spokenReplies:event.target.checked})}/> Talk back in AI command mode</span></label>
    <p className="settings-note">When this is on and the voice is installed, AI command mode is a conversation: Flow answers questions out loud, tells you what it did, and asks you when it is not sure what you meant (the microphone opens by itself for your answer). It remembers the last few things you said for about three minutes, so you can follow up with &ldquo;open that in Chrome&rdquo; or &ldquo;the live version&rdquo;. Start talking to cut it short, or say <strong>&ldquo;start over&rdquo;</strong> to clear its memory.</p>
    <p className="settings-note">Keep what you heard: save the last read-aloud or podcast as an MP3 file, or say <strong>&ldquo;save this podcast&rdquo;</strong> in AI command mode.</p>
    <div className="model-actions"><button type="button" className="button button-secondary button-small" disabled={!info.canSave||saving} onClick={()=>void save()}>{saving?'Saving…':'Save last audio as MP3'}</button><button type="button" className="button button-secondary button-small" onClick={()=>void openFolder()}>Open saved audio folder</button></div>
    {info.state!=='idle'&&<div className="model-actions"><button type="button" className="button button-secondary button-small" onClick={()=>void stop()}>Stop reading</button></div>}
  </article>;
}
