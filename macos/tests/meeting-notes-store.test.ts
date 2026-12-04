import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createMeetingNotesStore } = require('../electron/meeting-notes-store.cjs') as {
  createMeetingNotesStore: (file: string, fs: unknown) => Record<string, (...args: any[]) => Promise<any>>;
};

function memoryFs() {
  const files = new Map<string, string>();
  return {
    files,
    async readFile(path: string) { if (!files.has(path)) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return files.get(path)!; },
    async writeFile(path: string, value: string) { files.set(path, value); },
    async rename(from: string, to: string) { if (!files.has(from)) throw new Error('missing temp'); files.set(to, files.get(from)!); files.delete(from); },
    async mkdir() {},
  };
}

describe('meeting notes store', () => {
  it('creates, updates, searches, and deletes independent notes with chat history', async () => {
    const fs = memoryFs(); const store = createMeetingNotesStore('notes.json', fs);
    const note = await store.create('Project sync');
    await store.update(note.id, { thoughts: 'Ask Maya about the launch date.', transcript: 'We will review the launch plan.' });
    await store.setSummary(note.id, 'Review launch plan.', 'concise');
    await store.appendChat(note.id, { question: 'What is the meeting about?', answer: 'Reviewing the launch plan.' });
    expect(await store.list('maya')).toMatchObject([{ id: note.id, thoughts: 'Ask Maya about the launch date.', transcript: 'We will review the launch plan.', summary: 'Review launch plan.', chat: [{ question: 'What is the meeting about?', answer: 'Reviewing the launch plan.' }] }]);
    expect(await store.remove(note.id)).toBe(true);
    expect(await store.list()).toEqual([]);
  });

  it('rejects malformed updates and leaves a corrupt store untouched', async () => {
    const fs = memoryFs(); const store = createMeetingNotesStore('notes.json', fs);
    const note = await store.create('Safe');
    await expect(store.update(note.id, { recordingPath: '..\\secret.txt' })).rejects.toThrow(/audio/i);
    fs.files.set('notes.json', '{broken');
    await expect(store.list()).rejects.toThrow(/corrupt/i);
    expect(fs.files.get('notes.json')).toBe('{broken');
  });
});
