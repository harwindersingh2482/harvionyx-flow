import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
type Result = { handled: boolean; ok?: boolean; type?: string; message?: string; understoodBy?: string; confirm?: { title: string } };
const { createMacActions } = require('../electron/mac-support.cjs') as { createMacActions: (options: Record<string, unknown>) => { run: (text: string) => Promise<Result>; act: (intent: Record<string, unknown>) => Promise<Result> } };
const { createCommandConversation } = require('../electron/command-conversation.cjs') as { createCommandConversation: (options: Record<string, unknown>) => { run: (text: string, options?: { selected?: string; providerId?: string }) => Promise<Result> } };

function harness(reply: unknown) {
  const run = vi.fn(async (_file: string, _args: string[]) => '');
  const openExternal = vi.fn(async (_url: string) => undefined);
  const fetchText = vi.fn(async (_url: string) => '"videoRenderer":{"videoId":"abcdefghijk"');
  const pcActions = createMacActions({ run, openExternal, fetchText, openPath: async () => '', getPath: (name: string) => `/Users/me/${name}` });
  const say = vi.fn(async (_text: string) => undefined);
  const talk = createCommandConversation({ pcActions, understand: async () => JSON.stringify(reply), answer: async () => 'An answer.', menu: { menu: async () => [], run: async () => '' }, say, voiceReady: async () => true, insert: async () => undefined, copy: () => undefined });
  return { talk, pcActions, run, openExternal, fetchText, say };
}

describe('AI command mode on the Mac', () => {
  it('plays what the AI understood and says so', async () => {
    const { talk, openExternal, say } = harness({ action: 'play', service: 'youtube', query: 'Kesariya', browser: null });
    expect(await talk.run('okay play this video over the YouTube, Kesariya', { providerId: 'p1' })).toMatchObject({ handled: true, ok: true, type: 'play', understoodBy: 'ai' });
    expect(openExternal).toHaveBeenCalledWith('https://www.youtube.com/watch?v=abcdefghijk');
    expect(say).toHaveBeenCalledWith(expect.stringContaining('Kesariya'));
  });

  it('opens a Mac app the AI named', async () => {
    const { talk, run } = harness({ action: 'open', kind: 'app', target: 'Spotify' });
    expect(await talk.run('get my music app up', { providerId: 'p1' })).toMatchObject({ handled: true, ok: true });
    expect(run).toHaveBeenCalledWith('/usr/bin/open', ['-a', expect.stringMatching(/spotify/i)]);
  });

  it('opens the web page the AI worked out and says it in the AI’s words', async () => {
    const url = 'https://www.linkedin.com/search/results/people/?keywords=Harvionyx%20founder';
    const { talk, openExternal, say } = harness({ action: 'web', url, say: 'Here is LinkedIn’s search for the founder of Harvionyx', browser: null });
    expect(await talk.run('open the profile of the founder of Harvionyx on LinkedIn', { providerId: 'p1' })).toMatchObject({ handled: true, ok: true, type: 'web' });
    expect(openExternal).toHaveBeenCalledWith(url);
    expect(say).toHaveBeenCalledWith('Here is LinkedIn’s search for the founder of Harvionyx');
  });

  it('quits an open Mac app, and says so honestly when it is not open', async () => {
    const open = harness({ action: 'close', target: 'ChatGPT', say: 'ChatGPT is closed' });
    expect(await open.talk.run('close the chat GPT', { providerId: 'p1' })).toMatchObject({ handled: true, ok: true, type: 'close', message: 'ChatGPT is closed' });
    expect(open.run).toHaveBeenCalledWith('/usr/bin/osascript', ['-e', expect.stringContaining('name contains "chatgpt"')]);
    const shut = harness({ action: 'close', target: 'ChatGPT', say: 'ChatGPT is closed' });
    shut.run.mockRejectedValue(new Error('not open'));
    expect(await shut.talk.run('close the chat GPT', { providerId: 'p1' })).toMatchObject({ handled: true, ok: false, message: 'I could not find chatgpt open on this Mac' });
  });

  it('asks before a power action and keeps the fixed phrases working', async () => {
    const { talk, pcActions, run } = harness({ action: 'power', name: 'shutdown' });
    const result = await talk.run('switch everything off', { providerId: 'p1' });
    expect(result.confirm?.title).toContain('this Mac');
    expect(run).not.toHaveBeenCalled();
    expect(await pcActions.run('search for lo-fi music on YouTube')).toMatchObject({ handled: true, ok: true, type: 'search' });
    expect(await pcActions.run('write an email to John')).toEqual({ handled: false });
  });
});

describe('assistant tasks on the Mac', () => {
  function withTasks(reply: unknown, done: Record<string, unknown> = { ok: true, message: 'Alarm set for 7:00 AM tomorrow.' }) {
    const tasks = { act: vi.fn(async (_intent: Record<string, unknown>) => done) };
    const run = vi.fn(async (_file: string, _args: string[]) => '');
    const pcActions = createMacActions({ run, tasks, openExternal: async () => undefined, openPath: async () => '', getPath: (name: string) => `/Users/me/${name}` });
    const say = vi.fn(async (_text: string) => undefined);
    const talk = createCommandConversation({ pcActions, understand: async () => JSON.stringify(reply), answer: async () => 'An answer.', menu: { menu: async () => [], run: async () => '' }, say, voiceReady: async () => true, insert: async () => undefined, copy: () => undefined });
    return { talk, pcActions, tasks, say, run };
  }

  it('sets an alarm and says what was really saved, not what the AI claimed', async () => {
    const { talk, tasks, say } = withTasks({ action: 'alarm', time: '7:00', ampm: 'am', date: 'tomorrow', say: 'Your alarm is set for 9 PM' });
    expect(await talk.run('wake me up at seven tomorrow morning', { providerId: 'p1' })).toMatchObject({ handled: true, ok: true, type: 'alarm', message: 'Alarm set for 7:00 AM tomorrow.' });
    expect(tasks.act).toHaveBeenCalledWith(expect.objectContaining({ type: 'alarm', hour: 7, minute: 0 }));
    expect(say).toHaveBeenCalledWith('Alarm set for 7:00 AM tomorrow.');
  });

  it('asks morning or evening instead of guessing, and sets nothing', async () => {
    const { talk, tasks } = withTasks({ action: 'alarm', time: '7:00', ampm: null, date: null });
    expect(await talk.run('set an alarm for 7', { providerId: 'p1' })).toMatchObject({ handled: true, ok: true, type: 'ask', message: expect.stringContaining('morning') });
    expect(tasks.act).not.toHaveBeenCalled();
  });

  it('understands the plain phrases without the AI', async () => {
    const { pcActions, tasks } = withTasks(null, { ok: true, message: 'Timer set for 10 minutes.' });
    expect(await pcActions.run('set a timer for 10 minutes')).toMatchObject({ handled: true, ok: true, type: 'timer', message: 'Timer set for 10 minutes.' });
    expect(tasks.act).toHaveBeenCalledWith(expect.objectContaining({ type: 'timer', seconds: 600 }));
  });

  it('reports a failure as a failure', async () => {
    const { pcActions } = withTasks(null, { ok: false, message: 'I could not save that alarm.' });
    expect(await pcActions.run('set an alarm for 7 am')).toMatchObject({ handled: true, ok: false, message: 'I could not save that alarm.' });
  });

  it('says so when the scheduler is not there', async () => {
    const pcActions = createMacActions({ run: async () => '', openExternal: async () => undefined, openPath: async () => '', getPath: () => '' });
    expect(await pcActions.run('set a timer for 5 minutes')).toMatchObject({ handled: true, ok: false });
  });
});
