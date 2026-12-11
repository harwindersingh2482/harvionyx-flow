// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
type Intent = Record<string, unknown>;
type Done = { ok: boolean; message: string; ask?: boolean };
type Item = { id: string; kind: string; at: number; label: string; repeat: string; seconds?: number };
type Tasks = { act: (intent: Intent) => Promise<Done>; start: () => Promise<void>; stop: () => void; refresh: () => Promise<void>; list: () => Promise<Item[]> };
const { createAssistantTasks, readTaskReply, parseTask, calculate } = require('../electron/assistant-tasks.cjs') as {
  createAssistantTasks: (options: Record<string, unknown>) => Tasks;
  readTaskReply: (reply: unknown) => Intent | null;
  parseTask: (spoken: string) => Intent | null;
  calculate: (expression: string) => { value: number; shown: string };
};
const { createPcActions, buildIntentMessages, readIntentReply, parseAction } = require('../electron/pc-actions.cjs') as {
  createPcActions: (options: Record<string, unknown>) => { run: (text: string) => Promise<Record<string, unknown>>; act: (intent: Intent) => Promise<Record<string, unknown>> };
  buildIntentMessages: (text: string, selected?: string, options?: Record<string, unknown>) => { role: string; content: string }[];
  readIntentReply: (content: unknown) => Intent | null;
  parseAction: (text: string) => Intent | null;
};
const { createCommandConversation } = require('../electron/command-conversation.cjs') as {
  createCommandConversation: (options: Record<string, unknown>) => { run: (text: string, options?: Record<string, unknown>) => Promise<Record<string, unknown>> };
};

// Saturday 12 December 2026, 3:00 PM on this computer's clock.
const START = new Date(2026, 11, 12, 15, 0, 0, 0).getTime();
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute, 0, 0).getTime();

let dir = '';
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'syllorbit-tasks-')); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

function setup(extra: Record<string, unknown> = {}) {
  const clock = { now: START };
  const ring = vi.fn((_item: Item, _how: { missed: boolean }) => undefined);
  let pending: (() => void) | null = null;
  const tasks = createAssistantTasks({ file: path.join(dir, 'tasks.json'), io: fs, ring, now: () => clock.now, setTimer: (run: () => void) => { pending = run; return 1; }, clearTimer: () => { pending = null; }, ...extra });
  // Moves the clock and lets the scheduler look at it, as its timer would.
  const advance = async (ms: number) => { clock.now += ms; const run = pending; pending = null; run?.(); await tasks.list(); };
  return { tasks, ring, clock, advance };
}

describe('assistant tasks: understanding what was asked', () => {
  it('takes the clock time as spoken and works out the hour itself', () => {
    expect(readTaskReply({ action: 'alarm', time: '7:30', ampm: 'am', date: null, repeat: 'once', label: 'gym' })).toEqual({ type: 'alarm', hour: 7, minute: 30, day: null, repeat: 'once', label: 'gym' });
    expect(readTaskReply({ action: 'alarm', time: '12:00', ampm: 'am' })).toMatchObject({ hour: 0, minute: 0 });
    expect(readTaskReply({ action: 'alarm', time: '12:15', ampm: 'pm' })).toMatchObject({ hour: 12, minute: 15 });
    expect(readTaskReply({ action: 'alarm', time: '19:30', ampm: null, date: 'tomorrow', repeat: 'daily' })).toMatchObject({ hour: 19, minute: 30, day: 'tomorrow', repeat: 'daily' });
  });

  it('asks instead of guessing morning or evening, a missing time, or a day that does not exist', () => {
    expect(readTaskReply({ action: 'alarm', time: '7', ampm: null })).toEqual({ type: 'ask', question: 'Is that 7:00 in the morning or in the evening?' });
    expect(readTaskReply({ action: 'alarm', time: null })).toMatchObject({ type: 'ask' });
    expect(readTaskReply({ action: 'alarm', time: '25:00' })).toMatchObject({ type: 'ask' });
    expect(readTaskReply({ action: 'alarm', time: '7:00', ampm: 'am', date: '2027-02-31' })).toMatchObject({ type: 'ask' });
    expect(readTaskReply({ action: 'timer', minutes: 0 })).toMatchObject({ type: 'ask' });
    expect(readTaskReply({ action: 'timer', hours: 30 })).toMatchObject({ type: 'ask' });
    expect(readTaskReply({ action: 'reminder', text: 'call the bank' })).toEqual({ type: 'ask', question: 'When should I remind you?' });
    expect(readTaskReply({ action: 'reminder', text: '', time: '5:00', ampm: 'pm' })).toMatchObject({ type: 'ask' });
    expect(readTaskReply({ action: 'level', what: 'volume', percent: 400 })).toMatchObject({ type: 'ask' });
  });

  it('reads timers, reminders, facts, sums, levels and notes, and nothing outside the list', () => {
    expect(readTaskReply({ action: 'timer', hours: 1, minutes: '30', seconds: 0 })).toEqual({ type: 'timer', seconds: 5400, label: '' });
    expect(readTaskReply({ action: 'reminder', text: 'call the bank', after: { minutes: 20 } })).toEqual({ type: 'reminder', text: 'call the bank', seconds: 1200 });
    expect(readTaskReply({ action: 'reminder', text: 'call the bank', time: '5:00', ampm: 'pm', date: null })).toEqual({ type: 'reminder', text: 'call the bank', hour: 17, minute: 0, day: null });
    expect(readTaskReply({ action: 'tell', what: 'battery' })).toEqual({ type: 'tell', what: 'battery' });
    expect(readTaskReply({ action: 'level', what: 'brightness', percent: 70 })).toEqual({ type: 'level', what: 'brightness', percent: 70 });
    expect(readTaskReply({ action: 'schedule', do: 'cancel', which: 'alarms', all: true })).toMatchObject({ type: 'schedule', do: 'cancel', which: 'alarm', all: true });
    for (const bad of [{ action: 'tell', what: 'weather' }, { action: 'schedule', do: 'wipe', which: 'alarm' }, { action: 'level', what: 'fan', percent: 10 }, { action: 'run', command: 'del' }, null, 'alarm']) expect(readTaskReply(bad)).toBeNull();
  });

  it('offers the tasks to the AI with the clock, and reads its reply through the same checks', () => {
    const [system, user] = buildIntentMessages('set an alarm for 7', '', { now: START });
    for (const action of ['alarm', 'timer', 'reminder', 'schedule', 'tell', 'calculate', 'level', 'note']) expect(system.content).toContain(`"action":"${action}"`);
    expect(system.content).toContain('never guess a time');
    expect(user.content).toContain('Saturday 2026-12-12, 15:00');
    expect(readIntentReply('{"heard":"Set an alarm for 7 AM","wants":"An alarm at 7 in the morning.","action":"alarm","time":"7:00","ampm":"am","date":null,"repeat":"once","label":""}')).toEqual({ type: 'alarm', hour: 7, minute: 0, day: null, repeat: 'once', label: '' });
    expect(readIntentReply('{"action":"alarm","time":"7:00","ampm":null}')).toMatchObject({ type: 'ask' });
    expect(readIntentReply('{"action":"calculate","expression":"12*15"}')).toEqual({ type: 'calculate', expression: '12*15' });
  });

  it('understands the plain phrases without any AI', () => {
    expect(parseAction('Set an alarm for 7 am')).toMatchObject({ type: 'alarm', hour: 7, minute: 0, day: null });
    expect(parseAction('Wake me up at 6:30 tomorrow morning.')).toMatchObject({ type: 'alarm', hour: 6, minute: 30, day: 'tomorrow' });
    expect(parseAction('set an alarm for 12 at night')).toMatchObject({ type: 'alarm', hour: 0 });
    expect(parseAction('set an alarm for 7')).toMatchObject({ type: 'ask' });
    expect(parseAction('set an alarm')).toMatchObject({ type: 'ask' });
    expect(parseAction('set a timer for 10 minutes')).toEqual({ type: 'timer', seconds: 600, label: '' });
    expect(parseAction('an hour and a half timer')).toMatchObject({ type: 'timer', seconds: 5400 });
    expect(parseAction('remind me to call mom in 20 minutes')).toEqual({ type: 'reminder', text: 'Call mom', seconds: 1200 });
    expect(parseAction('remind me at 5 pm to send the report')).toMatchObject({ type: 'reminder', text: 'Send the report', hour: 17 });
    expect(parseAction('remind me to buy milk')).toEqual({ type: 'ask', question: 'When should I remind you?' });
    expect(parseAction('What time is it?')).toEqual({ type: 'tell', what: 'time' });
    expect(parseAction('cancel my 7 am alarm')).toMatchObject({ type: 'schedule', do: 'cancel', which: 'alarm', all: false, clock: { hour: 7, minute: 0 } });
    expect(parseAction('cancel all alarms')).toMatchObject({ do: 'cancel', all: true });
    expect(parseAction('set the volume to 40 percent')).toEqual({ type: 'level', what: 'volume', percent: 40 });
    expect(parseAction('what is 15 percent of 200')).toMatchObject({ type: 'calculate' });
    // Ordinary requests keep their meaning.
    expect(parseAction('open notepad')).toMatchObject({ type: 'open', target: 'notepad' });
    expect(parseAction('what is the capital of France')).toBeNull();
    expect(parseTask('write a note to John about the delay')).toBeNull();
  });
});

describe('assistant tasks: sums are worked out here, not by the AI', () => {
  it('follows the usual order and brackets', () => {
    expect(calculate('12*15').value).toBe(180);
    expect(calculate('(1200*18)/100').value).toBe(216);
    expect(calculate('2+3*4').value).toBe(14);
    expect(calculate('2^10 - 4/8').value).toBe(1023.5);
    expect(calculate('-(3+2)*2').value).toBe(-10);
    expect(calculate('1,250 × 4').value).toBe(5000);
    expect(calculate('0.1+0.2').value).toBe(0.3);
  });

  it('refuses anything that is not a sum', () => {
    for (const bad of ['process.exit()', '2+', '(2+3', '2**3', 'alert(1)', '', '1/0']) expect(() => calculate(bad), bad).toThrow();
  });

  it('says the worked sum', async () => {
    const { tasks } = setup();
    expect(await tasks.act({ type: 'calculate', expression: '(200*15/100)' })).toEqual({ ok: true, message: '(200 × 15 ÷ 100) = 30' });
    expect(await tasks.act({ type: 'calculate', expression: '5/0' })).toMatchObject({ ok: false });
  });
});

describe('assistant tasks: alarms, timers and reminders really happen', () => {
  it('sets an alarm for the next time that hour comes round and says exactly when', async () => {
    const { tasks } = setup();
    // 7:00 has passed today, so it is tomorrow; 8:00 PM is still to come today.
    expect(await tasks.act({ type: 'alarm', hour: 7, minute: 0, day: null, repeat: 'once', label: '' })).toEqual({ ok: true, message: 'Alarm set for 7:00 AM tomorrow, Sunday 13 December.' });
    expect(await tasks.act({ type: 'alarm', hour: 20, minute: 0, day: null, repeat: 'once', label: 'call' })).toEqual({ ok: true, message: 'Alarm “call” set for 8:00 PM today.' });
    const list = await tasks.list();
    expect(list.map(item => item.at)).toEqual([at(12, 20), at(13, 7)]);
    // It is on disk, not only in memory.
    const saved = JSON.parse(await fs.readFile(path.join(dir, 'tasks.json'), 'utf8')) as { items: Item[] };
    expect(saved.items).toHaveLength(2);
  });

  it('says so honestly when the time has passed or the alarm is already there', async () => {
    const { tasks } = setup();
    expect(await tasks.act({ type: 'alarm', hour: 9, minute: 0, day: 'today', repeat: 'once', label: '' })).toMatchObject({ ok: false, message: expect.stringContaining('already passed today') });
    expect(await tasks.act({ type: 'alarm', hour: 9, minute: 0, day: '2026-01-01', repeat: 'once', label: '' })).toMatchObject({ ok: false });
    await tasks.act({ type: 'alarm', hour: 7, minute: 0, day: null, repeat: 'once', label: '' });
    expect(await tasks.act({ type: 'alarm', hour: 7, minute: 0, day: 'tomorrow', repeat: 'once', label: '' })).toMatchObject({ ok: true, message: expect.stringContaining('already have an alarm') });
    expect(await tasks.list()).toHaveLength(1);
  });

  it('never says an alarm is set when it could not be saved', async () => {
    const broken = { ...fs, writeFile: async () => { throw new Error('disk full'); } };
    const { tasks } = setup({ io: broken });
    const result = await tasks.act({ type: 'alarm', hour: 7, minute: 0, day: null, repeat: 'once', label: '' });
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain('set for');
  });

  it('rings a timer when it is due and not before', async () => {
    const { tasks, ring, advance } = setup();
    await tasks.start();
    expect(await tasks.act({ type: 'timer', seconds: 600, label: '' })).toEqual({ ok: true, message: 'Timer set for 10 minutes. It ends at 3:10 PM.' });
    await advance(9 * 60 * 1000);
    expect(ring).not.toHaveBeenCalled();
    expect((await tasks.act({ type: 'schedule', do: 'list', which: 'timer', all: false, match: '' })).message).toBe('You have 1 timer: 10 minutes with 1 minute left.');
    await advance(60 * 1000);
    expect(ring).toHaveBeenCalledTimes(1);
    expect(ring.mock.calls[0][0]).toMatchObject({ kind: 'timer', seconds: 600 });
    expect(ring.mock.calls[0][1]).toEqual({ missed: false });
    expect(await tasks.list()).toHaveLength(0);
  });

  it('keeps a daily alarm for the next day after it rings', async () => {
    const { tasks, ring, advance } = setup();
    await tasks.start();
    expect((await tasks.act({ type: 'alarm', hour: 16, minute: 0, day: null, repeat: 'daily', label: '' })).message).toBe('Daily alarm set for 4:00 PM, starting today.');
    await advance(60 * 60 * 1000);
    expect(ring).toHaveBeenCalledTimes(1);
    expect((await tasks.list()).map(item => item.at)).toEqual([at(13, 16)]);
  });

  it('survives a restart, and reports what was missed while the app was closed', async () => {
    const first = setup();
    await first.tasks.act({ type: 'reminder', text: 'Call the bank', seconds: 1200 });
    await first.tasks.act({ type: 'alarm', hour: 7, minute: 0, day: null, repeat: 'once', label: '' });
    first.tasks.stop();
    const second = setup();
    second.clock.now = START + 2 * 60 * 60 * 1000;
    await second.tasks.start();
    expect(second.ring).toHaveBeenCalledTimes(1);
    expect(second.ring.mock.calls[0][0]).toMatchObject({ kind: 'reminder', label: 'Call the bank' });
    expect(second.ring.mock.calls[0][1]).toEqual({ missed: true });
    expect((await second.tasks.list()).map(item => item.kind)).toEqual(['alarm']);
  });

  it('lists what is set and cancels the right one, asking when more than one fits', async () => {
    const { tasks } = setup();
    const list = { type: 'schedule', do: 'list', which: 'alarm', all: false, match: '' };
    expect((await tasks.act(list)).message).toBe('You have no alarms set.');
    expect(await tasks.act({ type: 'schedule', do: 'cancel', which: 'alarm', all: false, match: '' })).toMatchObject({ ok: false, message: 'You have no alarms to cancel.' });
    await tasks.act({ type: 'alarm', hour: 7, minute: 0, day: null, repeat: 'once', label: '' });
    await tasks.act({ type: 'alarm', hour: 20, minute: 0, day: null, repeat: 'once', label: '' });
    await tasks.act({ type: 'reminder', text: 'Call the bank', hour: 17, minute: 0, day: null });
    expect((await tasks.act(list)).message).toBe('You have 2 alarms: 8:00 PM today and 7:00 AM tomorrow, Sunday 13 December.');
    expect((await tasks.act({ ...list, which: 'all' })).message).toBe('You have a reminder for “Call the bank” at 5:00 PM today, an alarm for 8:00 PM today and an alarm for 7:00 AM tomorrow, Sunday 13 December.');
    const unsure = await tasks.act({ type: 'schedule', do: 'cancel', which: 'alarm', all: false, match: '' });
    expect(unsure).toMatchObject({ ok: true, ask: true });
    expect(await tasks.list()).toHaveLength(3);
    expect((await tasks.act({ type: 'schedule', do: 'cancel', which: 'alarm', all: false, clock: { hour: 7, minute: 0, sure: true }, match: '' })).message).toBe('Cancelled your alarm for 7:00 AM tomorrow, Sunday 13 December.');
    expect((await tasks.act({ type: 'schedule', do: 'cancel', which: 'reminder', all: false, match: 'bank' })).message).toContain('Cancelled your reminder');
    expect((await tasks.list()).map(item => item.at)).toEqual([at(12, 20)]);
    expect(await tasks.act({ type: 'schedule', do: 'cancel', which: 'alarm', all: false, clock: { hour: 9, minute: 0, sure: true }, match: '' })).toMatchObject({ ok: false });
  });
});

describe('assistant tasks: facts come from the computer', () => {
  it('reads the time and date from the clock', async () => {
    const { tasks } = setup();
    expect(await tasks.act({ type: 'tell', what: 'time' })).toEqual({ ok: true, message: 'It is 3:00 PM.' });
    expect(await tasks.act({ type: 'tell', what: 'date' })).toEqual({ ok: true, message: 'Today is Saturday, 12 December 2026.' });
  });

  it('reads the battery, and says so when there is none or it cannot be read', async () => {
    expect(await setup({ battery: async () => ({ percent: 95, charging: true }) }).tasks.act({ type: 'tell', what: 'battery' })).toEqual({ ok: true, message: 'The battery is at 95% and plugged in.' });
    expect((await setup({ battery: async () => null }).tasks.act({ type: 'tell', what: 'battery' })).message).toContain('no battery');
    expect(await setup().tasks.act({ type: 'tell', what: 'battery' })).toMatchObject({ ok: false });
    expect(await setup({ battery: async () => { throw new Error('Windows could not complete that action'); } }).tasks.act({ type: 'tell', what: 'battery' })).toEqual({ ok: false, message: 'Windows could not complete that action' });
  });

  it('reports the level the computer ended up at, and failure as failure', async () => {
    const setBrightness = vi.fn(async (_percent: number) => 68);
    expect(await setup({ setBrightness }).tasks.act({ type: 'level', what: 'brightness', percent: 70 })).toEqual({ ok: true, message: 'The brightness is now at 68%.' });
    expect(setBrightness).toHaveBeenCalledWith(70);
    expect(await setup({ setVolume: async () => undefined }).tasks.act({ type: 'level', what: 'volume', percent: 40 })).toEqual({ ok: true, message: 'Set the volume to about 40%.' });
    expect(await setup({ setBrightness: async () => { throw new Error('Windows cannot change the brightness of this screen.'); } }).tasks.act({ type: 'level', what: 'brightness', percent: 70 })).toMatchObject({ ok: false });
  });

  it('saves a note, and does not claim to when it could not', async () => {
    const saveNote = vi.fn(async (_text: string) => undefined);
    expect(await setup({ saveNote }).tasks.act({ type: 'note', text: 'The gate code is 4471' })).toEqual({ ok: true, message: 'Saved to your notes.' });
    expect(saveNote).toHaveBeenCalledWith('The gate code is 4471');
    expect(await setup({ saveNote: async () => { throw new Error('The scratchpad holds up to 50 notes; delete one first'); } }).tasks.act({ type: 'note', text: 'x' })).toMatchObject({ ok: false, message: expect.stringContaining('50 notes') });
  });
});

describe('assistant tasks: in AI command mode', () => {
  function talking(reply: unknown, voice = false) {
    const { tasks } = setup();
    const pcActions = createPcActions({ openExternal: vi.fn(), launch: vi.fn(), powershell: vi.fn(async () => ''), openPath: async () => '', getPath: (name: string) => name, exists: () => false, env: { SystemRoot: 'C:\\Windows' }, tasks });
    const understand = vi.fn(async (_providerId: string, _messages: { role: string; content: string }[]) => (reply instanceof Error ? Promise.reject(reply) : JSON.stringify(reply)));
    const say = vi.fn(async (_text: string) => undefined);
    const show = vi.fn((_prompt: { title: string; body: string }) => undefined);
    const listen = vi.fn();
    const talk = createCommandConversation({ pcActions, understand, answer: vi.fn(), menu: { menu: async () => [], run: vi.fn() }, say, voiceReady: async () => voice, insert: vi.fn(), copy: vi.fn(), show, listen, now: () => START });
    return { talk, tasks, understand, say, show, listen };
  }

  it('sets the alarm the AI understood and says what the computer really did, not what the AI claimed', async () => {
    const h = talking({ heard: 'Set an alarm for 7 AM', wants: 'An alarm at seven in the morning.', action: 'alarm', time: '7:00', ampm: 'am', date: null, repeat: 'once', label: '', say: 'Your alarm is set for 9 PM' }, true);
    const result = await h.talk.run('set the alarm for seven a m okay', { providerId: 'p1' });
    expect(result).toMatchObject({ handled: true, ok: true, type: 'alarm', understoodBy: 'ai', message: 'Alarm set for 7:00 AM tomorrow, Sunday 13 December.' });
    expect(h.say).toHaveBeenCalledWith('Alarm set for 7:00 AM tomorrow, Sunday 13 December.');
    expect(h.show).toHaveBeenCalledWith(expect.objectContaining({ body: 'Alarm set for 7:00 AM tomorrow, Sunday 13 December.' }));
    expect(await h.tasks.list()).toHaveLength(1);
    expect(h.understand.mock.calls[0][1][1].content).toContain('Saturday 2026-12-12, 15:00');
  });

  it('asks morning or evening and sets nothing until it knows', async () => {
    const h = talking({ action: 'alarm', time: '7', ampm: null, date: null }, true);
    expect(await h.talk.run('set an alarm for 7', { providerId: 'p1' })).toMatchObject({ handled: true, type: 'ask', message: 'Is that 7:00 in the morning or in the evening?' });
    expect(h.listen).toHaveBeenCalled();
    expect(await h.tasks.list()).toHaveLength(0);
  });

  it('still sets a timer when the AI cannot be reached', async () => {
    const h = talking(new Error('offline'));
    expect(await h.talk.run('Set a timer for 10 minutes', { providerId: 'p1' })).toMatchObject({ handled: true, ok: true, type: 'timer', message: 'Timer set for 10 minutes. It ends at 3:10 PM.' });
    expect(await h.tasks.list()).toHaveLength(1);
  });

  it('says a task is unavailable rather than pretending, when the scheduler is missing', async () => {
    const pcActions = createPcActions({ openExternal: vi.fn(), launch: vi.fn(), powershell: vi.fn(), openPath: async () => '', getPath: (name: string) => name, exists: () => false, env: {} });
    expect(await pcActions.run('set a timer for 10 minutes')).toMatchObject({ handled: true, ok: false, type: 'timer' });
  });

});

describe('stopping one that is ringing', () => {
  it('silences a ringing alarm instead of saying there is none', async () => {
    const silence = vi.fn(() => 1);
    let live = 'alarm';
    const { tasks } = setup({ ringing: () => live, silence });
    expect(await tasks.act({ type: 'schedule', do: 'cancel', which: 'alarm', all: false, match: '' })).toMatchObject({ ok: true, message: 'Alarm stopped.' });
    expect(silence).toHaveBeenCalledTimes(1);
    live = '';
    expect(await tasks.act({ type: 'schedule', do: 'cancel', which: 'alarm', all: false, match: '' })).toMatchObject({ ok: false, message: 'You have no alarms to cancel.' });
    expect(silence).toHaveBeenCalledTimes(1);
  });
});
