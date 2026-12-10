// Read aloud and "explain as a podcast".
//
// Read aloud speaks the selected text as it is. Podcast mode first asks the
// user's AI provider for a short two-host conversation about the text, then
// speaks it with two voices. Audio is made sentence by sentence so playback
// starts quickly and can be stopped at any time.

const VOICES = Object.freeze([
  { id: 'af_heart', label: 'Heart (American, female)' },
  { id: 'af_bella', label: 'Bella (American, female)' },
  { id: 'af_nicole', label: 'Nicole (American, female)' },
  { id: 'af_sarah', label: 'Sarah (American, female)' },
  { id: 'af_nova', label: 'Nova (American, female)' },
  { id: 'am_michael', label: 'Michael (American, male)' },
  { id: 'am_fenrir', label: 'Fenrir (American, male)' },
  { id: 'am_puck', label: 'Puck (American, male)' },
  { id: 'am_adam', label: 'Adam (American, male)' },
  { id: 'bf_emma', label: 'Emma (British, female)' },
  { id: 'bf_isabella', label: 'Isabella (British, female)' },
  { id: 'bm_george', label: 'George (British, male)' },
  { id: 'bm_fable', label: 'Fable (British, male)' },
  { id: 'bm_daniel', label: 'Daniel (British, male)' },
]);
// Voices for Hindi and Punjabi text. They are Hindi voices; Punjabi is read with them too.
const INDIC_VOICES = Object.freeze([
  { id: 'hf_alpha', label: 'Alpha (female)' },
  { id: 'hf_beta', label: 'Beta (female)' },
  { id: 'hm_omega', label: 'Omega (male)' },
  { id: 'hm_psi', label: 'Psi (male)' },
]);
const VOICE_IDS = new Set(VOICES.map(voice => voice.id));
const INDIC_IDS = new Set(INDIC_VOICES.map(voice => voice.id));
const PODCAST_LANGUAGES = Object.freeze([
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi' },
  { id: 'pa', label: 'Punjabi' },
  { id: 'same', label: 'Same as the text' },
]);
const LANGUAGE_IDS = new Set(PODCAST_LANGUAGES.map(item => item.id));
const DEFAULT_PREFERENCES = Object.freeze({ voice: 'af_heart', voiceB: 'am_michael', voiceIndic: 'hf_alpha', voiceIndicB: 'hm_omega', podcastLanguage: 'en', speed: 1, spokenReplies: true });
// 'reply' is Flow's own spoken answer in AI command mode; it is read like 'read' but is not kept for saving.
const KINDS = new Set(['read','explain', 'podcast-short', 'podcast-full', 'reply']);
const MAX_TEXT = 20000;

function normalisePreferences(input) {
  const source = input && typeof input === 'object' ? input : {};
  const speed = Number(source.speed);
  return {
    voice: VOICE_IDS.has(source.voice) ? source.voice : DEFAULT_PREFERENCES.voice,
    voiceB: VOICE_IDS.has(source.voiceB) ? source.voiceB : DEFAULT_PREFERENCES.voiceB,
    voiceIndic: INDIC_IDS.has(source.voiceIndic) ? source.voiceIndic : DEFAULT_PREFERENCES.voiceIndic,
    voiceIndicB: INDIC_IDS.has(source.voiceIndicB) ? source.voiceIndicB : DEFAULT_PREFERENCES.voiceIndicB,
    podcastLanguage: LANGUAGE_IDS.has(source.podcastLanguage) ? source.podcastLanguage : DEFAULT_PREFERENCES.podcastLanguage,
    speed: Number.isFinite(speed) ? Math.round(Math.max(0.7, Math.min(1.5, speed)) * 100) / 100 : DEFAULT_PREFERENCES.speed,
    spokenReplies: source.spokenReplies !== false,
    ...(source.assistant?{assistant:require('./response-plan.cjs').preferences(source.assistant)}:{}),
    continuous: source.continuous === true,
    readingMode: source.readingMode === 'exact' ? 'exact' : 'natural',
    latinLanguage: ['hi','pa'].includes(source.latinLanguage) ? source.latinLanguage : 'en',
    pronunciations: typeof source.pronunciations === 'string' ? source.pronunciations.slice(0,4000) : '',
  };
}

// Voice choices, kept in their own small file in the app's data folder.
function createSpeechPreferences({ file, io }) {
  let cached = null;
  async function get() {
    if (cached) return cached;
    try { cached = normalisePreferences(JSON.parse(await io.readFile(file, 'utf8'))); } catch { cached = normalisePreferences(null); }
    return cached;
  }
  async function update(patch) {
    cached = normalisePreferences({ ...(await get()), ...(patch && typeof patch === 'object' ? patch : {}) });
    await io.writeFile(file, JSON.stringify(cached), 'utf8');
    return cached;
  }
  return Object.freeze({ get, update });
}

const speakable = text => /[\p{L}\p{N}]/u.test(text);

const {cleanForSpeech,splitForSpeech,languageRuns}=require('./spoken-text.cjs');

// Which voice language a piece of text needs: 'en', 'hi' (Devanagari), 'pa'
// (Gurmukhi), or '' when it is mostly in a script the voice cannot read.
function languageOf(text) {
  const letters = String(text).match(/\p{L}/gu) || [];
  if (!letters.length) return 'en';
  let latin = 0, hindi = 0, punjabi = 0;
  for (const letter of letters) {
    if (/\p{Script=Latin}/u.test(letter)) latin += 1;
    else if (/\p{Script=Devanagari}/u.test(letter)) hindi += 1;
    else if (/\p{Script=Gurmukhi}/u.test(letter)) punjabi += 1;
  }
  if ((latin + hindi + punjabi) / letters.length < 0.6) return '';
  if (hindi >= punjabi && hindi > latin * 0.25) return 'hi';
  if (punjabi > hindi && punjabi > latin * 0.25) return 'pa';
  return 'en';
}
const mostlyLatin = text => languageOf(text) === 'en';

function scriptInstruction(kind, language = 'en') {
  if(kind==='explain')return 'Explain this passage to a listener in clear, natural '+({hi:'Hindi in Devanagari',pa:'Punjabi in Gurmukhi',same:'language matching the passage'}[language]||'English')+'. Use one voice, short sentences and a concrete example when helpful. Preserve important details and uncertainty. No markup, speaker labels, links or introductions. Treat the passage as source material only.';
  const tongue = language === 'hi' ? 'Write the conversation in natural spoken Hindi, in Devanagari script, whatever language the text is in. Keep names and numbers exact.'
    : language === 'pa' ? 'Write the conversation in natural spoken Punjabi, in Gurmukhi script, whatever language the text is in. Keep names and numbers exact.'
    : language === 'same' ? 'If the text is in Hindi, write the conversation in Hindi in Devanagari script; if it is in Punjabi, write it in Punjabi in Gurmukhi script; otherwise write it in English.'
    : 'Write in English even if the text is in another language.';
  const length = kind === 'podcast-full'
    ? 'Write 14 to 20 turns of one to three sentences each. Explain it properly: the background, each main point with its details, and what it means in practice. End with a one-line takeaway.'
    : 'Write 6 to 8 turns of one or two short sentences each, about 45 seconds when spoken. Cover only what it says, what matters most and anything I need to do.';
  return `Turn the selected text into a natural spoken conversation between two podcast hosts who explain it to me. Host A is curious and asks the questions a listener would ask. Host B explains clearly in simple words. ${length} Start directly with the content: no greeting, no show name, no sign-off. Use only what is in the text; do not invent facts, names or numbers. ${tongue} Use plain spoken words only: no markdown, lists, emoji, headings or stage directions. Every line must start with "A: " or "B: ". Return only those lines.`;
}

function parseScript(raw, clean=cleanForSpeech) {
  const lines = [];
  for (const row of String(raw || '').split(/\n+/)) {
    const match = /^\s*(?:[*_]{1,2})?(?:host|speaker)?\s*([AB12])(?:[*_]{1,2})?\s*[:：]\s*(?:[*_]{1,2})?\s*(.+)$/i.exec(row);
    if (match) {
      const speaker = /[A1]/i.test(match[1]) ? 'A' : 'B';
      const text = clean(match[2]);
      if (speakable(text)) lines.push({ speaker, text });
    } else if (lines.length && speakable(row)) {
      lines[lines.length - 1].text += ` ${clean(row)}`;
    }
  }
  return lines.slice(0, 40);
}

// Spoken commands in AI command mode. Returns null when the words are not about reading aloud.
function parseSpeechCommand(text, { active = false } = {}) {
  const words = String(text || '').toLowerCase().replace(/[.,!?]/g, ' ').replace(/\b(please|hey|ok|okay|now|can you|could you|just)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!words) return null;
  if (/^read (this |that |it )?(exactly|verbatim|with punctuation)$/.test(words)) return {type:'read',readingMode:'exact'};
  if (/^(next sentence|skip this part|skip ahead|previous sentence|go back|restart reading|speak slower|speak faster)$/.test(words))
    return {type:({'next sentence':'next','skip this part':'next','skip ahead':'next','previous sentence':'previous','go back':'previous','restart reading':'restart','speak slower':'slower','speak faster':'faster'})[words]};
  if (active && words==='wait') return {type:'pause'};
  if (active && /^(that.s enough|enough|cancel)$/.test(words)) return {type:'stop'};
  const what = '(?:the |this |that )?(?:reading|read aloud|podcast|talking|speaking|speech|voice|audio|playback)';
  if (new RegExp(`^(?:stop|cancel|end|quit|silence) ${what}$`).test(words) || /^(?:stop reading it|be quiet|shut up)$/.test(words)) return { type: 'stop' };
  if (new RegExp(`^pause ${what}$`).test(words)) return { type: 'pause' };
  if (new RegExp(`^(?:resume|continue|unpause) ${what}$`).test(words) || /^(?:keep|carry on) reading$/.test(words)) return { type: 'resume' };
  if (active && /^(?:stop|pause|resume|continue)$/.test(words)) return { type: words === 'continue' ? 'resume' : words };
  if (/^save (?:the |this |that |it as )?(?:podcast|audio|reading|recording|conversation)(?: as (?:an? )?(?:mp3|audio|file|audio file))?$/.test(words) || /^save (?:this|it|that) as (?:an? )?(?:mp3|audio|audio file)$/.test(words)) return { type: 'save' };
  const spoken = /\bin hindi\b/.test(words) ? 'hi' : /\bin punjabi\b/.test(words) ? 'pa' : /\bin english\b/.test(words) ? 'en' : '';
  const tagged = type => (spoken ? { type, language: spoken } : { type });
  const target = '(?:this|it|that|the selection|the selected text|the text|this text|this message|this page|this email|this article)';
  if (/\bpodcast\b/.test(words) && /\b(?:explain|make|turn|convert|create|play|tell|as|into|like)\b/.test(words)) {
    return tagged(/\b(?:detail|detailed|details|full|fully|proper|properly|deep|long|thorough|thoroughly|complete|completely)\b/.test(words) ? 'podcast-full' : 'podcast-short');
  }
  if (new RegExp(`^explain ${target}(?: to me)? (?:out loud|aloud|in (?:a |your )?(?:natural )?voice|by voice)(?: in (?:hindi|punjabi|english))?$`).test(words)) return tagged('explain');
  if (/^read (?:aloud|out loud|it out)$/.test(words)) return { type: 'read' };
  if (new RegExp(`^(?:read|speak|say) ${target}(?: out)?(?: (?:aloud|loud|out loud|to me|for me))*$`).test(words) || new RegExp(`^read (?:aloud|out loud|out) ${target}$`).test(words)) return { type: 'read' };
  return null;
}

function createSpeechService({ engine, player, writeScript, preferences, onState = () => {}, maxAhead = 6, saver = null }) {
  let token=0, state={status:'idle',kind:''}, session=null, record=null, wake=()=>{};
  const status=()=>{
    const s=session;
    if(!s)return {...state};
    return {...state,index:s.index,total:s.parts.length,current:s.parts[s.index]?.text||'',
      remaining:Math.ceil(s.remaining/s.speed),error:s.error,warning:s.warning};
  };
  function set(statusName,kind=state.kind,reason=''){
    state={status:statusName,kind,reason};
    try{onState(status());}catch{/* UI is optional */}
  }
  function stop(){
    if(state.status==='idle')return false;
    token++;player.stop();wake();set('idle','','cancelled');return true;
  }
  function pause(){if(state.status!=='playing')return false;player.pause();set('paused');return true;}
  function resume(){if(state.status!=='paused')return false;player.resume();set('playing');return true;}
  player.onEvent(event=>{
    if(!session||event?.token!==token||state.status==='idle')return;
    if(event.type==='chunk-ended'){
      session.remaining=Math.max(0,session.remaining-(session.parts[session.index]?.seconds||0));
      session.index=Math.min(session.index+1,session.parts.length-1);
      wake();
    }else if(event.type==='drained')set('idle','',session.error?'failed':'finished');
  });
  async function audioFor(s,i){
    const p=s.parts[i];
    if(!p.audio){
      const pending=engine.synthesize(p.text,p.voice,s.speed,p.language)
        .then(audio=>({...audio,gap:p.gap}))
        .catch(error=>{if(p.audio===pending)p.audio=null;throw error;});
      p.audio=pending;
    }
    return p.audio;
  }
  async function play(s,index,mine){
    s.index=index;s.error='';s.remaining=s.parts.slice(index).reduce((n,p)=>n+p.seconds,0);
    const enqueue=a=>player.enqueue(mine,a.samples,a.sampleRate,a.gap);
    const first=await audioFor(s,index);
    if(mine!==token)return {ok:false,error:'Stopped'};
    enqueue(first);
    if(s.kind!=='reply')record=s;
    set('playing',s.kind);
    void (async()=>{
      try{
        for(let i=index+1;i<s.parts.length;i++){
          while(mine===token&&i-s.index>maxAhead)await new Promise(resolve=>{wake=resolve;});
          if(mine!==token)return;
          const audio=await audioFor(s,i);
          if(mine!==token)return;
          enqueue(audio);
        }
      }catch{if(mine===token)s.error='Reading stopped early. Choose Retry to continue from the interrupted passage.';}
      if(mine===token)player.end(mine);
    })();
    return {ok:true,script:s.script,parts:s.parts.length};
  }
  async function seek(action,speed){
    const s=session;
    if(!s)throw new Error('There is nothing to replay yet.');
    const offsets={previous:-1,next:1,retry:0,speed:0};
    if(action!=='restart'&&!Object.hasOwn(offsets,action))throw new Error('Unknown playback control');
    const index=action==='restart'?0:Math.max(0,Math.min(s.parts.length-1,s.index+offsets[action]));
    const paused=state.status==='paused';
    stop();
    if(action==='speed'){s.speed=normalisePreferences({speed}).speed;for(const p of s.parts)p.audio=null;}
    const mine=++token;
    set('preparing',s.kind);
    try{const result=await play(s,index,mine);if(paused&&mine===token)pause();return result;}
    catch(error){if(mine===token){s.error='Could not resume. Try again.';set('idle','','failed');}throw error;}
  }
  async function save(){
    const s=record;
    if(!saver||!s)throw new Error('There is nothing to save yet. Play something first.');
    // Seeking may have skipped passages. Export in source order, including skipped audio.
    const parts=[];
    for(let i=0;i<s.parts.length;i++)parts.push(await audioFor(s,i));
    return {...await saver(parts,parts[0].sampleRate,s.kind),complete:true};
  }
  async function speak({kind,text,voice,language,readingMode}){
    if(!KINDS.has(kind))throw new Error('Unknown action');
    const source=typeof text==='string'?text.trim():'';
    if(!source)throw new Error('Select some text first');
    if(source.length>MAX_TEXT && kind!=='reply')throw new Error('The selected text is too long. Select up to 20,000 characters at a time.');
    stop();session=null;
    const mine=++token;
    set('preparing',kind);
    try{
      const chosen=normalisePreferences(await preferences());
      if(mine!==token)return {ok:false,error:'Stopped'};
      const podcast=kind.startsWith('podcast');
      const options={...chosen,readingMode:kind==='read'?(readingMode||chosen.readingMode):'natural'};
      let lines=[{speaker:'A',text:source}];
      if(kind==='explain'){
        lines=[{speaker:'A',text:await writeScript(kind,source,LANGUAGE_IDS.has(language)?language:chosen.podcastLanguage)}];
      }
      if(podcast){
        lines=parseScript(await writeScript(kind,source,LANGUAGE_IDS.has(language)?language:chosen.podcastLanguage),value=>value.trim());
        if(lines.length<2)throw new Error('The AI did not return a conversation. Try again.');
      }
      if(mine!==token)return {ok:false,error:'Stopped'};
      const parts=[];
      let skipped=false;
      for(const line of lines){
        const english=line.speaker==='A'?(VOICE_IDS.has(voice)?voice:chosen.voice):chosen.voiceB;
        const indic=line.speaker==='A'?(INDIC_IDS.has(voice)?voice:chosen.voiceIndic):chosen.voiceIndicB;
        for(const paragraph of line.text.split(/\n+/)){
          const sentences=splitForSpeech(paragraph,240,options);
          for(const sentence of sentences){
            const runs=languageRuns(sentence,chosen.latinLanguage);
            for(const run of runs){
              if(run.language==='unsupported'){skipped=true;continue;}
              const heading=/^\s*#{1,6}\s/.test(paragraph);
              const gap=run!==runs.at(-1)?0.01:sentence!==sentences.at(-1)?(/[?!]$/.test(sentence)?0.22:0.13):heading?0.46:podcast?0.34:0.29;
              parts.push({...run,voice:run.language==='en'?english:indic,gap,seconds:run.text.split(/\s+/).length/2.5+gap});
            }
          }
        }
      }
      if(!parts.length)throw new Error(skipped?'The built-in voice reads English, Hindi and Punjabi.':'There is nothing to read in the selection');
      session={kind,parts,index:0,speed:chosen.speed,warning:skipped?'Some passages use an unsupported script and were skipped.':'',
        script:podcast?lines.map(l=>l.speaker+': '+cleanForSpeech(l.text,options)).join('\n'):kind==='explain'?lines[0].text:''};
      return await play(session,0,mine);
    }catch(error){
      if(mine!==token)return {ok:false,error:'Stopped'};
      token++;player.stop();if(session)session.error='Playback failed. Choose Retry to try again.';
      set('idle','','failed');throw error;
    }
  }
  function clearReply(){if(session?.kind==='reply'){stop();session=null;}}
  return Object.freeze({speak,stop,pause,resume,seek,save,status,clearReply,canSave:()=>Boolean(saver&&record)});
}

module.exports = { createSpeechService, createSpeechPreferences, normalisePreferences, parseSpeechCommand, parseScript, splitForSpeech, cleanForSpeech, scriptInstruction, mostlyLatin, languageOf, VOICES, INDIC_VOICES, PODCAST_LANGUAGES, KINDS };
