import {describe,it,expect,vi} from 'vitest';
const {createCommandConversation}=require('../electron/command-conversation.cjs');
const {parsePlan,preferences,delivery}=require('../electron/response-plan.cjs');
const {sameDestination}=require('../electron/text-inserter.cjs');
const editable={field:'editable',selection:'empty',category:'email',style:'formal',title:'PRIVATE WINDOW',fieldId:'PRIVATE ID'};
const readonly={...editable,field:'readonly',selection:'selected'};
const plan=(...steps:object[])=>({action:'plan',steps});
function setup(replies:object[],prefs:object={}){
  const understand=vi.fn(async(_id:string,_messages:any[])=>JSON.stringify(replies.shift()));
  const compose=vi.fn(async(_id:string,_prompt:string,_options:any)=>'Generated');
  const say=vi.fn(async(_value:string)=>{}),insert=vi.fn(async(..._args:any[])=>{}),copy=vi.fn(),show=vi.fn(),learn=vi.fn(),listen=vi.fn();
  const talk=createCommandConversation({understand,compose,say,insert,copy,show,learn,listen,preferences:async()=>prefs,
    voiceReady:async()=>true,pcActions:{run:async()=>({handled:false})},menu:{menu:async()=>[]}});
  const run=(text:string,selected='',target:any=editable,providerId='p')=>talk.run(text,{selected,target,providerId});
  return {talk,run,understand,compose,say,insert,copy,show,learn,listen};
}

describe('context-aware English commands',()=>{
  it('speaks a brief without writing even in an editor, preserving format and privacy',async()=>{
    const h=setup([plan({task:'answer',source:'selection',instruction:'Exactly two sentences'})]);
    await h.run('Could you give me a brief in two sentences?','A long letter');
    expect(h.compose.mock.calls[0][1]).toContain('Exactly two sentences');
    expect(h.compose.mock.calls[0][2].selected).toBe('A long letter');
    expect(h.say).toHaveBeenCalledWith('Generated');
    expect(h.insert).not.toHaveBeenCalled();
    const prompt=JSON.stringify(h.understand.mock.calls[0][1]);
    expect(prompt).toContain('editable');expect(prompt).not.toContain('PRIVATE');
  });
  it('inserts new writing only in an appropriate destination',async()=>{
    const step=plan({task:'draft',instruction:'Write an email'});
    const h=setup([step,step,step]);
    await h.run('Compose an email');
    await h.run('Compose an email','',null);
    await h.run('Reply','Incoming message',readonly);
    expect(h.insert).toHaveBeenCalledTimes(1);
    expect(h.insert).toHaveBeenCalledWith('Generated',editable,'');
    expect(h.talk.latest()).toBe('Generated');
  });
  it('only replaces the original editable selection for an edit',async()=>{
    const step=plan({task:'edit',source:'selection'});
    const h=setup([step,step]);
    await h.run('Make this friendlier','Original',{...editable,selection:'selected'});
    await h.run('Make this friendlier','Original',readonly);
    expect(h.insert).toHaveBeenCalledTimes(1);
    expect(h.insert.mock.calls[0][2]).toBe('Original');
    expect(sameDestination({...editable,process:'app'},{...editable,process:'app',fieldId:'different'})).toBe(false);
  });
  it('retains a draft when verification fails',async()=>{
    const h=setup([plan({task:'draft'})]);
    h.insert.mockRejectedValueOnce(Error('focus changed'));
    const result=await h.run('Draft a note');
    expect(result.message).toContain('could not verify');
    expect(h.talk.latest()).toBe('Generated');
  });
  it('explains, drafts and revises, preserving the original and latest draft independently',async()=>{
    const h=setup([
      plan({task:'answer',source:'selection'},{task:'draft',source:'selection',output:'show'}),
      plan({task:'edit',source:'draft',output:'show'}),
      plan({task:'answer',source:'passage'}),
      plan({task:'reuse',source:'draft',output:'insert'})
    ]);
    h.compose.mockResolvedValueOnce('Explanation').mockResolvedValueOnce('Reply').mockResolvedValueOnce('Short reply');
    await h.run('Explain and prepare a reply','Original email',readonly);
    expect(h.say).toHaveBeenCalledWith('Explanation');
    expect(h.talk.latest()).toContain('Reply');
    await h.run('Shorten the draft');
    expect(h.compose.mock.calls[2][2].selected).toBe('Reply');
    await h.run('What did they originally say?');
    expect(h.compose.mock.calls[3][2].selected).toBe('Original email');
    await h.run('Put the shorter reply here');
    expect(h.insert).toHaveBeenCalledWith('Short reply',editable,'');
  });
  it('asks about delivery and reuses the result without regenerating it',async()=>{
    const h=setup([plan({task:'answer'}),plan({task:'reuse',source:'answer',output:'speak',explicit:true})],{answers:'ask',learn:true});
    expect((await h.run('Give me a brief')).type).toBe('ask');
    expect(h.listen).toHaveBeenCalled();
    await h.run('Just tell me');
    expect(h.compose).toHaveBeenCalledTimes(1);
    expect(h.say).toHaveBeenLastCalledWith('Generated');
    expect(h.learn).toHaveBeenCalledWith('email','speak');
  });
  it('delivers a pending edit only against the original field and selection',async()=>{
    const h=setup([plan({task:'edit',source:'selection'}),{action:'deliver',output:'replace'}],{writing:'ask'});
    const original={...editable,selection:'selected'};
    await h.run('Shorten this','Original',original);
    expect(h.insert).not.toHaveBeenCalled();
    await h.run('Replace the original please','',null);
    expect(h.compose).toHaveBeenCalledTimes(1);
    expect(h.insert).toHaveBeenCalledWith('Generated',original,'Original');
  });
  it('keeps the original available after direct reading and isolates providers',async()=>{
    const h=setup([plan({task:'answer',source:'passage'}),plan({task:'reuse',source:'answer'})]);
    h.talk.rememberPassage('Original article','p');
    await h.run('Give me the main point');
    expect(h.compose.mock.calls[0][2].selected).toBe('Original article');
    expect((await h.run('Repeat it','',null,'other')).type).toBe('ask');
    expect(h.talk.latest()).toBe('');
  });
  it('never learns permission to paste and honors quiet preferences',async()=>{
    const prefs=preferences({learn:true,learned:{email:'show',other:'insert'}});
    expect(prefs.learned).toEqual({email:'show'});
    const h=setup([plan({task:'answer'})],prefs);
    await h.run('What does it mean?');
    expect(h.say).not.toHaveBeenCalled();
    expect(h.learn).not.toHaveBeenCalled();
    expect(delivery({task:'draft',output:'auto'},{field:'readonly'},prefs)).toBe('show');
  });
  it('rejects unsafe and malformed plans and blocks password contexts before contacting AI',async()=>{
    expect(parsePlan([{task:'shell'}])).toBeNull();
    expect(parsePlan([{task:'draft',output:'send'}])).toBeNull();
    expect(parsePlan([{task:'reuse',source:'previous'}])).toBeNull();
    const h=setup([]);
    expect((await h.run('Read it','secret',{field:'sensitive'})).ok).toBe(false);
    expect(h.understand).not.toHaveBeenCalled();
  });
  it('does not commit a partial plan or a result cleared during generation',async()=>{
    const h=setup([plan({task:'answer'},{task:'draft'}),plan({task:'draft'})]);
    h.compose.mockResolvedValueOnce('First').mockRejectedValueOnce(Error('offline'));
    expect((await h.run('Explain and write')).ok).toBe(false);
    h.compose.mockImplementationOnce(async()=>{h.talk.forget();return 'Late answer';});
    await h.run('Write this');
    expect(h.insert).not.toHaveBeenCalled();
    expect(h.talk.latest()).toBe('');
  });
});

it('routes through the real provider adapter and rewrite prompts with a simulated HTTP transport',async()=>{
  const {createLanguageTools}=require('../electron/response-plan.cjs');
  const {createRewriteService}=require('../electron/rewrite-service.cjs');
  const requests:any[]=[];
  const responses=[
    JSON.stringify(plan({task:'answer',source:'selection',instruction:'Use one sentence'},
      {task:'draft',source:'selection',instruction:'Decline politely',output:'show'})),
    'They want to meet on Tuesday.',
    'Thank you for asking. Unfortunately I cannot make Tuesday.'
  ];
  const service=createRewriteService({
    providers:{list:async()=>[{id:'p',baseUrl:'https://example.invalid/v1',model:'test'}],getSecret:async()=>'test'},
    settings:{get:async()=>({})},
    fetcher:async(_url:string,init:RequestInit)=>{
      requests.push(JSON.parse(String(init.body)));
      return {ok:true,json:async()=>({choices:[{message:{content:responses.shift()}}]})};
    }
  });
  const say=vi.fn(),insert=vi.fn();
  const talk=createCommandConversation({...createLanguageTools(service),say,insert,voiceReady:async()=>true,
    preferences:async()=>({instructions:'Use British spelling.'}),menu:{menu:async()=>[]}});
  const result=await talk.run('Brief me in one sentence and prepare a polite decline.',
    {providerId:'p',selected:'Can we meet Tuesday?',target:readonly});
  expect(result.ok).toBe(true);
  expect(requests).toHaveLength(3);
  expect(requests[0].messages[0].content).toContain('"action":"plan"');
  expect(JSON.stringify(requests)).not.toContain('PRIVATE WINDOW');
  expect(requests[1].messages[1].content).toContain('Use British spelling.');
  expect(requests[2].messages[0].content).toContain('They want to meet on Tuesday.');
  expect(say).toHaveBeenCalledWith('They want to meet on Tuesday.');
  expect(talk.outputs()).toHaveLength(2);
  expect(insert).not.toHaveBeenCalled();
});
