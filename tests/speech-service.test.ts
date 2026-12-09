import {describe,expect,it} from 'vitest';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const {createSpeechService,createSpeechPreferences,normalisePreferences,parseSpeechCommand,parseScript,splitForSpeech,cleanForSpeech,scriptInstruction,mostlyLatin,languageOf}=require('../electron/speech-service.cjs');
const {createSpeechEngine}=require('../electron/speech-engine.cjs');

type Event={type:string;token:number};
function fakes(script='A: What is this about?\nB: It is about a delivery. It arrives on Friday.'){
  const spoken:{text:string;voice:string;speed:number;language?:string}[]=[];
  const queued:{token:number;gap:number}[]=[];
  const calls:string[]=[];
  let listener:(event:Event)=>void=()=>{};
  const engine={synthesize:async(text:string,voice:string,speed:number,language?:string)=>{spoken.push({text,voice,speed,language});return{samples:new Float32Array(10),sampleRate:24000}}};
  const player={onEvent:(fn:(event:Event)=>void)=>{listener=fn},enqueue:(token:number,_samples:Float32Array,_rate:number,gap:number)=>{queued.push({token,gap})},end:(token:number)=>{calls.push(`end:${token}`)},stop:()=>{calls.push('stop')},pause:()=>{calls.push('pause')},resume:()=>{calls.push('resume')}};
  const states:string[]=[];
  const asked:{kind:string;text:string;language?:string}[]=[];
  const saved:{parts:number;kind:string}[]=[];
  const service=createSpeechService({engine,player,preferences:async()=>({voice:'bf_emma',voiceB:'bm_george',speed:1.1}),writeScript:async(kind:string,text:string,language:string)=>{asked.push({kind,text,language});return script},saver:async(parts:unknown[],_rate:number,kind:string)=>{saved.push({parts:parts.length,kind});return{file:'C:/music/x.mp3',name:'x.mp3'}},onState:(state:{status:string})=>states.push(state.status),maxAhead:2});
  return{service,spoken,queued,calls,states,asked,saved,emit:(event:Event)=>listener(event)};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,10));

describe('spoken commands',()=>{
  it('recognises read aloud, podcast and player commands',()=>{
    expect(parseSpeechCommand('Read this aloud.')).toEqual({type:'read'});
    expect(parseSpeechCommand('please read it out loud')).toEqual({type:'read'});
    expect(parseSpeechCommand('Explain this as a podcast')).toEqual({type:'podcast-short'});
    expect(parseSpeechCommand('Explain this properly as a podcast')).toEqual({type:'podcast-full'});
    expect(parseSpeechCommand('turn this into a detailed podcast')).toEqual({type:'podcast-full'});
    expect(parseSpeechCommand('Stop reading')).toEqual({type:'stop'});
    expect(parseSpeechCommand('pause the podcast')).toEqual({type:'pause'});
    expect(parseSpeechCommand('resume reading')).toEqual({type:'resume'});
  });
  it('leaves other commands alone',()=>{
    for(const text of ['open chrome','read my emails and reply','make this shorter','stop','search for podcast apps','open spotify'])expect(parseSpeechCommand(text)).toBeNull();
    expect(parseSpeechCommand('stop',{active:true})).toEqual({type:'stop'});
    expect(parseSpeechCommand('continue',{active:true})).toEqual({type:'resume'});
  });
});

describe('text preparation',()=>{
  it('removes markup and links',()=>{
    expect(cleanForSpeech('## Title\n- **Bold** point https://example.com/x?y=1 done')).toBe('Title\nBold point link done');
  });
  it('splits into short pieces with a quick first sentence',()=>{
    const pieces=splitForSpeech('Hello there. This is the second sentence. And a third one! '+'word '.repeat(120));
    expect(pieces[0]).toBe('Hello there.');
    expect(pieces.every((piece:string)=>piece.length<=240)).toBe(true);
    expect(pieces.join(' ')).toContain('And a third one!');
    expect(splitForSpeech('... --- !!!')).toEqual([]);
  });
  it('reads a two-host script in several formats',()=>{
    expect(parseScript('A: Hi.\n**B:** Hello *there*.\nHost A: More?\nand a wrapped line\nNonsense before')).toEqual([{speaker:'A',text:'Hi.'},{speaker:'B',text:'Hello there.'},{speaker:'A',text:'More? and a wrapped line Nonsense before'}]);
    expect(parseScript('Here is your podcast!')).toEqual([]);
  });
  it('knows which text the English voice can read',()=>{
    expect(mostlyLatin('Bonjour, ça va?')).toBe(true);
    expect(mostlyLatin('ਸਤ ਸ੍ਰੀ ਅਕਾਲ ਜੀ, ਕੀ ਹਾਲ ਹੈ')).toBe(false);
    expect(mostlyLatin('12345')).toBe(true);
  });
  it('asks for a longer script in full mode',()=>{
    expect(scriptInstruction('podcast-short')).toMatch(/6 to 8 turns/);
    expect(scriptInstruction('podcast-full')).toMatch(/14 to 20 turns/);
    expect(scriptInstruction('podcast-full')).toMatch(/do not invent/);
  });
});

describe('voice preferences',()=>{
  it('keeps only known voices and a sane speed',()=>{
    expect(normalisePreferences({voice:'nope',voiceB:'bm_george',speed:9})).toEqual({voice:'af_heart',voiceB:'bm_george',voiceIndic:'hf_alpha',voiceIndicB:'hm_omega',podcastLanguage:'en',speed:1.5,spokenReplies:true,continuous:false,readingMode:'natural',latinLanguage:'en',pronunciations:''});
    expect(normalisePreferences({voiceIndic:'hm_psi',voiceIndicB:'af_heart',podcastLanguage:'pa'})).toMatchObject({voiceIndic:'hm_psi',voiceIndicB:'hm_omega',podcastLanguage:'pa'});
    expect(normalisePreferences(null)).toEqual({voice:'af_heart',voiceB:'am_michael',voiceIndic:'hf_alpha',voiceIndicB:'hm_omega',podcastLanguage:'en',speed:1,spokenReplies:true,continuous:false,readingMode:'natural',latinLanguage:'en',pronunciations:''});expect(normalisePreferences({spokenReplies:false}).spokenReplies).toBe(false);
  });
  it('saves changes to its file',async()=>{
    const files=new Map<string,string>();
    const io={readFile:async(file:string)=>{if(!files.has(file))throw new Error('missing');return files.get(file)},writeFile:async(file:string,text:string)=>{files.set(file,text)}};
    const store=createSpeechPreferences({file:'speech.json',io});
    expect((await store.get()).voice).toBe('af_heart');
    await store.update({voice:'bf_emma',speed:1.2});
    expect(JSON.parse(files.get('speech.json')||'')).toEqual({voice:'bf_emma',voiceB:'am_michael',voiceIndic:'hf_alpha',voiceIndicB:'hm_omega',podcastLanguage:'en',speed:1.2,spokenReplies:true,continuous:false,readingMode:'natural',latinLanguage:'en',pronunciations:''});
    expect(await createSpeechPreferences({file:'speech.json',io}).get()).toEqual({voice:'bf_emma',voiceB:'am_michael',voiceIndic:'hf_alpha',voiceIndicB:'hm_omega',podcastLanguage:'en',speed:1.2,spokenReplies:true,continuous:false,readingMode:'natural',latinLanguage:'en',pronunciations:''});
  });
});

describe('speech service',()=>{
  it('reads text aloud piece by piece in the chosen voice',async()=>{
    const {service,spoken,queued,calls,states,asked,emit}=fakes();
    const result=await service.speak({kind:'read',text:'First sentence. Second sentence. Third sentence.'});
    await settle();
    expect(result).toMatchObject({ok:true,script:''});
    expect(asked).toHaveLength(0);
    expect(spoken.map(item=>item.text).join(' ')).toBe('First sentence. Second sentence. Third sentence.');
    expect(spoken.every(item=>item.voice==='bf_emma'&&item.speed===1.1)).toBe(true);
    expect(queued.length).toBe(spoken.length);
    expect(calls.at(-1)).toBe(`end:${queued[0].token}`);
    expect(service.status().status).toBe('playing');
    emit({type:'drained',token:queued[0].token});
    expect(service.status().status).toBe('idle');
    expect(states).toEqual(['preparing','playing','idle']);
  });

  it('turns text into a two-voice conversation',async()=>{
    const {service,spoken,asked}=fakes();
    const result=await service.speak({kind:'podcast-short',text:'Your parcel arrives Friday.'});
    await settle();
    expect(asked).toEqual([{kind:'podcast-short',text:'Your parcel arrives Friday.',language:'en'}]);
    expect(result.script).toBe('A: What is this about?\nB: It is about a delivery. It arrives on Friday.');
    expect(spoken[0]).toMatchObject({text:'What is this about?',voice:'bf_emma'});
    expect(spoken.slice(1).every(item=>item.voice==='bm_george')).toBe(true);
  });

  it('reads Hindi and Punjabi with the Hindi voices and refuses scripts it cannot speak',async()=>{
    const {service,spoken}=fakes();
    await service.speak({kind:'read',text:'ਸਤ ਸ੍ਰੀ ਅਕਾਲ ਜੀ, ਕੀ ਹਾਲ ਹੈ'});
    expect(spoken[0]).toMatchObject({voice:'hf_alpha',language:'pa'});
    await service.speak({kind:'read',text:'नमस्ते, आप कैसे हैं?'});
    expect(spoken.at(-1)).toMatchObject({voice:'hf_alpha',language:'hi'});
    await expect(service.speak({kind:'read',text:'こんにちは、お元気ですか'})).rejects.toThrow(/English, Hindi and Punjabi/);
    expect(service.status().status).toBe('idle');
  });

  it('speaks a mixed conversation with a voice for each language and passes the podcast language on',async()=>{
    const {service,spoken,asked}=fakes('A: यह किस बारे में है?\nB: It is about a delivery.');
    await service.speak({kind:'podcast-short',text:'Your parcel arrives Friday.',language:'hi'});
    await settle();
    expect(asked[0].language).toBe('hi');
    expect(spoken[0]).toMatchObject({voice:'hf_alpha',language:'hi'});
    expect(spoken[1]).toMatchObject({voice:'bm_george',language:'en'});
  });

  it('saves the latest audio and says so when nothing was played',async()=>{
    const {service,saved,spoken}=fakes();
    expect(service.canSave()).toBe(false);
    await expect(service.save()).rejects.toThrow(/nothing to save/);
    await service.speak({kind:'read',text:'First sentence. Second sentence. Third sentence.'});
    const result=await service.save();
    expect(result).toMatchObject({name:'x.mp3',complete:true});
    expect(saved).toEqual([{parts:spoken.length,kind:'read'}]);
    expect(service.canSave()).toBe(true);
  });

  it('understands save and language in spoken commands',()=>{
    expect(parseSpeechCommand('save this podcast')).toEqual({type:'save'});
    expect(parseSpeechCommand('Save the audio as mp3.')).toEqual({type:'save'});
    expect(parseSpeechCommand('explain this as a podcast in Hindi')).toEqual({type:'podcast-short',language:'hi'});
    expect(parseSpeechCommand('make a detailed podcast in punjabi')).toEqual({type:'podcast-full',language:'pa'});
    expect(languageOf('Hello there')).toBe('en');
    expect(languageOf('नमस्ते')).toBe('hi');
    expect(languageOf('ਸਤ ਸ੍ਰੀ ਅਕਾਲ')).toBe('pa');
    expect(scriptInstruction('podcast-short','hi')).toMatch(/Hindi/);
  });

  it('rejects empty, huge and unknown requests and bad scripts',async()=>{
    const {service}=fakes('Sorry, I cannot do that.');
    await expect(service.speak({kind:'read',text:'   '})).rejects.toThrow('Select some text first');
    await expect(service.speak({kind:'read',text:'a'.repeat(20001)})).rejects.toThrow(/too long/);
    await expect(service.speak({kind:'sing',text:'la'})).rejects.toThrow('Unknown action');
    await expect(service.speak({kind:'podcast-full',text:'Some text.'})).rejects.toThrow(/did not return a conversation/);
    expect(service.status().status).toBe('idle');
  });

  it('pauses, resumes and stops, and ignores events from an old run',async()=>{
    const {service,queued,calls,emit}=fakes();
    expect(service.stop()).toBe(false);
    await service.speak({kind:'read',text:'One. Two.'});
    await settle();
    const old=queued[0].token;
    expect(service.pause()).toBe(true);
    expect(service.status().status).toBe('paused');
    expect(service.pause()).toBe(false);
    expect(service.resume()).toBe(true);
    expect(service.stop()).toBe(true);
    expect(calls).toContain('pause');
    expect(calls).toContain('resume');
    expect(calls.at(-1)).toBe('stop');
    await service.speak({kind:'read',text:'Again.'});
    emit({type:'drained',token:old});
    expect(service.status().status).toBe('playing');
  });

  it('does not make audio far ahead of what has been played',async()=>{
    const {service,spoken,queued,emit}=fakes();
    await service.speak({kind:'read',text:Array.from({length:12},(_,index)=>`${'word '.repeat(40)}number ${index}.`).join(' ')});
    await settle();
    const before=spoken.length;
    expect(before).toBeLessThan(12);
    emit({type:'chunk-ended',token:queued[0].token});
    await settle();
    expect(spoken.length).toBe(before+1);
  });
});

describe('speech engine',()=>{
  function worker(){
    const posted:Record<string,unknown>[]=[];
    let onMessage:(message:unknown)=>void=()=>{};
    let onExit:()=>void=()=>{};
    let killed=false;
    const spawn=()=>({post:(message:Record<string,unknown>)=>{posted.push(message)},onMessage:(fn:(message:unknown)=>void)=>{onMessage=fn},onExit:(fn:()=>void)=>{onExit=fn},kill:()=>{killed=true}});
    return{spawn,posted,reply:(message:unknown)=>onMessage(message),exit:()=>onExit(),wasKilled:()=>killed};
  }
  it('loads the voice once, reports progress and returns audio',async()=>{
    const fake=worker();
    const seen:number[]=[];
    const engine=createSpeechEngine({spawn:fake.spawn,exists:()=>false,cacheDir:'C:/voices',modelFile:'model.onnx',onProgress:(value:number)=>seen.push(value)});
    expect(engine.status()).toEqual({downloaded:false,loading:false,loaded:false,percent:0});
    const audio=engine.synthesize('Hello.','af_heart',1);
    expect(fake.posted[0]).toMatchObject({type:'load',cacheDir:'C:/voices'});
    expect(engine.status().loading).toBe(true);
    fake.reply({type:'progress',percent:42});
    expect(seen).toEqual([42]);
    fake.reply({type:'done',id:fake.posted[0].id});
    await settle();
    expect(fake.posted[1]).toMatchObject({type:'speak',text:'Hello.',voice:'af_heart',speed:1});
    fake.reply({type:'done',id:fake.posted[1].id,samples:new Float32Array([0.1,0.2]),sampleRate:24000});
    expect((await audio).samples.length).toBe(2);
    expect(engine.status()).toMatchObject({loaded:true,loading:false,percent:100});
    void engine.synthesize('Again.','af_heart',1);
    await settle();
    expect(fake.posted.filter(message=>message.type==='load')).toHaveLength(1);
  });
  it('fails cleanly when the worker reports an error or dies',async()=>{
    const fake=worker();
    const engine=createSpeechEngine({spawn:fake.spawn,exists:()=>true,cacheDir:'x',modelFile:'m'});
    const first=engine.load();
    fake.reply({type:'failed',id:fake.posted[0].id,message:'No internet'});
    await expect(first).rejects.toThrow('No internet');
    const second=engine.load();
    fake.exit();
    await expect(second).rejects.toThrow(/stopped/);
    engine.dispose();
  });
});
