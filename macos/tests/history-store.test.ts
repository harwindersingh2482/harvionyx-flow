import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createHistoryStore } = require('../electron/history-store.cjs') as {
  createHistoryStore: (filePath: string, io: Record<string, unknown>) => {
    append: (entry: Record<string, unknown>) => Promise<unknown>;
    list: (query?: string) => Promise<Record<string, unknown>[]>;
    remove: (id: string) => Promise<boolean>;
    clear: () => Promise<number>;
  };
};

describe('local transcription history', () => {
  let files: Map<string, string>;
  let store: ReturnType<typeof createHistoryStore>;
  let io: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    files = new Map();
    io = {
      mkdir: vi.fn(async () => undefined),
      readFile: vi.fn(async (name: string) => {
        if (!files.has(name)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        return files.get(name)!;
      }),
      writeFile: vi.fn(async (name: string, data: string) => { files.set(name, data); }),
      rename: vi.fn(async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); }),
    };
    store = createHistoryStore('history.json', io);
  });

  it('stores transcripts locally and filters by transcript or recording name', async () => {
    const row = await store.append({ text: 'Hello from local Whisper', recordingName: 'meeting.wav', model: 'base', language: 'en' }) as Record<string, unknown>;
    expect(row.id).toBeTruthy();
    expect((await store.list('WHISPER'))).toHaveLength(1);
    expect((await store.list('meeting'))).toHaveLength(1);
    expect(await store.list('not found')).toHaveLength(0);
  });

  it('rejects empty or oversized transcripts and removes only matching IDs', async () => {
    await expect(store.append({ text: ' ' })).rejects.toThrow(/empty/i);
    await expect(store.append({ text: 'x'.repeat(100001) })).rejects.toThrow(/too long/i);
    const row = await store.append({ text: 'Keep this' }) as { id: string };
    expect(await store.remove('../history.json')).toBe(false);
    expect(await store.remove(row.id)).toBe(true);
    expect(await store.list()).toHaveLength(0);
  });

  it('clears all transcript history and reports how many entries were removed', async () => {
    await store.append({ text: 'First transcript' });
    await store.append({ text: 'Second transcript' });

    await expect(store.clear()).resolves.toBe(2);
    expect(await store.list()).toEqual([]);
    await expect(store.clear()).resolves.toBe(0);
  });
});
