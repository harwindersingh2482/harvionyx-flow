import {describe,expect,it} from 'vitest';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const {createActionRunner,createCustomActions,normaliseCustom,instructionFor,MENU}=require('../electron/text-actions.cjs');
const {encodeMp3,createAudioSaver}=require('../electron/audio-export.cjs');
const {createQuickMenu,createQuickMenuPreferences,normalisePreferences,SHORTCUTS}=require('../electron/quick-menu.cjs');

function memory(){
  const files=new Map<string,string|Buffer>();
  return{files,io:{readFile:async(file:string)=>{if(!files.has(file))throw new Error('missing');return files.get(file)},writeFile:async(file:string,data:string|Buffer)=>{files.set(file,data)},mkdir:async()=>{}}};
}

describe('reply language',()=>{
  it('replies in the language of the message unless English is asked for',()=>{
    expect(instructionFor('reply-yes')).toMatch(/same language and script/);
    expect(instructionFor('reply-yes',undefined,{language:'english'})).toMatch(/in English/);
    expect(instructionFor('reply-yes',undefined,{language:'english'})).not.toMatch(/same language and script/);
    expect(instructionFor('reply-custom','haan, kal milte hain')).toContain('"haan, kal milte hain"');
    expect(()=>instructionFor('reply-custom','  ')).toThrow(/Say what the reply/);
    expect(()=>instructionFor('nope')).toThrow('Unknown action');
  });
});

describe('own menu items',()=>{
  it('keeps tidy items, gives each an id and caps the list',()=>{
    const list=normaliseCustom([{title:'  Make   it formal ',instruction:' Rewrite formally. '},{title:'',instruction:'x'},{title:'No instruction'},null,{id:'abc123def',title:'Kept id',instruction:'Do it'},{id:'abc123def',title:'Same id',instruction:'Again'}]);
    expect(list.map((item:{title:string})=>item.title)).toEqual(['Make it formal','Kept id','Same id']);
    expect(list[0].instruction).toBe('Rewrite formally.');
    expect(list[1].id).toBe('abc123def');
    expect(list[2].id).not.toBe('abc123def');
    expect(list.every((item:{id:string})=>/^[a-z0-9]{6,16}$/.test(item.id))).toBe(true);
    expect(normaliseCustom(Array.from({length:30},(_,index)=>({title:`Item ${index}`,instruction:'x'})))).toHaveLength(12);
    expect(normaliseCustom('nope')).toEqual([]);
  });

  it('saves them and runs one as an instruction on the selected text',async()=>{
    const {io,files}=memory();
    const custom=createCustomActions({file:'custom.json',io});
    expect(await custom.list()).toEqual([]);
    const [item]=await custom.save([{title:'To Punjabi',instruction:'Translate to "Punjabi".'}]);
    expect(JSON.parse(String(files.get('custom.json')))).toEqual([item]);
    const calls:{text:string;selected:string}[]=[];
    const runner=createActionRunner({settings:{get:async()=>({})},providers:{list:async()=>[{id:'p1'}]},custom,rewrite:async(_provider:string,text:string,_mode:string,options:{selectedText:string})=>{calls.push({text,selected:options.selectedText});return{text:' ਸਤ ਸ੍ਰੀ ਅਕਾਲ '}}});
    expect(await runner.run({kind:`custom:${item.id}`,text:'Hello'})).toBe('ਸਤ ਸ੍ਰੀ ਅਕਾਲ');
    expect(calls[0].selected).toBe('Hello');
    expect(calls[0].text).toContain(JSON.stringify('Translate to "Punjabi".'));
    expect(await runner.known(`custom:${item.id}`)).toBe(true);
    expect(await runner.known('custom:zzzzzzzz')).toBe(false);
    await expect(runner.run({kind:'custom:zzzzzzzz',text:'Hello'})).rejects.toThrow(/no longer exists/);
    const menu=await runner.menu();
    expect(menu).toHaveLength(MENU.length+1);
    expect(menu.at(-1)).toEqual({id:`custom:${item.id}`,title:'To Punjabi',replace:true,custom:true});
    expect(await runner.customItems()).toEqual([{id:`custom:${item.id}`,title:'To Punjabi'}]);
  });

  it('asks for a provider and for text',async()=>{
    const runner=createActionRunner({settings:{get:async()=>({})},providers:{list:async()=>[]},rewrite:async()=>({text:'x'})});
    await expect(runner.run({kind:'summarise',text:''})).rejects.toThrow('Select some text first');
    await expect(runner.run({kind:'summarise',text:'Hello'})).rejects.toThrow(/Add an AI provider/);
  });
});

describe('saving audio',()=>{
  it('encodes speech as a real MP3',async()=>{
    const samples=new Float32Array(24000);
    for(let index=0;index<samples.length;index+=1)samples[index]=Math.sin(index/12)*0.4;
    const data:Buffer=await encodeMp3([{samples,gap:0.2},{samples,gap:0}],24000);
    expect(data.length).toBeGreaterThan(4000);
    expect(data[0]).toBe(0xff);
    expect(data[1]&0xe0).toBe(0xe0);
  });

  it('writes a dated file into the folder',async()=>{
    const {io,files}=memory();
    const save=createAudioSaver({folder:'C:/Music/Flow',io,now:()=>new Date(2026,11,5,9,4,7),encode:async()=>Buffer.from('mp3')});
    const result=await save([{samples:new Float32Array(4),gap:0}],24000,'podcast-full');
    expect(result.name).toBe('Podcast 2026-12-05 09.04.07.mp3');
    expect(String(files.get(result.file))).toBe('mp3');
    expect((await save([{samples:new Float32Array(4),gap:0}],24000,'read')).name).toMatch(/^Read aloud /);
    await expect(save([],24000,'read')).rejects.toThrow(/nothing to save/);
  });
});

describe('quick menu',()=>{
  it('keeps only known shortcuts',async()=>{
    expect(normalisePreferences(null)).toEqual({enabled:true,shortcut:SHORTCUTS[0],direct:true});
    expect(normalisePreferences({enabled:false,shortcut:'Ctrl+C'})).toEqual({enabled:false,shortcut:SHORTCUTS[0],direct:true});
    const {io,files}=memory();
    const store=createQuickMenuPreferences({file:'quick.json',io});
    await store.update({shortcut:'Alt+Q'});
    expect(JSON.parse(String(files.get('quick.json')))).toEqual({enabled:true,shortcut:'Alt+Q',direct:true});
  });

  function harness(selection:string){
    const handlers=new Map<string,(...args:unknown[])=>unknown>();
    const sent:{channel:string;data:{items:{id:string}[];preview:string}}[]=[];
    const log:string[]=[];
    const webContents={send:(channel:string,data:{items:{id:string}[];preview:string})=>{sent.push({channel,data})},setWindowOpenHandler:()=>{},on:()=>{}};
    let visible=false;
    class FakeWindow{webContents=webContents;on(){}setAlwaysOnTop(){}loadFile(){return Promise.resolve()}isDestroyed(){return false}isVisible(){return visible}show(){visible=true;log.push('show')}hide(){visible=false;log.push('hide')}focus(){}setBounds(){}getBounds(){return{x:0,y:0,width:348,height:300}}destroy(){}}
    const screen={getCursorScreenPoint:()=>({x:100,y:100}),getDisplayNearestPoint:()=>({workArea:{x:0,y:0,width:1920,height:1040}}),getDisplayMatching:()=>({workArea:{x:0,y:0,width:1920,height:1040}})};
    const ipcMain={handle:(channel:string,fn:(...args:unknown[])=>unknown)=>{handlers.set(channel,fn)},on:(channel:string,fn:(...args:unknown[])=>unknown)=>{handlers.set(channel,fn)}};
    const notes:string[]=[];
    const inserted:string[]=[];
    const spoken:string[]=[];
    const ran:Record<string,unknown>[]=[];
    const actions={menu:async()=>[{id:'reply-yes',title:'Reply: yes',reply:true}],run:async(request:Record<string,unknown>)=>{ran.push(request);if(request.kind==='summarise')throw new Error('No provider');return'Sure.'}};
    const menu=createQuickMenu({BrowserWindow:FakeWindow,screen,ipcMain,actions,capture:async()=>selection,insert:async(value:string)=>{inserted.push(value)},copy:()=>{},speak:async(kind:string,text:string)=>{spoken.push(`${kind}:${text}`)},notify:({title}:{title:string})=>notes.push(title),wait:async()=>{},settleMs:0});
    const event={sender:webContents};
    return{menu,handlers,sent,log,notes,inserted,spoken,ran,event};
  }

  it('opens on the selection, runs an action and inserts the draft',async()=>{
    const {menu,handlers,sent,log,inserted,ran,event}=harness('  Are you free on Friday?  ');
    expect(await menu.open()).toBe(true);
    expect(sent[0].channel).toBe('quick:show');
    expect(sent[0].data.preview).toBe('Are you free on Friday?');
    expect(sent[0].data.items.map(item=>item.id)).toEqual(['reply-yes','read','explain','podcast-short','podcast-full']);
    expect(await handlers.get('quick:run')!(event,{kind:'reply-yes',language:'english'})).toEqual({ok:true,text:'Sure.'});
    expect(ran[0]).toMatchObject({kind:'reply-yes',text:'Are you free on Friday?',language:'english'});
    expect(await handlers.get('quick:run')!(event,{kind:'summarise'})).toEqual({ok:false,error:'No provider'});
    expect(await handlers.get('quick:insert')!(event,'Sure.')).toEqual({ok:true});
    expect(inserted).toEqual(['Sure.']);
    expect(log.at(-1)).toBe('hide');
    expect(menu.isOpen()).toBe(false);
  });

  it('hands read aloud to the voice and refuses other windows',async()=>{
    const {menu,handlers,spoken,event}=harness('Hello there');
    await menu.open();
    expect(await handlers.get('quick:run')!(event,{kind:'read'})).toEqual({ok:true,closed:true});
    expect(spoken).toEqual(['read:Hello there']);
    expect(menu.isOpen()).toBe(false);
    await expect(handlers.get('quick:run')!({sender:{}},{kind:'reply-yes'})).rejects.toThrow('Invalid request');
    await expect(handlers.get('quick:insert')!({sender:{}},'x')).rejects.toThrow('Invalid request');
  });

  it('asks you to select text when nothing is selected',async()=>{
    const {menu,sent,notes}=harness('   ');
    expect(await menu.open()).toBe(false);
    expect(sent).toHaveLength(0);
    expect(notes).toEqual(['Select some text first']);
  });

  it('opens from the floating bar and says how to use it there',async()=>{
    const bodies:string[]=[];
    const empty=harness('');
    const handlers=new Map<string,(...args:unknown[])=>unknown>();
    const {createQuickMenu:create}=require('../electron/quick-menu.cjs');
    const menu=create({BrowserWindow:class{},screen:{},ipcMain:{handle:(c:string,f:(...a:unknown[])=>unknown)=>{handlers.set(c,f)},on:()=>{}},actions:{menu:async()=>[],run:async()=>''},capture:async()=>'',insert:async()=>{},copy:()=>{},notify:({body}:{body:string})=>bodies.push(body),wait:async()=>{},settleMs:0});
    expect(await menu.open({from:'bar'})).toBe(false);
    expect(bodies[0]).toMatch(/floating bar/);
    expect(await empty.menu.open()).toBe(false);
    const full=harness('Hello there');
    expect(await full.menu.open({from:'bar'})).toBe(true);
    expect(full.sent[0].data.preview).toBe('Hello there');
  });
});
