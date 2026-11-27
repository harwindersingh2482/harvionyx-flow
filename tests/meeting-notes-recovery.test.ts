import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { createMeetingNotesStore } = require('../electron/meeting-notes-store.cjs') as {
  createMeetingNotesStore: (file: string, fs: unknown) => Record<string, (...args: any[]) => Promise<any>>;
};

function memoryFs() {
  const files = new Map<string, string>();
  return {
    files,
    async readFile(file: string) { if (!files.has(file)) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return files.get(file)!; },
    async writeFile(file: string, value: string) { files.set(file, value); },
    async rename(from: string, to: string) { files.set(to, files.get(from)!); files.delete(from); },
    async mkdir() {},
  };
}

describe('meeting note crash recovery', () => {
  it('moves notes left recording or processing into a recoverable state', async () => {
    const store = createMeetingNotesStore('notes.json', memoryFs());
    const withAudio = await store.create('Recorded before crash');
    await store.update(withAudio.id, { status: 'processing', recordingPath: path.resolve('recordings', 'meeting.webm') });
    const withoutAudio = await store.create('Crashed while recording');
    await store.update(withoutAudio.id, { status: 'recording' });
    const untouched = await store.create('Finished');

    await expect(store.recoverInterrupted()).resolves.toBe(2);
    const notes = await store.list();
    const byId = Object.fromEntries(notes.map((note: { id: string; status: string }) => [note.id, note.status]));
    expect(byId[withAudio.id]).toBe('error');
    expect(byId[withoutAudio.id]).toBe('draft');
    expect(byId[untouched.id]).toBe('draft');
    await expect(store.recoverInterrupted()).resolves.toBe(0);
  });
});
