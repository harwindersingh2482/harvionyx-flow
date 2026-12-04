import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { labelSpeakers, parseTranscriptLine, pickLiveModel, stampOf, audioMimeFor } from '../src/ui/meeting-tools';
import { formatMeetingTranscript } from '../src/ui/MeetingNotesPage';

const require = createRequire(import.meta.url);
const { detectMeeting, createMeetingDetector } = require('../electron/meeting-detect.cjs');
const { parseActionJSON, rankNotes, createMeetingNotesAI } = require('../electron/meeting-notes-ai.cjs');
const { createMeetingNotesStore } = require('../electron/meeting-notes-store.cjs');
const { importRecordingFile, detectAudioExtension } = require('../electron/import-audio.cjs');

function memoryFs() {
  const files = new Map<string, string>();
  return {
    async readFile(p: string) { if (!files.has(p)) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return files.get(p)!; },
    async writeFile(p: string, v: string) { files.set(p, v); },
    async rename(a: string, b: string) { files.set(b, files.get(a)!); files.delete(a); },
    async mkdir() {},
  };
}

describe('meeting detection', () => {
  it('recognises meeting windows and ignores ordinary ones', () => {
    expect(detectMeeting({ process: 'Zoom.exe', title: 'Zoom Meeting' })?.app).toBe('Zoom');
    expect(detectMeeting({ process: 'ms-teams.exe', title: 'Weekly sync | Meeting | Microsoft Teams' })?.app).toBe('Teams');
    expect(detectMeeting({ process: 'chrome.exe', title: 'Meet - abc-defg-hij - Google Chrome' })?.app).toBe('Google Meet');
    expect(detectMeeting({ process: 'chrome.exe', title: 'Inbox - Gmail' })).toBeNull();
    expect(detectMeeting({ process: 'ms-teams.exe', title: 'Chat | Microsoft Teams' })).toBeNull();
    expect(detectMeeting(null)).toBeNull();
  });

  it('prompts once per meeting, stays quiet while recording, and can be switched off', async () => {
    let clock = 0; const notify = vi.fn(); const onAccept = vi.fn(); let busy = false;
    const intervals: Array<() => void> = []; const clear = vi.fn();
    const detector = createMeetingDetector({ getForeground: async () => ({ process: 'zoom.exe', title: 'Zoom Meeting' }), notify, onAccept, isBusy: () => busy, now: () => clock, setIntervalFn: (fn: () => void) => { intervals.push(fn); return 1; }, clearIntervalFn: clear });
    detector.setEnabled(true);
    expect(detector.isEnabled()).toBe(true);
    await detector.check(); await detector.check();
    expect(notify).toHaveBeenCalledOnce();
    notify.mock.calls[0][0].onClick();
    expect(onAccept).toHaveBeenCalledWith(expect.objectContaining({ app: 'Zoom' }));
    clock = 31 * 60 * 1000; busy = true; await detector.check();
    expect(notify).toHaveBeenCalledOnce();
    busy = false; await detector.check();
    expect(notify).toHaveBeenCalledTimes(2);
    detector.setEnabled(false);
    expect(clear).toHaveBeenCalled(); expect(detector.isEnabled()).toBe(false);
  });
});

describe('meeting AI helpers', () => {
  it('reads action items from a JSON reply and rejects junk', () => {
    expect(parseActionJSON('Here you go:\n[{"task":"Send deck","owner":"Maya","due":"Friday"},{"task":""},{"owner":"x"}]')).toEqual([{ text: 'Send deck', owner: 'Maya', due: 'Friday' }]);
    expect(() => parseActionJSON('no list here')).toThrow(/task list/);
    expect(() => parseActionJSON('[not json]')).toThrow(/could not be read/);
  });

  it('ranks the most related meetings first', () => {
    const notes = [{ id: 'a', title: 'Hiring', transcript: 'interview loop', summary: '', thoughts: '' }, { id: 'b', title: 'Pricing review', transcript: 'pricing tiers and pricing pages', summary: '', thoughts: '' }, { id: 'c', title: 'Other', transcript: 'nothing', summary: '', thoughts: '' }];
    expect(rankNotes(notes, 'What did we decide about pricing?', 2).map((n: { id: string }) => n.id)).toEqual(['b']);
    expect(rankNotes(notes, 'zzz', 2)).toHaveLength(2);
  });

  it('extracts tasks, drafts a follow-up and answers across meetings with sources', async () => {
    const providers = { list: vi.fn(async () => [{ id: 'p1', name: 'Test', baseUrl: 'https://api.test/v1', model: 'm' }]), getSecret: vi.fn(async () => 'k') };
    const reply = (content: string) => vi.fn(async () => ({ ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content } }] }) }));
    const note = { id: 'n1', title: 'Launch', transcript: '[00:05] Maya will send the deck Friday.', thoughts: '', summary: 'Launch prep.', createdAt: '2026-11-01T00:00:00Z' };
    expect((await createMeetingNotesAI({ providers, fetcher: reply('[{"task":"Send deck","owner":"Maya","due":"Friday"}]') }).actions('p1', note)).actions).toHaveLength(1);
    expect((await createMeetingNotesAI({ providers, fetcher: reply('Subject: Thanks\n\nHi all') }).followUp('p1', note)).text).toMatch(/^Subject:/);
    const all = await createMeetingNotesAI({ providers, fetcher: reply('Maya sends the deck (Launch).') }).askAll('p1', [note], 'Who sends the deck?');
    expect(all.text).toContain('Maya'); expect(all.sources[0]).toMatchObject({ id: 'n1', title: 'Launch' });
  });
});

describe('meeting store new fields', () => {
  it('validates template, tasks, highlights, follow-up and audio deletion', async () => {
    const store = createMeetingNotesStore('notes.json', memoryFs());
    const note = await store.create('Sync');
    expect(note).toMatchObject({ template: 'general', actions: [], highlights: [], audioDeleted: false });
    const updated = await store.update(note.id, { template: 'standup', actions: [{ text: 'Ship it', owner: 'Ana', due: '', done: true }], highlights: [{ at: 65, label: 'Decision' }], followUp: 'Subject: hi', audioDeleted: true });
    expect(updated.template).toBe('standup');
    expect(updated.actions).toHaveLength(1); expect(updated.actions[0]).toMatchObject({ text: 'Ship it', done: true }); expect(updated.actions[0].id).toBeTruthy();
    expect(updated.highlights).toEqual([{ at: 65, label: 'Decision' }]);
    expect(updated.audioDeleted).toBe(true);
    await expect(store.update(note.id, { template: 'party' })).rejects.toThrow();
    await expect(store.update(note.id, { highlights: [{ at: -1, label: '' }] })).rejects.toThrow(/highlight/);
    await expect(store.update(note.id, { actions: [{ text: '' }] })).rejects.toThrow(/action/);
  });
});

describe('meeting UI helpers', () => {
  it('labels speakers from mic and PC loudness', () => {
    const timeline = [{ t: 0, mic: 0.5, pc: 0 }, { t: 1, mic: 0.5, pc: 0 }, { t: 5, mic: 0, pc: 0.6 }, { t: 6, mic: 0, pc: 0.6 }, { t: 9, mic: 0.01, pc: 0.01 }];
    const out = labelSpeakers([{ start: 0, end: 1.5, text: 'Hi' }, { start: 5, end: 6.5, text: 'Hello' }, { start: 9, end: 9.5, text: 'mm' }], timeline);
    expect(out.map(s => s.speaker)).toEqual(['You', 'Others', 'Others']);
    expect(labelSpeakers([{ start: 0, end: 1, text: 'x' }], [{ t: 0, mic: 0.5, pc: 0 }])[0].speaker).toBeUndefined();
  });

  it('starts a new transcript line when the speaker changes', () => {
    const text = formatMeetingTranscript({ text: '', language: 'en', languageProbability: 1, segments: [{ start: 0, end: 1, text: 'Hi.', speaker: 'You' }, { start: 2, end: 3, text: 'Hello.', speaker: 'Others' }] });
    expect(text).toBe('[00:00] You: Hi.\n[00:02] Others: Hello.');
    expect(parseTranscriptLine('[01:05] Others: Hello.')).toEqual({ seconds: 65, stamp: '01:05', speaker: 'Others', text: 'Hello.' });
    expect(parseTranscriptLine('[1:00:00] plain')).toMatchObject({ seconds: 3600, speaker: '' });
    expect(parseTranscriptLine('no stamp').seconds).toBeNull();
  });

  it('picks a fast live model and maps playback types', () => {
    expect(pickLiveModel(['small', 'base', 'large-v3'], 'large-v3')).toBe('base');
    expect(pickLiveModel(['large-v3'], 'large-v3')).toBe('large-v3');
    expect(pickLiveModel([], 'base')).toBe('');
    expect(stampOf(3725)).toBe('1:02:05');
    expect(audioMimeFor('C:\\a\\b.MP3')).toBe('audio/mpeg');
  });
});

describe('importing audio and video files', () => {
  const mp4Head = Buffer.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
  const io = (size: number, head: Buffer) => ({
    stat: vi.fn(async () => ({ isFile: () => true, size })),
    open: vi.fn(async () => ({ read: async (buf: Buffer) => { head.copy(buf); return { bytesRead: head.length }; }, close: async () => undefined })),
    mkdir: vi.fn(async () => undefined), copyFile: vi.fn(async () => undefined),
  });

  it('copies a valid video into recordings under a new name', async () => {
    expect(detectAudioExtension('call.mp4', mp4Head)).toBe('.mp4');
    const fake = io(5000, mp4Head);
    const saved = await importRecordingFile({ recordingsDir: 'C:\\rec', sourcePath: 'C:\\Users\\me\\call.mp4', io: fake });
    expect(saved).toMatchObject({ saved: true, bytes: 5000, originalName: 'call.mp4' });
    expect(saved.name).toMatch(/^imported-.+\.mp4$/);
    expect(fake.copyFile).toHaveBeenCalledOnce();
  });

  it('refuses relative paths, empty, huge and mislabelled files', async () => {
    await expect(importRecordingFile({ recordingsDir: 'C:\\rec', sourcePath: 'call.mp4', io: io(10, mp4Head) })).rejects.toThrow(/Invalid/);
    await expect(importRecordingFile({ recordingsDir: 'C:\\rec', sourcePath: 'C:\\a\\call.mp4', io: io(0, mp4Head) })).rejects.toThrow(/Choose/);
    await expect(importRecordingFile({ recordingsDir: 'C:\\rec', sourcePath: 'C:\\a\\call.mp4', io: io(3 * 1024 ** 3, mp4Head) })).rejects.toThrow(/2 GB/);
    const bad = io(100, Buffer.from('MZ not a video..'));
    await expect(importRecordingFile({ recordingsDir: 'C:\\rec', sourcePath: 'C:\\a\\call.mp4', io: bad })).rejects.toThrow();
    expect(bad.copyFile).not.toHaveBeenCalled();
  });
});
