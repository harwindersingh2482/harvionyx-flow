import {useEffect,useRef,useState} from 'react';

/** Settings card for read aloud and podcast mode: download the voice, pick the two host voices and the speed. */
export function ReadAloudPanel({onMessage}:{onMessage:(text:string)=>void}){
  const [info,setInfo]=useState<SpeechInfo|null>(null);
  const [instructions,setInstructions]=useState<string|null>(null);
  const [names,setNames]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const live=useRef(true);
  const refresh=()=>Promise.resolve(window.flow?.speechInfo?.()).then(value=>{if(live.current&&value)setInfo(value)}).catch(()=>{});
  useEffect(()=>{live.current=true;void refresh();return()=>{live.current=false}},[]);
  // While the voice downloads, or something is playing, keep the card up to date.
  const active=Boolean(info&&(info.loading||busy||info.state!=='idle'));
  useEffect(()=>{const timer=window.setInterval(()=>void refresh(),active?450:1500);return()=>window.clearInterval(timer)},[active]);
  const download=async()=>{setBusy(true);try{const value=await window.flow?.downloadVoice?.();if(value)setInfo(value);onMessage('The voice is ready. Select text and say "read this aloud" in AI command mode.')}catch(error){onMessage(error instanceof Error&&/internet/.test(error.message)?'The voice could not be downloaded. Check your internet connection and try again.':'The voice could not be set up. Try again.')}finally{setBusy(false);void refresh()}};
  const control=async(action:string)=>{try{const value=await window.flow.speechControl?.(action);if(value)setInfo(value)}catch{onMessage('Playback could not continue. Try restarting the passage.')}};
  const change=async(patch:Partial<SpeechInfo['preferences']>)=>{try{const value=await window.flow.setSpeechPreferences?.(patch);if(value)setInfo(value);return Boolean(value)}catch{onMessage('That voice setting could not be saved.');return false}};
  const test=async(which:'a'|'b'|'hi'|'hi-b')=>{try{const value=await window.flow?.testVoice?.(which);if(value)setInfo(value)}catch{onMessage('The voice could not be played. Download it first.')}};
  const [saving,setSaving]=useState(false);
  const save=async()=>{setSaving(true);try{const saved=await window.flow?.saveSpeechAudio?.();if(saved)onMessage(`Saved "${saved.name}" in the saved audio folder.`)}catch(error){onMessage(error instanceof Error&&/nothing to save/i.test(error.message)?'There is nothing to save yet. Play something first.':'The audio could not be saved.')}finally{setSaving(false);void refresh()}};
  const openFolder=async()=>{try{await window.flow?.openAudioFolder?.()}catch{onMessage('The folder could not be opened.')}};
  const stop=async()=>{try{const value=await window.flow?.stopSpeech?.();if(value)setInfo(value)}catch{/* nothing playing */}};
  if(!info)return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">READ ALOUD</p><h2>Natural voice and podcast mode</h2></div></div><p className="settings-note">Open this page in the desktop app to set up the voice.</p></article>;
  const assistant:NonNullable<SpeechInfo['preferences']['assistant']>=info.preferences.assistant??{answers:'auto',writing:'auto',instructions:'',learn:false,learned:{}};
  const ready=info.downloaded&&!info.loading&&!busy;
  const downloading=!info.downloaded&&(info.loading||busy);
  const voiceSelect=(label:string,value:string,key:'voice'|'voiceB'|'voiceIndic'|'voiceIndicB',which:'a'|'b'|'hi'|'hi-b')=><label className="control-label">{label}<select aria-label={label} value={value} onChange={event=>void change({[key]:event.target.value})}>{(which==='hi'||which==='hi-b'?info.indicVoices:info.voices).map(voice=><option key={voice.id} value={voice.id}>{voice.label}</option>)}</select><button type="button" className="button button-secondary button-small" disabled={!ready} onClick={()=>void test(which)}>Listen</button></label>;
  return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">READ ALOUD</p><h2>Natural voice and podcast mode</h2></div></div>
    <p className="settings-note">Select text anywhere, press your AI command shortcut and say <strong>&ldquo;read this aloud&rdquo;</strong> or <strong>&ldquo;explain this as a podcast&rdquo;</strong>. In the browser, right-click the text and choose <strong>Harvionyx Syllorbit</strong>. Say <strong>&ldquo;stop reading&rdquo;</strong> or click Stop on the floating bar to end it. The voice runs on this PC and speaks English, Hindi and Punjabi (Punjabi is spoken by the Hindi voices, so it has a Hindi accent).</p>
    {info.downloaded?<p className="settings-note" role="status">{info.loading||busy?'Starting the voice…':'The voice is installed on this PC.'}</p>:<>
      <p className="settings-note" role="status">{downloading?`Downloading the voice… ${Math.round(info.percent)}%`:'The voice is a one-time download of about 330 MB. After that it works offline.'}</p>
      {downloading&&<progress max={100} value={info.percent} aria-label="Voice download progress"/>}
      <div className="model-actions"><button type="button" className="button button-secondary button-small" disabled={downloading} onClick={()=>void download()}>{downloading?'Downloading…':'Download voice'}</button></div>
    </>}
    {voiceSelect('Reading voice and podcast host A',info.preferences.voice,'voice','a')}
    {voiceSelect('Podcast host B',info.preferences.voiceB,'voiceB','b')}
    {voiceSelect('Hindi and Punjabi voice, host A',info.preferences.voiceIndic,'voiceIndic','hi')}
    {voiceSelect('Hindi and Punjabi voice, host B',info.preferences.voiceIndicB,'voiceIndicB','hi-b')}
    <label className="control-label">Explanation and podcast language<select aria-label="Podcast language" value={info.preferences.podcastLanguage} onChange={event=>void change({podcastLanguage:event.target.value})}>{info.podcastLanguages.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
    <label className="control-label">Speaking speed<select aria-label="Speaking speed" value={String(info.preferences.speed)} onChange={event=>void change({speed:Number(event.target.value)})}>{[0.8,0.9,1,1.1,1.2,1.3].map(speed=><option key={speed} value={String(speed)}>{speed===1?'Normal':`${speed}×`}</option>)}</select></label>
    <h3>How Syllorbit responds</h3>
    <p className="settings-note">Your request takes priority. Syllorbit checks the focused Windows control before writing. If it cannot verify the destination, it keeps a preview here. Questions leave highlighted text alone.</p>
    <label className="control-label">Questions and summaries
      <select value={assistant.answers} onChange={e=>void change({assistant:{...assistant,answers:e.target.value}})}>
        <option value="auto">Automatic · speak when available</option>
        <option value="speak">Prefer spoken answers</option>
        <option value="show">Show answers quietly</option>
        <option value="ask">Ask how to deliver the answer</option>
      </select>
    </label>
    <label className="control-label">Drafts and edits
      <select value={assistant.writing} onChange={e=>void change({assistant:{...assistant,writing:e.target.value}})}>
        <option value="auto">Write in a verified field, otherwise preview and read a single draft</option>
        <option value="show">Preview first</option>
        <option value="ask">Ask where the result should go</option>
      </select>
    </label>
    <label className="control-label">Personal response preferences
      <textarea rows={3} maxLength={1200} value={instructions??assistant.instructions} placeholder="Answer in concise English. Keep emails professional and chat replies casual." onChange={e=>setInstructions(e.target.value)}/>
    </label>
    <p className="settings-note">These instructions go to your selected AI provider with relevant conversation context. Leave out sensitive information.</p>
    <div className="model-actions"><button className="button button-secondary button-small" disabled={instructions===null} onClick={()=>void change({assistant:{...assistant,instructions:instructions??''}}).then(ok=>{if(ok)setInstructions(null)})}>Save preferences</button></div>
    <label className="control-label checkbox-setting"><span><input type="checkbox" checked={assistant.learn} onChange={e=>void change({assistant:{...assistant,learn:e.target.checked}})}/> Remember when I explicitly choose spoken or written answers</span></label>
    <p className="settings-note">Automatic answers can use your last choice for each app category. Only the category and delivery choice are saved for learning. These choices never authorize pasting.</p>
    {Object.entries(assistant.learned).map(([category,mode])=><label key={category} className="control-label">{category}
      <select value={mode} onChange={e=>void change({assistant:{...assistant,learned:{...assistant.learned,[category]:e.target.value}}})}>
        <option value="speak">Speak</option><option value="show">Show quietly</option><option value="">Forget this choice</option>
      </select>
    </label>)}
    <button className="button button-secondary button-small" disabled={!Object.keys(assistant.learned).length} onClick={()=>void change({assistant:{...assistant,learned:{}}})}>Forget learned choices</button>
    <label className="control-label">Reading style<select value={info.preferences.readingMode} onChange={e=>void change({readingMode:e.target.value})}>
      <option value="natural">Natural · skip decoration and read links by name</option>
      <option value="exact">Technical · say common punctuation and symbols</option>
    </select></label>
    <p className="settings-note">Say “read this exactly” for a one-time technical reading. Say “explain this aloud” for an explanation using your selected AI provider. Reading itself stays on this PC.</p>
    <label className="control-label">Language for Latin letters<select value={info.preferences.latinLanguage} onChange={e=>void change({latinLanguage:e.target.value})}>
      <option value="en">English (recommended for mixed scripts)</option>
      <option value="hi">Try Hindi for Romanized text</option>
      <option value="pa">Try Punjabi for Romanized text</option>
    </select></label>
    <p className="settings-note">Syllorbit switches voices for Devanagari and Gurmukhi. Romanized pronunciation varies. For reliable names, enter the spoken spelling in the desired script below.</p>
    <label className="control-label">Pronunciations for natural speech
      <textarea rows={4} maxLength={4000} placeholder="Harvionyx = Har vee on ix" value={names??info.preferences.pronunciations} onChange={e=>setNames(e.target.value)}/>
    </label>
    <div className="model-actions"><button className="button button-secondary button-small" disabled={names===null} onClick={()=>void change({pronunciations:names??''}).then(ok=>{if(ok)setNames(null)})}>Save pronunciations</button></div>
    <p className="settings-note">Use one name = spoken spelling per line, up to 100 entries. This changes only what you hear.</p>
    <label className="control-label checkbox-setting"><span><input type="checkbox" checked={info.preferences.spokenReplies} onChange={e=>void change({spokenReplies:e.target.checked})}/> Speak AI answers</span></label>
    <label className="control-label checkbox-setting"><span><input type="checkbox" disabled={!info.preferences.spokenReplies} checked={info.preferences.continuous} onChange={e=>void change({continuous:e.target.checked})}/> Automatically listen for a follow-up</span></label>
    <p className="settings-note">With this option on, the microphone reopens after a spoken answer or clarification. Automatic turns do not capture a new selection. Press Esc to cancel. Silence ends an unanswered turn after 10 seconds. A two-minute safety limit cancels a continuous recording. Otherwise use your AI shortcut for each turn. Your selected AI provider processes questions and relevant context.</p>
    <p className="settings-note">Try “repeat that”, “copy that”, “insert that here” or “start over”. Recent context expires after three minutes of inactivity.</p>
    {info.answer&&<details><summary>Last answer or draft</summary>
      {(info.outputs?.length?info.outputs:[{task:'result',text:info.answer}]).map((part,index)=><section key={index}>
        <h4>{part.task.charAt(0).toUpperCase()+part.task.slice(1)}</h4>
        <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:240,overflow:'auto'}}>{part.text}</p>
        <button className="button button-secondary button-small" onClick={()=>void window.flow.copyText(part.text).then(value=>onMessage(value.copied?'Copied.':'Could not copy.')).catch(()=>onMessage('Could not copy.'))}>Copy {part.task}</button>
      </section>)}
    </details>}
    <div className="model-actions"><button className="button button-secondary button-small" onClick={()=>void window.flow.clearConversation?.().then(setInfo).catch(()=>onMessage('Could not clear the conversation.'))}>Clear conversation and stop audio</button></div>
    {(info.playback.total||info.state!=='idle')&&<section aria-label="Playback">
      <h3>{info.state==='preparing'?'Preparing audio…':info.state==='idle'?'Last playback':info.state==='paused'?'Paused':'Playing'}</h3>
      {!!info.playback.total&&<>
        <progress style={{width:'100%'}} aria-label="Reading progress" max={info.playback.total} value={(info.playback.index??0)+1}/>
        <p className="settings-note">Passage {(info.playback.index??0)+1} of {info.playback.total} · About {Math.ceil(info.playback.remaining??0)} seconds remaining</p>
        <p style={{overflowWrap:'anywhere'}}><mark>{info.playback.current}</mark></p>
      </>}
      {info.playback.warning&&<p role="status">{info.playback.warning}</p>}
      {info.playback.error&&<p role="alert">{info.playback.error}</p>}
      <div className="model-actions">
        {info.state!=='preparing'&&!!info.playback.total&&<>
          <button className="button button-secondary button-small" onClick={()=>void control('restart')}>Restart</button>
          <button className="button button-secondary button-small" disabled={!info.playback.index} onClick={()=>void control('previous')}>Previous</button>
          <button className="button button-primary button-small" onClick={()=>void control(info.state==='playing'?'pause':info.state==='paused'?'resume':'retry')}>{info.state==='playing'?'Pause':info.playback.error?'Retry':'Resume'}</button>
          <button className="button button-secondary button-small" disabled={(info.playback.index??0)+1>=info.playback.total} onClick={()=>void control('next')}>Next</button>
        </>}
        {info.state!=='idle'&&<button className="button button-secondary button-small" onClick={()=>void stop()}>Stop</button>}
      </div>
      <p className="settings-note">Changing speed restarts the current passage. You can also say “next sentence”, “go back”, “speak slower” or “restart reading” in AI command mode.</p>
    </section>}
    <p className="settings-note">Keep what you heard: save the last read-aloud or podcast as an MP3 file, or say <strong>&ldquo;save this podcast&rdquo;</strong> in AI command mode.</p>
    <div className="model-actions"><button type="button" className="button button-secondary button-small" disabled={!info.canSave||saving} onClick={()=>void save()}>{saving?'Saving…':'Save last audio as MP3'}</button><button type="button" className="button button-secondary button-small" onClick={()=>void openFolder()}>Open saved audio folder</button></div>
  </article>;
}
