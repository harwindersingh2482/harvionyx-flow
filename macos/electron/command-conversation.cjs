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

const { buildIntentMessages, readIntentReply } = require('./pc-actions.cjs');

const MEMORY_MS = 3 * 60 * 1000;
const MAX_TURNS = 6;
// Direct shortcuts: the modifier keys plus 1 to 9 run these on the selection.
const DIRECT_ACTIONS = Object.freeze(['reply-yes', 'reply-no', 'read', 'summarise', 'translate', 'rewrite', 'reply-details', 'podcast-short', 'podcast-full']);

const preview = (text, max = 280) => { const flat = String(text || '').replace(/\s+/g, ' ').trim(); return flat.length > max ? flat.slice(0, max - 1) + '…' : flat; };

function createCommandConversation({ pcActions, understand = null, answer = null, menu, speakItems = [], speakSelection = null, say = async () => {}, stopSpeaking = () => {}, voiceReady = async () => false, insert, copy, show = () => {}, listen = () => {}, log = () => {}, now = () => Date.now() }) {
  let turns = [];
  let last = 0;

  const recent = () => { if (now() - last > MEMORY_MS) turns = []; return turns; };
  const remember = (user, result) => { recent(); turns = [...turns, { user: preview(user, 300), result: preview(result, 300) }].slice(-MAX_TURNS); last = now(); };
  const canSpeak = async () => { try { return Boolean(await voiceReady()); } catch { return false; } };
  // Speaks a reply when the voice is on. Never fails the action it reports on.
  const speakOut = async text => { try { if (text && await canSpeak()) { await say(String(text).slice(0, 4000)); return true; } } catch { /* shown on the bar instead */ } return false; };
  const allItems = async () => [...(await menu.menu()), ...(speakSelection ? speakItems : [])];

  async function runMenu(id, selected, { gist = '' } = {}) {
    const text = typeof selected === 'string' ? selected.trim().slice(0, 20000) : '';
    const fail = async message => { show({ title: 'Could not do that', body: message, timeoutMs: 8000 }); await speakOut(message); return { handled: true, ok: false, type: 'menu', message }; };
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
    const put = async value => { try { await insert(value); return true; } catch { try { copy(value); } catch { /* clipboard busy */ } show({ title: 'Copied instead', body: 'It could not be typed in for you. Paste it where it should go.', timeoutMs: 8000 }); return false; } };
    if (item.replace) {
      // The text is still selected in the app, so typing replaces it.
      const done = await put(result);
      if (done) show({ title, body: 'Your selected text was replaced.', timeoutMs: 4000 });
      return { handled: true, ok: true, type: 'menu', message: done ? `${title}: replaced your selected text` : `${title}: copied, paste it where it should go` };
    }
    try { copy(result); } catch { /* clipboard busy */ }
    if (item.reply) {
      show({ title: 'Reply ready (also copied)', body: preview(result), accept: 'Insert', onClick: () => { void put(result); }, timeoutMs: 120000 });
      await speakOut('Your reply is ready. Click where it should go, then press Insert.');
      return { handled: true, ok: true, type: 'menu', message: 'Reply ready. Click where it should go, then press Insert on the floating bar (it is also copied).' };
    }
    const spoken = await speakOut(result);
    show({ title: `${title} (copied)`, body: preview(result), ...(spoken ? { accept: 'Stop', onClick: () => stopSpeaking() } : {}), timeoutMs: 30000 });
    return { handled: true, ok: true, type: 'menu', message: result };
  }

  async function run(text, { selected = '', providerId = '' } = {}) {
    if (typeof text !== 'string' || !text.trim() || text.length > 2000) return { handled: false };
    const picked = typeof selected === 'string' ? selected : '';
    const history = recent().slice();
    const voice = await canSpeak();
    let intent = null;
    if (providerId && typeof understand === 'function') {
      let items = [];
      try { items = picked.trim() ? await allItems() : []; } catch { items = []; }
      const messages = buildIntentMessages(text, picked, { menu: items, history, voice });
      // A slow or garbled reply gets one more try before the fixed phrases take over.
      for (let attempt = 0; attempt < 2 && !intent; attempt += 1) {
        try { intent = readIntentReply(await understand(providerId, messages), { menuIds: items.map(item => item.id), voice }); } catch { intent = null; }
      }
      if (!intent) log('command.understand', 'warn', { failed: true });
    }
    // Spoken confirmation of what was done. Media keys stay silent.
    const report = async result => { if (result.handled && result.type !== 'system' && result.type !== 'speech') await speakOut(result.message); return result; };

    if (!intent) {
      // No AI, or it could not be reached: the fixed phrases decide.
      const result = await pcActions.run(text);
      if (result.handled) remember(text, result.message);
      return report(result);
    }
    const byAi = result => ({ ...result, understoodBy: 'ai' });
    if (intent.type === 'none') { remember(text, 'Wrote the requested text into the app.'); return byAi({ handled: false }); }
    if (intent.type === 'forget') {
      turns = []; last = 0;
      const message = 'Okay, starting fresh.';
      await speakOut(message);
      return byAi({ handled: true, ok: true, type: 'forget', message });
    }
    if (intent.type === 'ask') {
      remember(text, `You asked the user: ${intent.question}`);
      show({ title: 'Syllorbit asks', body: intent.question, timeoutMs: 20000 });
      // The microphone opens by itself once the question has been spoken.
      if (await speakOut(intent.question)) listen();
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
      try { reply = String(await answer(providerId, text, { history, selected: picked }) || '').trim(); } catch (error) {
        const message = String(error && error.message || 'The AI could not answer').slice(0, 200);
        return byAi({ handled: true, ok: false, type: 'answer', message });
      }
      if (!reply) return byAi({ handled: true, ok: false, type: 'answer', message: 'The AI returned nothing' });
      remember(text, reply);
      const spoken = await speakOut(reply);
      show({ title: 'Syllorbit', body: preview(reply), ...(spoken ? { accept: 'Stop', onClick: () => stopSpeaking() } : {}), timeoutMs: 30000 });
      return byAi({ handled: true, ok: true, type: 'answer', message: reply });
    }
    if (intent.type === 'menu') {
      const result = await runMenu(intent.id, picked, { gist: intent.gist });
      remember(text, result.message);
      return byAi(result);
    }
    let result = await pcActions.act(intent);
    // The AI chose an action but the thing it named is not on this computer.
    if (!result.handled) result = { handled: true, ok: false, type: intent.type, message: `I could not find ${intent.target ? `“${intent.target}”` : 'that'} on this computer.` };
    remember(text, result.message);
    return byAi(await report(result));
  }

  return Object.freeze({ run, runMenu, forget() { turns = []; last = 0; }, turns: () => recent().slice() });
}

module.exports = { createCommandConversation, DIRECT_ACTIONS, MEMORY_MS };
