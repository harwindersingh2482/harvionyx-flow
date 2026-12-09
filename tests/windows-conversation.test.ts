import {describe,it,expect,vi} from 'vitest';
const {cleanForSpeech,splitForSpeech,languageRuns}=require('../electron/spoken-text.cjs');
const {createCommandConversation}=require('../electron/command-conversation.cjs');
const {createFollowUp}=require('../electron/follow-up.cjs');
const {createSpeechService,parseSpeechCommand}=require('../electron/speech-service.cjs');

describe('spoken text',()=>{
  it('removes decoration, including joined emoji, flags, keycaps and modifiers',()=>{
    expect(cleanForSpeech('✅ **Done** 👨‍👩‍👧‍👦 🇮🇳 👍🏽 1️⃣')).toBe('Done');
    expect(splitForSpeech('🎉 → ✅')).toEqual([]);
    expect(cleanForSpeech('Settings ➡️ Privacy → Microphone')).toBe('Settings, then Privacy, then Microphone');
  });
  it('preserves link labels, sentence boundaries, amounts, and comparisons',()=>{
    expect(splitForSpeech('[Get help](https://a.org/b). Next step!')).toEqual(['Get help.','Next step!']);
    expect(cleanForSpeech('₹1,299.50 and 3.5%')).toBe('1299 rupees and 50 paise and 3.5 percent');
    expect(cleanForSpeech('C++ > C#')).toBe('C plus plus greater than C sharp');
    expect(splitForSpeech('Dr. Singh uses v3.14. Next!')).toEqual(['Doctor Singh uses v3.14.','Next!']);
    expect(cleanForSpeech('hello@example.com')).toBe('hello at example dot com');
  });
  it('supports a technical override and literal personal pronunciations',()=>{
    expect(parseSpeechCommand('Read this exactly')).toMatchObject({readingMode:'exact'});
    expect(cleanForSpeech('a_b #4',{readingMode:'exact'})).toBe('a underscore b hash 4');
    expect(cleanForSpeech('Acme.io works',{pronunciations:'Acme.io = Ack me'})).toBe('Ack me works');
    expect(parseSpeechCommand('Explain this aloud')).toEqual({type:'explain'});
  });
  it('switches scripts inside a sentence',()=>{
    expect(languageRuns('आज GitHub खोलें ਜੀ').map((p:any)=>p.language)).toEqual(['hi','en','hi','pa']);
  });
});

describe('safe follow-ups',()=>{
  it('rejects a changed or unknown destination before touching the clipboard',async()=>{
    const {sameDestination,createTextInserter}=require('../electron/text-inserter.cjs');
    const app={process:'editor',title:'Draft',windowId:'1'};
    expect(sameDestination(app,{...app})).toBe(true);
    expect(sameDestination(app,{...app,windowId:'2'})).toBe(false);
    expect(sameDestination(app,null)).toBe(false);
    const availableFormats=vi.fn(),sendPaste=vi.fn();
    const inserter=createTextInserter({clipboard:{availableFormats},sendPaste});
    await expect(inserter.insert('draft',async()=>{throw Error('changed')})).rejects.toThrow('changed');
    expect(availableFormats).not.toHaveBeenCalled();
    expect(sendPaste).not.toHaveBeenCalled();
  });
  it('never opens the microphone on stop, failure, or cancellation during the delay',()=>{
    vi.useFakeTimers();
    try{
      const start=vi.fn(),gate=createFollowUp(start);
      for(const reason of ['cancelled','failed']){gate.arm();gate.ended(reason);vi.runAllTimers();}
      gate.arm();gate.ended('finished');gate.cancel();vi.runAllTimers();
      expect(start).not.toHaveBeenCalled();
      gate.arm();gate.ended('finished');vi.runAllTimers();expect(start).toHaveBeenCalledTimes(1);
    }finally{vi.useRealTimers();}
  });
  it('remembers answers, respects expiry and does not claim a failed write',async()=>{
    let clock=100;
    const copy=vi.fn(),insert=vi.fn(),answer=vi.fn(async()=> 'Full answer '.repeat(75));
    const talk=createCommandConversation({now:()=>clock,copy,insert,answer,understand:async()=> '{"action":"answer"}'});
    const run=(q:string,selected='')=>talk.run(q,{providerId:'p',selected});
    await run('Explain','Original selection');
    await run('Explain the previous selection again');
    expect(answer).toHaveBeenLastCalledWith('p',expect.anything(),expect.objectContaining({selected:'Original selection'}));
    await run('copy that');expect(copy.mock.calls[0][0].length).toBeGreaterThan(300);
    expect(insert).not.toHaveBeenCalled();
    await run('insert that here');expect(insert).toHaveBeenCalledOnce();
    clock+=181000;
    expect((await run('repeat that')).ok).toBe(false);
    expect(talk.latest()).toBe('');
  });
  it('does not write after an unavailable router or remember a proposed write as completed',async()=>{
    const talk=createCommandConversation({pcActions:{run:async()=>({handled:false})},understand:async()=> 'invalid'});
    expect(await talk.run('What time is it?',{providerId:'p'})).toMatchObject({handled:true,ok:false});
    const writer=createCommandConversation({understand:async()=>'{"action":"write"}'});
    expect((await writer.run('Draft an email',{providerId:'p'})).handled).toBe(false);
    expect(writer.turns()).toEqual([]);
    writer.written('Draft an email','The actual draft');
    expect(writer.latest()).toBe('The actual draft');
  });
});

describe('playback',()=>{
  function setup(){
    let emit=(event:any)=>{};
    const player={onEvent:(cb:any)=>{emit=cb},enqueue:vi.fn(),stop:vi.fn(),pause:vi.fn(),resume:vi.fn(),end:vi.fn()};
    const synthesize=vi.fn(async (_text:string)=>({samples:new Float32Array([1]),sampleRate:24000}));
    const service=createSpeechService({player,engine:{synthesize},preferences:async()=>({}),saver:async(parts:any[])=>({count:parts.length})});
    return {player,synthesize,service,emit:(event:any)=>emit(event)};
  }
  it('tracks playback, ignores stale events, and shares synthesis with export',async()=>{
    const {player,synthesize,service,emit}=setup();
    await service.speak({kind:'read',text:'First. Second. Third.'});
    const token=player.enqueue.mock.calls[0][0];
    expect((await service.save()).count).toBe(3);
    expect(synthesize).toHaveBeenCalledTimes(3);
    emit({token,type:'chunk-ended'});expect(service.status().current).toBe('Second.');
    await service.seek('next');emit({token,type:'drained'});
    expect(service.status()).toMatchObject({current:'Third.',status:'playing'});
    await service.seek('restart');expect(service.status().index).toBe(0);
    service.pause();await service.seek('speed',1.2);expect(service.status().status).toBe('paused');
  });
  it('reports an interrupted passage and can retry it',async()=>{
    const {player,synthesize,service,emit}=setup();
    synthesize.mockResolvedValueOnce({samples:new Float32Array([1]),sampleRate:24000}).mockRejectedValueOnce(Error('failed'));
    await service.speak({kind:'read',text:'First. Second.'});
    await vi.waitFor(()=>expect(player.end).toHaveBeenCalled());
    const token=player.enqueue.mock.calls[0][0];
    emit({token,type:'chunk-ended'});emit({token,type:'drained'});
    expect(service.status()).toMatchObject({reason:'failed',current:'Second.'});
    await service.seek('retry');expect(service.status().error).toBe('');
  });
});
