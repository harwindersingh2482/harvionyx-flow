import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
type Message = { role: string; content: string };
type Result = { handled: boolean; ok?: boolean; type?: string; message?: string; understoodBy?: string; confirm?: unknown };
type Item = { id: string; title: string; reply?: boolean; replace?: boolean; ask?: boolean; speak?: boolean };
const { createPcActions, buildIntentMessages, readIntentReply } = require('../electron/pc-actions.cjs') as {
  createPcActions: (options: Record<string, unknown>) => { run: (text: string) => Promise<Result>; act: (intent: Record<string, unknown>) => Promise<Result> };
  buildIntentMessages: (text: string, selected?: string, options?: { menu?: Item[]; history?: { user: string; result: string }[]; voice?: boolean }) => Message[];
  readIntentReply: (content: unknown, options?: { menuIds?: string[]; voice?: boolean }) => Record<string, unknown> | null;
};
const { createCommandConversation, DIRECT_ACTIONS, MEMORY_MS } = require('../electron/command-conversation.cjs') as {
  createCommandConversation: (options: Record<string, unknown>) => { run: (text: string, options?: { selected?: string; providerId?: string }) => Promise<Result>; runMenu: (id: string, selected: string, options?: { gist?: string }) => Promise<Result>; forget: () => void; turns: () => { user: string; result: string }[] };
  DIRECT_ACTIONS: string[];
  MEMORY_MS: number;
};
const { MENU } = require('../electron/text-actions.cjs') as { MENU: Item[] };
const { SPEAK_ITEMS, normalisePreferences } = require('../electron/quick-menu.cjs') as { SPEAK_ITEMS: Item[]; normalisePreferences: (input: unknown) => { enabled: boolean; shortcut: string; direct: boolean } };

function harness({ reply, voice = false, insertFails = false }: { reply?: unknown | unknown[]; voice?: boolean; insertFails?: boolean } = {}) {
  const openExternal = vi.fn(async (_url: string) => undefined);
  const launch = vi.fn((_file: string, _args: string[]) => undefined);
  const powershell = vi.fn(async (script: string) => (script.includes('Get-StartApps') ? JSON.stringify([{ Name: 'Spotify', AppID: 'Spotify.exe' }]) : ''));
  const fetchText = vi.fn(async (_url: string) => '"videoRenderer":{"videoId":"abcdefghijk"');
  const pcActions = createPcActions({ openExternal, launch, powershell, fetchText, openPath: async () => '', getPath: (name: string) => `C:\\Users\\me\\${name}`, exists: () => false, env: { SystemRoot: 'C:\\Windows' } });
  const replies = Array.isArray(reply) ? [...reply] : [reply];
  const understand = vi.fn(async (_providerId: string, _messages: Message[]) => {
    const next = replies.length > 1 ? replies.shift() : replies[0];
    if (next instanceof Error) throw next;
    return typeof next === 'string' ? next : JSON.stringify(next);
  });
  const answer = vi.fn(async (_providerId: string, _text: string, _options: Record<string, unknown>) => 'Paris is the capital of France.');
  const menuRun = vi.fn(async ({ kind }: { kind: string; text: string; gist?: string }) => `result of ${kind}`);
  const speakSelection = vi.fn(async (_id: string, _text: string) => ({ handled: true, ok: true, type: 'speech', message: 'Reading aloud' }));
  const say = vi.fn(async (_text: string) => undefined);
  const stopSpeaking = vi.fn();
  const insert = vi.fn(async (_value: string) => { if (insertFails) throw new Error('no caret'); });
  const copy = vi.fn((_value: string) => undefined);
  const show = vi.fn((_prompt: { title: string; body: string; accept?: string; onClick?: () => void }) => undefined);
  const listen = vi.fn();
  const clock = { now: 1_000_000 };
  const talk = createCommandConversation({ pcActions, understand, answer, menu: { menu: async () => MENU.map(item => ({ ...item })), run: menuRun }, speakItems: SPEAK_ITEMS, speakSelection, say, stopSpeaking, voiceReady: async () => voice, insert, copy, show, listen, now: () => clock.now });
  return { talk, pcActions, understand, answer, menuRun, speakSelection, say, stopSpeaking, insert, copy, show, listen, clock, openExternal, launch, powershell, fetchText };
}
const ask = (talk: ReturnType<typeof harness>['talk'], text: string, selected = '') => talk.run(text, { selected, providerId: 'p1' });

describe('AI command mode: the AI reads the request first', () => {
  it('sends the spoken words and a short selection to the AI as data', () => {
    const [system, user] = buildIntentMessages('Play this over YouTube', 'Tum Hi Ho');
    expect(system.role).toBe('system');
    expect(system.content).toContain('"action":"write"');
    expect(user.content).toContain('"Play this over YouTube"');
    expect(user.content).toContain('"Tum Hi Ho"');
    expect(buildIntentMessages('Open Notepad')[1].content).toContain('No text is selected.');
    expect(buildIntentMessages('Shorten this', 'word '.repeat(200))[1].content).toContain('A long passage of text is selected.');
  });

  it('offers the text actions only when text is selected, and answers regardless of voice availability', () => {
    const menu = [...MENU, ...SPEAK_ITEMS];
    expect(buildIntentMessages('reply interested', 'Are you free on Friday?', { menu })[0].content).toContain('"reply-yes"');
    expect(buildIntentMessages('reply interested', '', { menu })[0].content).not.toContain('"reply-yes"');
    expect(buildIntentMessages('what is the capital of France', '', { voice: true })[0].content).toContain('"action":"answer"');
    expect(buildIntentMessages('what is the capital of France')[0].content).toContain('"action":"answer"');
    const followUp = buildIntentMessages('the live version', '', { history: [{ user: 'play Kesariya on YouTube', result: 'Playing Kesariya on YouTube' }] });
    expect(followUp[1].content).toContain('play Kesariya on YouTube');
  });

  it('only accepts actions from the fixed lists', () => {
    expect(readIntentReply('{"action":"system","name":"volume-up"}')).toEqual({ type: 'system', action: 'volume-up' });
    expect(readIntentReply('{"action":"open","kind":"app","target":"Spotify"}')).toEqual({ type: 'open', target: 'spotify', browser: null, hint: 'app' });
    expect(readIntentReply('{"action":"open","kind":"site","target":"https://GitHub.com","browser":"Google Chrome"}')).toEqual({ type: 'open', target: 'github.com', browser: 'chrome', hint: 'site' });
    expect(readIntentReply('{"action":"open","kind":"settings","target":"bluetooth"}')).toEqual({ type: 'settings', page: 'bluetooth' });
    expect(readIntentReply('{"action":"search","service":"nowhere","query":"best laptops","browser":"edge"}')).toEqual({ type: 'search', engine: 'google', query: 'best laptops', browser: 'edge' });
    for (const bad of ['{"action":"system","name":"format"}', '{"action":"run","command":"del /s"}', '{"action":"play","query":""}', '{"action":"open","kind":"settings","target":"registry"}', '{"action":"open","kind":"folder","target":"C:\\\\Windows"}', '[1]', 'no json', 42]) expect(readIntentReply(bad), String(bad)).toBeNull();
  });

  it('only accepts text actions that were offered, and accepts answers with or without speech', () => {
    expect(readIntentReply('{"action":"text","id":"reply-no"}', { menuIds: ['reply-no'] })).toEqual({ type: 'menu', id: 'reply-no', gist: '' });
    expect(readIntentReply('{"action":"text","id":"reply-no"}')).toBeNull();
    expect(readIntentReply('{"action":"text","id":"reply-custom"}', { menuIds: ['reply-custom'] })).toBeNull();
    expect(readIntentReply('{"action":"text","id":"reply-custom","gist":"call me Monday"}', { menuIds: ['reply-custom'] })).toEqual({ type: 'menu', id: 'reply-custom', gist: 'call me Monday' });
    expect(readIntentReply('{"action":"answer"}', { voice: true })).toEqual({ type: 'answer' });
    expect(readIntentReply('{"action":"answer"}')).toEqual({ type: 'answer' });
    expect(readIntentReply('{"action":"ask","question":"Which song?"}', { voice: true })).toEqual({ type: 'ask', question: 'Which song?' });
    expect(readIntentReply('{"action":"ask","question":"Which song?"}')).toEqual({ type: 'ask', question: 'Which song?' });
    expect(readIntentReply('{"action":"forget"}')).toEqual({ type: 'forget' });
  });

  it('plays what the AI understood, not the filler words that were spoken', async () => {
    const { talk, openExternal, fetchText } = harness({ reply: { action: 'play', service: 'youtube', query: 'Kesariya', browser: null } });
    const result = await ask(talk, 'Okay so play this video over the YouTube I think so Kesariya okay');
    expect(result).toMatchObject({ handled: true, ok: true, type: 'play', understoodBy: 'ai' });
    expect(fetchText).toHaveBeenCalledWith('https://www.youtube.com/results?search_query=Kesariya');
    expect(openExternal).toHaveBeenCalledWith('https://www.youtube.com/watch?v=abcdefghijk');
  });

  it('plays music on Spotify when the AI says so', async () => {
    const { talk, openExternal } = harness({ reply: '```json\n{"action":"play","service":"Spotify","query":"Shape of You","browser":null}\n```' });
    expect(await ask(talk, 'play this music over the Spotify, Shape of You')).toMatchObject({ handled: true, ok: true, understoodBy: 'ai' });
    expect(openExternal).toHaveBeenCalledWith('https://open.spotify.com/search/Shape%20of%20You');
  });

  it('hands writing requests to the AI writer without trying the fixed phrases', async () => {
    const { talk, openExternal, launch } = harness({ reply: { action: 'none' } });
    // The fixed phrases alone would read this as "play <words> on YouTube".
    expect(await ask(talk, 'Play up the benefits in this paragraph')).toEqual({ handled: false, understoodBy: 'ai' });
    expect(openExternal).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });

  it('falls back to the fixed phrases when the AI cannot be reached, answers nonsense, or no provider is chosen', async () => {
    for (const reply of [new Error('offline'), 'Sure! I will play it.', { action: 'format-disk' }]) {
      const { talk, openExternal } = harness({ reply });
      expect(await ask(talk, 'Search for lo-fi music on YouTube')).toEqual({ handled: true, ok: true, type: 'search', message: 'Searched YouTube for “lo-fi music”' });
      expect(openExternal).toHaveBeenCalledWith('https://www.youtube.com/results?search_query=lo-fi%20music');
    }
    const { talk, understand, openExternal } = harness({ reply: { action: 'none' } });
    expect(await talk.run('Search for lo-fi music on YouTube')).toMatchObject({ handled: true, ok: true, type: 'search' });
    expect(understand).not.toHaveBeenCalled();
    expect(openExternal).toHaveBeenCalled();
  });

  it('still asks before a power action the AI understood, and never passes AI words to a shell', async () => {
    const { talk, launch, powershell } = harness({ reply: [{ action: 'power', name: 'shutdown' }, { action: 'play', service: 'spotify', query: '"; Remove-Item C:\\ -Recurse; "', browser: null }] });
    const result = await ask(talk, 'I am done for today, switch everything off');
    expect(result).toMatchObject({ handled: true, type: 'power', understoodBy: 'ai' });
    expect(result.confirm).toBeTruthy();
    expect(launch).not.toHaveBeenCalled();
    await ask(talk, 'play it');
    expect(powershell).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });
});

describe('AI command mode: say it instead of opening the quick menu', () => {
  it('drafts a reply to the selected message and offers to insert it', async () => {
    const { talk, menuRun, copy, show, insert } = harness({ reply: { action: 'text', id: 'reply-yes' } });
    const result = await ask(talk, 'tell them I am interested', 'Would you like to see our new catalogue?');
    expect(result).toMatchObject({ handled: true, ok: true, type: 'menu', understoodBy: 'ai' });
    expect(menuRun).toHaveBeenCalledWith({ kind: 'reply-yes', text: 'Would you like to see our new catalogue?', gist: undefined });
    expect(copy).toHaveBeenCalledWith('result of reply-yes');
    const prompt = show.mock.calls.map(call => call[0]).find(item => item.accept === 'Insert');
    expect(prompt?.body).toBe('result of reply-yes');
    expect(insert).not.toHaveBeenCalled(); // the reply goes where the user clicks, not over the message
    prompt?.onClick?.();
    await Promise.resolve();
    expect(insert).toHaveBeenCalledWith('result of reply-yes');
  });

  it('passes what the user wants to say for a reply in their own words', async () => {
    const { talk, menuRun } = harness({ reply: { action: 'text', id: 'reply-custom', gist: 'I can meet on Monday at 3' } });
    await ask(talk, 'reply that I can meet on Monday at 3', 'When are you free?');
    expect(menuRun).toHaveBeenCalledWith({ kind: 'reply-custom', text: 'When are you free?', gist: 'I can meet on Monday at 3' });
  });

  it('replaces the selection for rewrite and translate, and copies it when it cannot type', async () => {
    const typed = harness({ reply: { action: 'text', id: 'rewrite' } });
    expect((await ask(typed.talk, 'clean this up', 'teh text')).message).toContain('replaced');
    expect(typed.insert).toHaveBeenCalledWith('result of rewrite');
    const stuck = harness({ reply: { action: 'text', id: 'translate' }, insertFails: true });
    expect(await ask(stuck.talk, 'in English please', 'नमस्ते')).toMatchObject({ handled: true, ok: true });
    expect(stuck.copy).toHaveBeenCalledWith('result of translate');
  });

  it('reads the selection aloud through the voice engine', async () => {
    const { talk, speakSelection, menuRun } = harness({ reply: { action: 'text', id: 'podcast-short' } });
    expect(await ask(talk, 'explain this to me like a podcast', 'A long article')).toMatchObject({ handled: true, ok: true, type: 'speech' });
    expect(speakSelection).toHaveBeenCalledWith('podcast-short', 'A long article');
    expect(menuRun).not.toHaveBeenCalled();
  });

  it('runs an action straight from a direct shortcut, and says so when nothing is selected', async () => {
    const { talk, menuRun, show, understand } = harness();
    expect(await talk.runMenu('summarise', 'Some long text')).toMatchObject({ handled: true, ok: true, type: 'menu', message: 'result of summarise' });
    expect(menuRun).toHaveBeenCalledWith({ kind: 'summarise', text: 'Some long text', gist: undefined });
    expect(understand).not.toHaveBeenCalled();
    expect(await talk.runMenu('reply-yes', '   ')).toMatchObject({ handled: true, ok: false });
    expect(show.mock.calls.at(-1)?.[0].body).toContain('Select some text first');
    expect(await talk.runMenu('no-such-action', 'text')).toMatchObject({ ok: false });
    const known = [...MENU, ...SPEAK_ITEMS].map(item => item.id);
    expect(DIRECT_ACTIONS).toHaveLength(9);
    for (const id of DIRECT_ACTIONS) expect(known, id).toContain(id);
  });

  it('keeps the direct shortcuts on unless they were turned off', () => {
    expect(normalisePreferences(null).direct).toBe(true);
    expect(normalisePreferences({ enabled: false }).direct).toBe(true);
    expect(normalisePreferences({ direct: false }).direct).toBe(false);
  });
});

describe('AI command mode: a spoken conversation', () => {
  it('answers a question out loud instead of typing it', async () => {
    const { talk, answer, say, show, insert, stopSpeaking } = harness({ reply: { action: 'answer' }, voice: true });
    const result = await ask(talk, 'what is the capital of France');
    expect(result).toMatchObject({ handled: true, ok: true, type: 'answer', message: 'Paris is the capital of France.' });
    expect(answer).toHaveBeenCalledWith('p1', 'what is the capital of France', { history: [], selected: '' });
    expect(say).toHaveBeenCalledWith('Paris is the capital of France.');
    expect(insert).not.toHaveBeenCalled();
    const prompt = show.mock.calls.at(-1)?.[0];
    expect(prompt?.accept).toBe('Stop');
    prompt?.onClick?.();
    expect(stopSpeaking).toHaveBeenCalled();
  });

  it('shows answers without inserting or speaking when the voice is off', async () => {
    const { talk, answer, say } = harness({ reply: { action: 'answer' } });
    expect(await ask(talk, 'what is the capital of France')).toMatchObject({ handled: true, type:'answer', understoodBy: 'ai' });
    expect(answer).toHaveBeenCalled();
    expect(say).not.toHaveBeenCalled();
  });

  it('asks when it is not sure, opens the microphone, and uses the answer', async () => {
    const { talk, say, listen, understand, openExternal } = harness({ reply: [{ action: 'ask', question: 'Which song should I play?' }, { action: 'play', service: 'spotify', query: 'Kesariya', browser: null }], voice: true });
    expect(await ask(talk, 'play that song')).toMatchObject({ handled: true, ok: true, type: 'ask', message: 'Which song should I play?' });
    expect(say).toHaveBeenCalledWith('Which song should I play?');
    expect(listen).toHaveBeenCalledTimes(1);
    await ask(talk, 'Kesariya');
    const second = understand.mock.calls[1][1][1].content;
    expect(second).toContain('play that song');
    expect(second).toContain('Which song should I play?');
    expect(openExternal).toHaveBeenCalledWith('https://open.spotify.com/search/Kesariya');
    expect(say).toHaveBeenLastCalledWith(expect.stringContaining('Kesariya'));
  });

  it('remembers the last few turns for a few minutes, then starts fresh', async () => {
    const { talk, understand, clock } = harness({ reply: { action: 'play', service: 'youtube', query: 'Kesariya', browser: null } });
    await ask(talk, 'play Kesariya on YouTube');
    expect(talk.turns()).toHaveLength(1);
    await ask(talk, 'the live version');
    expect(understand.mock.calls[1][1][1].content).toContain('play Kesariya on YouTube');
    for (let index = 0; index < 8; index += 1) await ask(talk, `again ${index}`);
    expect(talk.turns()).toHaveLength(6);
    clock.now += MEMORY_MS + 1;
    expect(talk.turns()).toHaveLength(0);
    await ask(talk, 'and another');
    expect(understand.mock.calls.at(-1)?.[1][1].content).not.toContain('Earlier in this conversation');
  });

  it('forgets when asked to start over', async () => {
    const { talk, say } = harness({ reply: [{ action: 'play', service: 'youtube', query: 'Kesariya', browser: null }, { action: 'forget' }], voice: true });
    await ask(talk, 'play Kesariya on YouTube');
    expect(await ask(talk, 'forget that, start over')).toMatchObject({ handled: true, ok: true, type: 'forget' });
    expect(talk.turns()).toHaveLength(0);
    expect(say).toHaveBeenLastCalledWith('Okay, starting fresh.');
  });

  it('says what it did, stays quiet for media keys, and never fails because the voice did', async () => {
    const spoken = harness({ reply: { action: 'search', service: 'google', query: 'best laptops', browser: null }, voice: true });
    spoken.say.mockRejectedValueOnce(new Error('voice broke'));
    expect(await ask(spoken.talk, 'look up best laptops')).toMatchObject({ handled: true, ok: true, type: 'search' });
    expect(spoken.say).toHaveBeenCalledTimes(1);
    const quiet = harness({ reply: { action: 'system', name: 'volume-up' }, voice: true });
    await ask(quiet.talk, 'make it louder');
    expect(quiet.say).not.toHaveBeenCalled();
  });
});

describe('AI command mode: accurate like a search engine', () => {
  const { createVideoLookup } = require('../electron/pc-actions.cjs') as { createVideoLookup: (fetchText: (url: string) => Promise<string>) => (query: string) => Promise<{ id: string; title: string; corrected: string }> };
  const page = '"correctedQuery":{"runs":[{"text":"shape","italics":true},{"text":" of you ed "},{"text":"sheeran","italics":true}]},"x":1,"videoRenderer":{"videoId":"JGwWNGJdvx8","thumbnail":{},"title":{"runs":[{"text":"Ed Sheeran - Shape of You (Official \\"Music\\" Video)"}]}}';

  it('makes the AI say what it heard and what the user wants before it chooses', () => {
    const system = buildIntentMessages('play shap of you')[0].content;
    expect(system).toContain('"heard"');
    expect(system).toContain('"wants"');
    expect(system).toContain('Never drop part of what was asked');
    expect(readIntentReply('{"heard":"Play Shape of You by Ed Sheeran","wants":"Hear the song Shape of You.","action":"play","service":"youtube","query":"Shape of You Ed Sheeran","browser":null}')).toEqual({ type: 'play', engine: 'youtube', query: 'Shape of You Ed Sheeran', browser: null });
  });

  it('reads the real title and the corrected spelling from YouTube, and tries again after a failed request', async () => {
    const fetchText = vi.fn(async (_url: string) => page);
    fetchText.mockRejectedValueOnce(new Error('fetch failed'));
    expect(await createVideoLookup(fetchText)('shap of you ed shiran')).toEqual({ id: 'JGwWNGJdvx8', title: 'Ed Sheeran - Shape of You (Official "Music" Video)', corrected: 'shape of you ed sheeran' });
    expect(fetchText).toHaveBeenCalledTimes(2);
    expect(await createVideoLookup(async () => 'nothing here')('x')).toEqual({ id: '', title: '', corrected: '' });
  });

  it('plays the corrected video on YouTube and searches Spotify with the corrected spelling', async () => {
    const tube = harness({ reply: { heard: 'play shap of you ed shiran', wants: 'Hear the song.', action: 'play', service: 'youtube', query: 'shap of you ed shiran', browser: null } });
    tube.fetchText.mockResolvedValue(page);
    expect((await ask(tube.talk, 'play shap of you ed shiran')).message).toBe('Playing shape of you ed sheeran on YouTube');
    const named = harness({ reply: { action: 'play', service: 'youtube', query: 'Goat Sidhu Moose Wala', label: 'Goat by Sidhu Moose Wala', browser: null } });
    named.fetchText.mockResolvedValue(page);
    // Said back the short way, never as the full video title.
    expect((await ask(named.talk, 'play goat by sidhu moosewala')).message).toBe('Playing Goat by Sidhu Moose Wala on YouTube');
    expect(tube.openExternal).toHaveBeenCalledWith('https://www.youtube.com/watch?v=JGwWNGJdvx8');
    const spot = harness({ reply: { action: 'play', service: 'spotify', query: 'shap of you ed shiran', browser: null } });
    spot.fetchText.mockResolvedValue(page);
    await ask(spot.talk, 'play shap of you ed shiran on spotify');
    expect(spot.openExternal).toHaveBeenCalledWith('https://open.spotify.com/search/shape%20of%20you%20ed%20sheeran');
  });

  it('asks the AI once more before falling back to the fixed phrases', async () => {
    const { talk, understand, openExternal } = harness({ reply: [new Error('timeout'), { action: 'play', service: 'youtube', query: 'Kesariya', browser: null }] });
    expect(await ask(talk, 'put on that Kesariya one')).toMatchObject({ handled: true, ok: true, type: 'play', understoodBy: 'ai' });
    expect(understand).toHaveBeenCalledTimes(2);
    expect(openExternal).toHaveBeenCalledWith('https://www.youtube.com/watch?v=abcdefghijk');
  });
});

describe('AI command mode: reads a reply the model nested', () => {
  it('accepts the chosen reply inside "action" or "reply"', () => {
    const play = { type: 'play', engine: 'youtube', query: 'Despacito', browser: null, label: 'Despacito' };
    expect(readIntentReply('{"heard":"play Despacito","wants":"Play the song Despacito.","action":{"action":"play","service":"youtube","query":"Despacito","label":"Despacito","browser":null}}')).toEqual(play);
    expect(readIntentReply('{"heard":"play Despacito","wants":"Play it.","reply":{"action":"play","service":"youtube","query":"Despacito","label":"Despacito"}}')).toEqual(play);
    expect(readIntentReply('{"heard":"x","wants":"y","action":{"type":"system","name":"mute"}}')).toEqual({ type: 'system', action: 'mute' });
    // Nesting never widens what is allowed.
    expect(readIntentReply('{"action":{"action":"run","command":"del /s"}}')).toBeNull();
    expect(readIntentReply('{"action":{"action":"system","name":"format"}}')).toBeNull();
  });
});

describe('AI command mode: fast and never just declines', () => {
  it('runs exact volume, mute, screenshot and lock phrases at once, without the AI', async () => {
    const h = harness({ reply: { action: 'ask', question: 'What?' } });
    expect(await ask(h.talk, 'Volume up.')).toMatchObject({ handled: true, ok: true, type: 'system' });
    expect(await ask(h.talk, 'mute')).toMatchObject({ handled: true, ok: true, type: 'system' });
    expect(h.understand).not.toHaveBeenCalled();
    // Anything else is still read by the AI.
    await ask(h.talk, 'turn it up a bit, it is too quiet');
    expect(h.understand).toHaveBeenCalledTimes(1);
  });

  it('falls back to the fixed phrases when the reply cannot be used, and says what was wrong when asking again', async () => {
    const h = harness({ reply: 'sorry, no json here' });
    expect(await ask(h.talk, 'play Despacito')).toMatchObject({ handled: true, ok: true, type: 'play' });
    expect(h.understand).toHaveBeenCalledTimes(2);
    expect(h.understand.mock.calls[1][1].at(-1)?.content).toContain('could not be read');
  });

  it('does not ask again at once when the usage limit is reached', async () => {
    const limit = Object.assign(new Error('the AI provider’s usage limit is used up; it should work again in about a minute'), { code: 'rate-limit' });
    const h = harness({ reply: limit });
    const result = await ask(h.talk, 'tell me something interesting about owls');
    expect(h.understand).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ handled: true, ok: false });
    expect(result.message).toContain('usage limit');
  });
});

describe('AI command mode: works out web tasks by itself', () => {
  const linkedIn = 'https://www.linkedin.com/search/results/people/?keywords=Harvionyx%20founder';

  it('tells the AI to find the page itself, on any site, and to word what it says', () => {
    const system = buildIntentMessages('open the profile of the founder of Harvionyx on LinkedIn')[0].content;
    expect(system).toContain('"action":"web"');
    expect(system).toContain('on any site at all');
    expect(system).toContain('"say"');
  });

  it('opens the page the AI chose and speaks the AI’s own words', async () => {
    const { talk, openExternal, say } = harness({ voice: true, reply: { heard: 'Open the profile of the founder of Harvionyx on LinkedIn', wants: 'See the Harvionyx founder’s LinkedIn profile.', action: 'web', url: linkedIn, say: 'Here is LinkedIn’s search for the founder of Harvionyx', browser: null } });
    expect(await ask(talk, 'open the profile of the founder of Harvionics, okay, over the LinkedIn')).toMatchObject({ handled: true, ok: true, type: 'web', understoodBy: 'ai', message: 'Here is LinkedIn’s search for the founder of Harvionyx' });
    expect(openExternal).toHaveBeenCalledWith(linkedIn);
    expect(say).toHaveBeenCalledWith('Here is LinkedIn’s search for the founder of Harvionyx');
  });

  it('says where it went when the AI gave no wording', async () => {
    const { pcActions } = harness();
    expect(await pcActions.act({ type: 'web', url: linkedIn, browser: null })).toMatchObject({ ok: true, message: 'Opened linkedin.com' });
  });

  it('only ever opens a plain https page of a real site', () => {
    for (const url of ['file:///C:/Windows/system32/calc.exe', 'javascript:alert(1)', 'http://example.com/', 'https://user:pass@example.com/', 'https://192.168.1.1/', 'https://localhost/', 'https://example.com:8443/', 'ms-settings:', '']) {
      expect(readIntentReply(JSON.stringify({ action: 'web', url }))).toBeNull();
    }
    expect(readIntentReply(JSON.stringify({ action: 'web', url: linkedIn, browser: 'chrome' }))).toEqual({ type: 'web', url: linkedIn, browser: 'chrome' });
  });

  it('uses the AI’s wording for searches and things it opens too', async () => {
    const { talk, say } = harness({ voice: true, reply: { action: 'search', service: 'google', query: 'best pizza in Delhi', say: 'I looked up the best pizza in Delhi', browser: null } });
    expect(await ask(talk, 'find me the best pizza in Delhi')).toMatchObject({ ok: true, type: 'search', message: 'I looked up the best pizza in Delhi' });
    expect(say).toHaveBeenCalledWith('I looked up the best pizza in Delhi');
  });
});

describe('AI command mode: closes things, and asks instead of guessing', () => {
  it('offers closing, asking back and an honest "cannot" whether or not a voice is ready', () => {
    for (const voice of [true, false]) {
      const system = buildIntentMessages('close the ChatGPT', '', { voice })[0].content;
      expect(system).toContain('"action":"close"');
      expect(system).toContain('"action":"ask"');
      expect(system).toContain('"action":"cannot"');
      expect(system).toContain('Never pretend');
      expect(system).toContain('Be helpful first');
    }
  });

  it('closes the app the AI named and says so', async () => {
    const { talk, powershell, say } = harness({ voice: true, reply: { heard: 'Close ChatGPT', wants: 'Close the ChatGPT app.', action: 'close', target: 'ChatGPT', say: 'ChatGPT is closed' } });
    powershell.mockImplementation(async () => 'app\r\n');
    expect(await ask(talk, 'close the chat GPT')).toMatchObject({ handled: true, ok: true, type: 'close', understoodBy: 'ai', message: 'ChatGPT is closed' });
    expect(powershell).toHaveBeenCalledWith(expect.stringContaining("$w='chatgpt'"));
    expect(say).toHaveBeenCalledWith('ChatGPT is closed');
  });

  it('closes only the tab when the name is a page in a browser', async () => {
    const { pcActions, powershell } = harness();
    powershell.mockImplementation(async () => 'tab');
    expect(await pcActions.act({ type: 'close', target: 'chatgpt' })).toMatchObject({ ok: true, message: 'Closed the chatgpt tab' });
  });

  it('never claims it closed something that was not open', async () => {
    const { talk, powershell, say } = harness({ voice: true, reply: { action: 'close', target: 'ChatGPT', say: 'ChatGPT is closed' } });
    powershell.mockImplementation(async () => 'none');
    expect(await ask(talk, 'close ChatGPT')).toMatchObject({ handled: true, ok: false, type: 'close', message: 'I could not find chatgpt open on this PC' });
    expect(say).toHaveBeenCalledWith('I could not find chatgpt open on this PC');
  });

  it('keeps anything but letters and digits out of the command it runs', async () => {
    const { pcActions, powershell } = harness();
    powershell.mockImplementation(async () => 'none');
    await pcActions.act({ type: 'close', target: "x'; Remove-Item C:\ -Recurse; '" });
    expect(powershell).toHaveBeenCalledWith(expect.stringContaining("$w='xremoveitemcrecurse'"));
  });

  it('asks back when it did not understand, even with no voice', async () => {
    const { talk, show, openExternal } = harness({ reply: { action: 'ask', question: 'Sorry, I did not catch that. What would you like me to close?' } });
    expect(await ask(talk, 'close the uh that')).toMatchObject({ handled: true, type: 'ask', message: 'Sorry, I did not catch that. What would you like me to close?' });
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ body: 'Sorry, I did not catch that. What would you like me to close?' }));
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('says plainly when it cannot do something, and does nothing else', async () => {
    const { talk, say, openExternal, powershell } = harness({ voice: true, reply: { action: 'cannot', say: 'Sorry, I cannot delete files yet.' } });
    expect(await ask(talk, 'delete everything in my downloads')).toMatchObject({ handled: true, ok: false, type: 'cannot', message: 'Sorry, I cannot delete files yet.' });
    expect(say).toHaveBeenCalledWith('Sorry, I cannot delete files yet.');
    expect(openExternal).not.toHaveBeenCalled();
    expect(powershell).not.toHaveBeenCalled();
  });
});
