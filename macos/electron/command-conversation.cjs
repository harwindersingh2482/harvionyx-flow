// Conversational AI command mode.
//
// A spoken request is first read by the user's AI model, which says what the
// user means (see buildIntentMessages in pc-actions.cjs). This module then
// carries that out: a computer action, a text action on the selection (the
// same ones as the quick menu), a spoken answer, or a question back to the
// user. It remembers the last few turns for a short while so follow-ups such
// as "the live version" or "open that in Chrome" make sense, and it speaks
// its replies with the read-aloud voice when that is available.
//
// The same text actions can also be started directly, without speaking, by a
// keyboard shortcut (runMenu).

const { buildIntentMessages, readIntentReply, parseAction } = require('./pc-actions.cjs');
// Exact phrases for these never need the AI, so they run at once.
const INSTANT = Object.freeze(['volume-up', 'volume-down', 'mute', 'screenshot', 'lock']);

const TASK_RESULTS = Object.freeze(['alarm', 'timer', 'reminder', 'schedule', 'tell', 'calculate', 'level', 'note', 'ask']);

const plans=require('./response-plan.cjs');
const MEMORY_MS = 3 * 60 * 1000;
const MAX_TURNS = 6;
// Direct shortcuts: the modifier keys plus 1 to 9 run these on the selection.
const DIRECT_ACTIONS = Object.freeze(['reply-yes', 'reply-no', 'read', 'summarise', 'translate', 'rewrite', 'reply-details', 'podcast-short', 'podcast-full']);

const preview = (text, max = 280) => { const flat = String(text || '').replace(/\s+/g, ' ').trim(); return flat.length > max ? flat.slice(0, max - 1) + '…' : flat; };

function createCommandConversation({ pcActions, compose=null, preferences=async()=>({}), learn=async()=>{}, understand = null, answer = null, menu, speakItems = [], speakSelection = null, say = async () => {}, stopSpeaking = () => {}, voiceReady = async () => false, insert, copy, show = () => {}, listen = () => {}, log = () => {}, now = () => Date.now() }) {
  let turns = [];
  let outputs=[],generation=0, lastDraft='', lastDisplay='', waiting=null;
  let last = null, lastAnswer = '', passage = '', owner = '';
  const forget = () => { generation++; outputs=[];lastDraft='';lastDisplay='';waiting=null;turns=[]; last=null; lastAnswer=''; passage=''; owner=''; };
  const copyText = async value => { try { return (await copy(value)) !== false; } catch { return false; } };

  const recent = () => { if (last!==null && now() - last > MEMORY_MS) forget(); return turns; };
  const remember = (user, result) => { turns = [...turns, { user: preview(user, 300), result: String(result || "").slice(0, 4000) }].slice(-MAX_TURNS); last = now(); };
  const canSpeak = async () => { try { return Boolean(await voiceReady()); } catch { return false; } };
  // Speaks a reply when the voice is on. Never fails the action it reports on.
  const speakOut = async text => { try { if (text && await canSpeak()) { return (await say(String(text)))?.ok !== false; } } catch { /* shown on the bar instead */ } return false; };
  const allItems = async () => [...(await menu.menu()), ...(speakSelection ? speakItems : [])];

  async function runMenu(id, selected, { gist = '', target } = {}) {
    const text = typeof selected === 'string' ? selected.trim() : '';
    const fail = async message => { show({ title: 'Could not do that', body: message, timeoutMs: 8000 }); await speakOut(message); return { handled: true, ok: false, type: 'menu', message }; };
    if (text.length > 20000) return fail("Select up to 20,000 characters at a time.");
    if (!text) return fail('Select some text first, then try again.');
    let item;
    try { item = (await allItems()).find(entry => entry.id === id); } catch { item = null; }
    if (!item) return fail('That action is not available.');
    if (item.speak) return speakSelection(id, text);
    if (item.ask && !String(gist || '').trim()) return fail('Say what the reply should tell them.');
    const title = item.title.replace(/…$/, '');
    show({ title, body: item.reply ? 'Writing your reply…' : 'Working…', timeoutMs: 90000 });
    let result;
    try { result = await menu.run({ kind: id, text, gist: gist || undefined }); }
    catch (error) { log('command.menu', 'warn', { kind: id.startsWith('custom:') ? 'custom' : id, failed: true }); return fail(String(error && error.message || 'That did not work').slice(0, 200)); }
    log('command.menu', 'info', { kind: id.startsWith('custom:') ? 'custom' : id });
    const put = async (value, destination) => {
      try { if(destination===undefined)await insert(value);else await insert(value,destination,selected);return true; }
      catch {
        const copied=await copyText(value);
        show({title:copied?'Copied instead':'Could not insert or copy',body:copied?'Paste it where it should go.':'Check the destination and clipboard, then try again.',timeoutMs:8000});
        return copied?false:null;
      }
    };
    if (item.replace) {
      outputs=[];lastDisplay=lastAnswer=result;last=now();
      // The text is still selected in the app, so typing replaces it.
      const done = await put(result,target);
      if(done===null)return {handled:true,ok:false,type:"menu",message:"Could not insert or copy."};
      if (done) show({ title, body: 'Your selected text was replaced.', timeoutMs: 4000 });
      return { handled: true, ok: true, type: 'menu', message: done ? `${title}: replaced your selected text` : `${title}: copied, paste it where it should go` };
    }
    const copied=await copyText(result);
    outputs=[];lastDisplay=lastAnswer=result;last=now();
    if (item.reply) {
      show({ title: copied?'Reply ready (also copied)':'Reply ready (clipboard unavailable)', body: preview(result), accept: 'Insert', onClick: () => { void put(result); }, timeoutMs: 120000 });
      await speakOut('Your reply is ready. Click where it should go, then press Insert.');
      return { handled: true, ok: true, type: 'menu', message: copied?'Reply ready. Click where it should go, then press Insert on the floating bar (it is also copied).':'Reply ready. Clipboard unavailable. Use Insert on the floating bar.' };
    }
    const spoken = await speakOut(result);
    show({ title: copied?`${title} (copied)`:`${title} (clipboard unavailable)`, body: preview(result), ...(spoken ? { accept: 'Stop', onClick: () => stopSpeaking() } : {}), timeoutMs: spoken?0:30000 });
    return { handled: true, ok: true, type: 'menu', message: result };
  }

  async function executePlan(steps, ctx) {
    const {text,providerId,target,picked,history,context,prefs,current,referencePassage}=ctx;
    const valid=()=>generation===current;
    const result=(type,message,ok=true)=>({handled:true,understoodBy:'ai',type,message,ok});
    async function ask(question) {
      remember(text,'Syllorbit asked: '+question);
      const spoken=await speakOut(question);
      if(!valid())return result('cancelled','Conversation cleared.',false);
      show({title:'Syllorbit asks',body:question,...(spoken?{accept:'Stop',onClick:stopSpeaking}:{}),timeoutMs:spoken?0:30000});
      if(spoken)listen();
      return result('ask',question);
    }
    const values={none:'',selection:picked,passage:referencePassage,answer:lastAnswer,draft:lastDraft,previous:''};
    const prepared=[];
    for(const [i,step] of steps.entries()){
      if(!valid())return result('cancelled','Conversation cleared.',false);
      const source=values[step.source];
      if(step.prepared===undefined&&(step.source!=='none'||['read','reuse','edit'].includes(step.task))&&!source)
        return ask('Which text should I use? Select it or tell me which earlier result you mean.');
      let mode=plans.delivery(step,context,prefs);
      if(i<steps.length-1&&['insert','replace','copy','ask'].includes(mode)){
        if(step.output!=='auto')return ask('Which final result should I put in your app or copy?');
        mode='show';
      }
      let value=source;
      if(step.prepared!==undefined)value=step.prepared;
      else if(!['read','reuse'].includes(step.task)){
        const prompt=plans.instructionFor(step,text,context,prefs);
        try{
          value=String(await compose(providerId,prompt,{
            selected:source,history,request:text,spoken:step.task==='answer'&&mode==='speak',
            earlier:prepared.map(p=>({user:p.step.instruction,result:p.value}))
          })||'').trim();
        }catch{return result('error','I could not finish that request. Check the AI provider and try again. Nothing was inserted.',false);}
      }
      if(!valid())return result('cancelled','Conversation cleared.',false);
      if(!value)return result('error','The provider returned an empty result.',false);
      prepared.push({step,mode,value});
      values.previous=value;
      if(['draft','edit'].includes(step.task))values.draft=value;
    }
    const final=prepared.at(-1);
    lastDraft=values.draft;
    lastAnswer=final.value;
    outputs=prepared.map(p=>({task:p.step.task,text:p.value}));
    lastDisplay=prepared.map(p=>p.value).join('\n\n');
    remember(text,lastDisplay);
    if(final.mode==='ask'){
      waiting={step:final.step,target,picked,value:final.value};
      const prior=prepared.slice(0,-1).filter(p=>p.mode==='speak'||p.step.alsoSpeak).map(p=>p.value);
      const destination=final.step.task==='edit'&&picked?'replace the highlighted text':'put it in a writing field';
      return ask([...prior,'Would you like me to read the result aloud, show it here, or '+destination+'?'].join('\n\n'));
    }
    waiting=null;
    let notice='',ok=true;
    if(['insert','replace'].includes(final.mode)){
      try{
        await insert(final.value,target,final.mode==='replace'?picked:'');
        notice=final.mode==='replace'?'Selection updated.':'Inserted.';
      }catch{
        final.mode='preview';
        notice='I could not verify the original field. Your result is ready here.';
      }
    }else if(final.mode==='copy'){
      ok=await copyText(final.value);
      notice=ok?'Copied.':'Clipboard unavailable. Your result is still here.';
    }else if(final.mode==='preview'){
      notice='Focus the intended writing field and say “insert that here”, or copy the result.';
    }
    if(!valid())return result('cancelled','Conversation cleared.',false);
    // With no writing destination a single draft can be heard and copied.
    if(prepared.length===1&&context.voice&&context.field!=='editable'&&prefs.writing==='auto'&&
       final.step.output==='auto'&&['draft','edit'].includes(final.step.task))final.step.alsoSpeak=true;
    const speechParts=prepared.filter(p=>p.mode==='speak'||p.step.alsoSpeak);
    let spoken=false;
    if(speechParts.length){
      const aloud=speechParts.map(p=>p.value).join('\n\n');
      if(speechParts.some(p=>p.step.task==='read'||(!context.voice&&p.step.explicit))&&speakSelection){
        const played=await speakSelection('read',aloud);
        spoken=Boolean(played?.ok);
      }else spoken=await speakOut(aloud);
      if(!spoken)notice+=(notice?' ':'')+'Audio unavailable or disabled. The full result is in Read Aloud settings.';
    }
    if(!valid())return result('cancelled','Conversation cleared.',false);
    if(prefs.learn&&final.step.explicit&&final.step.task!=='read'&&(final.mode==='show'||(final.mode==='speak'&&spoken))){
      try{await learn(context.category,final.mode);}catch{/* delivery still succeeded */}
    }
    const copyLatest=async()=>{
      const copied=await copyText(final.value);
      show({title:'Syllorbit',body:copied?'Copied.':'Clipboard unavailable.',timeoutMs:5000});
    };
    show({title:final.mode==='preview'?'Draft ready':'Syllorbit',body:preview((notice?notice+' ':'')+lastDisplay),
      accept:spoken?'Stop':'Copy',onClick:spoken?stopSpeaking:()=>void copyLatest(),timeoutMs:spoken?0:60000});
    if(spoken&&speechParts.every(p=>p.step.task!=='read'))listen();
    return result('plan',(notice?notice+' ':'')+lastDisplay,ok);
  }

  async function run(text, { selected = '', providerId = '', target } = {}) {
    if (typeof text !== 'string' || !text.trim() || text.length > 2000) return { handled: false };
    if(target?.field==='sensitive')return {handled:true,ok:false,type:'blocked',message:'Move away from the protected field before using AI commands.'};
    const picked = typeof selected === 'string' ? selected : '';
    recent();
    if(owner && owner!==providerId)forget();
    owner=providerId||owner;
    const current=generation;
    const cancelled={handled:true,ok:false,type:'cancelled',message:'Conversation cleared.'};
    const words=text.toLowerCase().trim().replace(/[.!?]+$/,'');
    const local=async (type,message,ok=true)=>{
      show({title:'Syllorbit',body:preview(message),timeoutMs:20000});
      if(type==='repeat')await speakOut(message);
      return {handled:true,ok,type,message};
    };
    if(/^(start over|start fresh|forget this|forget that|new conversation|clear conversation)$/.test(words)){
      stopSpeaking();forget();return local('forget','Starting fresh.');
    }
    if(/^(stop|cancel|end conversation|stop listening|that.s enough|goodbye)$/.test(words)){
      stopSpeaking();return local('stop','Stopped.');
    }
    if((!compose||!providerId)&&/^(repeat( that| it| your answer)?|say that again|what did you just say|copy (that|it|your answer)|(?:insert|paste) (that|it|your answer)( here)?)$/.test(words)){
      if(!lastAnswer)return local('missing','There is no recent answer to use.',false);
      if(words.startsWith('copy'))return await copyText(lastAnswer)?local('copy','Copied.'):local('copy','The clipboard is unavailable.',false);
      if(/^(insert|paste)/.test(words)){
        try{await insert(lastAnswer,target);return local('insert','Inserted.');}
        catch{return local('insert','Could not insert. Focus the destination and try again.',false);}
      }
      return local('repeat',lastAnswer);
    }
    if(picked.length>20000)return local('selection','Select up to 20,000 characters at a time.',false);
    const referencePassage=passage||picked;
    const reference=picked||(/\b(?:that passage|previous selection|original text|that text|selected passage|the selection)\b/i.test(text)?passage:'');
    if(picked.trim()&&providerId){last=now();}
    const history = recent().slice();
    const voice = await canSpeak();
    const prefs=plans.preferences(await preferences());
    const context={
      field:target?.field||'unknown',selection:target?.selection||'unknown',
      category:plans.categories.includes(target?.category)?target.category:'other',
      style:target?.style||'neutral',control:target?.control||'unknown',
      hasSelection:Boolean(picked.trim()),hasPassage:Boolean(referencePassage),
      hasAnswer:Boolean(lastAnswer),hasDraft:Boolean(lastDraft),waitingForDelivery:Boolean(waiting),voice
    };
    if (!picked.trim() && !waiting) {
      const quick = parseAction(text);
      if (quick?.type === 'system' && INSTANT.includes(quick.action)) {
        const done = await pcActions.act(quick);
        if (done.handled) { remember(text, done.message); return done; }
      }
    }
    let intent = null, trouble = '', troubleText = '';
    if (providerId && typeof understand === 'function') {
      let items = [];
      try { items = picked.trim() ? await allItems() : []; } catch { items = []; }
      const available=compose?items.filter(item=>item.id.startsWith('custom:')||item.id.startsWith('podcast-')):items;
      const messages = buildIntentMessages(text, picked, { menu: available, history, voice, planning:Boolean(compose), now: now() });
      if(compose)plans.addContext(messages,{...context,preferences:prefs.instructions,answerPreference:prefs.answers,writingPreference:prefs.writing});
      // A slow or garbled reply gets one more try before the fixed phrases take over.
      let ask = messages;
      for (let attempt = 0; attempt < 2 && !intent; attempt += 1) {
        let raw = '';
        try { raw = String(await understand(providerId, ask) || ''); }
        catch (error) {
          trouble = error?.code === 'rate-limit' ? 'limit' : 'provider';
          troubleText = String(error?.message || '').slice(0, 200);
          // A used-up allowance does not come back by asking again at once.
          if (trouble === 'limit') break;
          continue;
        }
        intent = readIntentReply(raw, { menuIds: available.map(item => item.id), voice });
        if (intent) { trouble = ''; break; }
        trouble = raw.trim() ? 'reply' : 'empty';
        // The same question gets the same unusable answer, so say what was wrong.
        ask = [...messages, ...(raw.trim() ? [{ role: 'assistant', content: raw.slice(0, 2000) }] : []), { role: 'user', content: 'That reply could not be read. Reply again with only one flat JSON object in exactly one of the shapes listed, where "action" is a plain word.' }];
      }
      if (!intent) log('command.understand', 'warn', { failed: true, reason: trouble });
    }
    if(current!==generation)return cancelled;
    if(picked.trim()&&providerId&&(!passage||intent?.steps?.some(step=>step.source==='selection')||!intent?.steps))passage=picked;
    // Spoken confirmation of what was done. Media keys stay silent.
    // Assistant tasks (an alarm, the time, a sum) are also shown on the bar, so the result is seen with the voice off.
    const report = async result => {
      if (!result.handled || result.type === 'system' || result.type === 'speech') return result;
      if (result.ok && TASK_RESULTS.includes(result.type)) show({ title: result.type === 'ask' ? 'Syllorbit asks' : 'Syllorbit', body: preview(result.message), timeoutMs: 15000 });
      const spoke = await speakOut(result.message);
      if (spoke && result.ask) listen();
      return result;
    };

    if (!intent) {
      // No AI, or its reading could not be used: the fixed phrases are tried
      // first, so "play ...", "open ..." and the like still work.
      const result = await pcActions.run(text);
      if (result.handled) { remember(text, result.message); return report(result); }
      if (trouble === 'limit') return local('unclear', `Hold on: ${troubleText || 'the AI provider’s usage limit is used up for the moment'}.`, false);
      if (trouble === 'provider') return local('unclear', 'I could not reach your AI provider' + (troubleText ? ` (${troubleText})` : '') + '. Check the connection or the provider in Settings.', false);
      if (!(compose && providerId)) return local("unclear","I couldn’t identify that command. Try again or check your AI provider.",false);
      // The AI answered but not in a usable form. Rather than decline, treat
      // the request as something to answer or write, which is always safe.
      intent = plans.parsePlan([{ task: 'answer', source: picked ? 'selection' : 'none', instruction: text }]);
    }
    const byAi = result => ({ ...result, understoodBy: 'ai' });
    if(intent.type==='deliver'){
      if(!waiting)return local('missing','There is no waiting result. Tell me what you want to use.',false);
      const replace=intent.output==='replace';
      const step={...waiting.step,prepared:waiting.value,output:intent.output,explicit:true,alsoSpeak:false};
      const destination=replace?waiting.target:target;
      const selection=replace?waiting.picked:picked;
      return executePlan([step],{text,providerId,target:destination,picked:selection,history,
        context:{...context,field:destination?.field||'unknown',hasSelection:Boolean(selection)},prefs,current,referencePassage});
    }
    if(intent.type==='playback'&&speakSelection)return speakSelection(intent.name,'');
    if(compose){
      if(intent.type==='none')intent={type:'ask',question:'What would you like me to do with that?'};
      if(['answer','write'].includes(intent.type)){
        intent=plans.parsePlan([{task:intent.type==='answer'?'answer':'draft',source:picked?'selection':'none',instruction:text}]);
      }
      if(intent.type==='plan')return executePlan(intent.steps,{text,providerId,target,picked,history,context,prefs,current,referencePassage});
    }
    if(intent.type==='write'||intent.type==='none')return byAi({handled:false});
    if (intent.type === 'forget') {
      stopSpeaking();
      forget();
      const message = 'Okay, starting fresh.';
      await speakOut(message);
      return byAi({ handled: true, ok: true, type: 'forget', message });
    }
    if (intent.type === 'ask') {
      remember(text, `You asked the user: ${intent.question}`);
      show({ title: 'Syllorbit asks', body: intent.question, timeoutMs: 20000 });
      // The app arms a follow-up only when the user opted in.
      if (await speakOut(intent.question)) {
        show({title:'Syllorbit asks',body:intent.question,accept:'Stop',onClick:stopSpeaking,timeoutMs:0});
        listen();
      }
      return byAi({ handled: true, ok: true, type: 'ask', message: intent.question });
    }
    if (intent.type === 'cannot') {
      // Said honestly rather than doing something else or pretending.
      remember(text, `You told the user: ${intent.say}`);
      show({ title: 'Syllorbit', body: intent.say, timeoutMs: 12000 });
      await speakOut(intent.say);
      return byAi({ handled: true, ok: false, type: 'cannot', message: intent.say });
    }
    if (intent.type === 'answer') {
      let reply = '';
      try { reply = String(await answer(providerId, text, { history, selected: reference }) || '').trim(); } catch (error) {
        const message = String(error && error.message || 'The AI could not answer').slice(0, 200);
        return byAi({ handled: true, ok: false, type: 'answer', message });
      }
      if(current!==generation)return cancelled;
      if (!reply) return byAi({ handled: true, ok: false, type: 'answer', message: 'The AI returned nothing' });
      lastAnswer=reply;
      remember(text, reply);
      const spoken = await speakOut(reply);
      if(spoken)listen();
      show({ title: 'Syllorbit', body: preview(reply), ...(spoken ? { accept: 'Stop', onClick: () => stopSpeaking() } : {}), timeoutMs: spoken?0:30000 });
      return byAi({ handled: true, ok: true, type: 'answer', message: reply });
    }
    if (intent.type === 'menu') {
      const result = await runMenu(intent.id, picked, { gist: intent.gist,target });
      remember(text, result.ok && !result.type?.startsWith('speech') && lastAnswer ? lastAnswer : result.message);
      return byAi(result);
    }
    let result = await pcActions.act(intent);
    // The AI chose an action but the thing it named is not on this computer.
    if (!result.handled) result = { handled: true, ok: false, type: intent.type, message: `I could not find ${intent.target ? `“${intent.target}”` : 'that'} on this computer.` };
    remember(text, result.message);
    return byAi(await report(result));
  }

  function rememberPassage(value,providerId){
    recent();
    if(owner&&owner!==providerId)forget();
    owner=providerId||'';
    passage=String(value||'').slice(0,20000);
    last=now();
  }
  return Object.freeze({ run, runMenu, forget, rememberPassage, written(user,result){lastAnswer=result;remember(user,result);}, outputs(){recent();return outputs.slice();}, latest(){recent();return lastDisplay||lastAnswer;}, turns: () => recent().slice() });
}

module.exports = { createCommandConversation, DIRECT_ACTIONS, MEMORY_MS };
