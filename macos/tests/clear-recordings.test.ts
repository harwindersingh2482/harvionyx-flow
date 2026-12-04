import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createClearRecordingsOperation } = require('../electron/clear-recordings.cjs') as {
  createClearRecordingsOperation: (options: { recordingsDir: string; io: Record<string, unknown> }) => () => Promise<number>;
};

describe('clear recordings operation', () => {
  it('deletes only regular supported audio files and skips unrelated files, directories, and links', async () => {
    const io = {
      readdir: vi.fn(async () => [
        { name: 'one.webm', isFile: () => true },
        { name: 'two.wav', isFile: () => true },
        { name: 'folder', isFile: () => false },
        { name: 'outside-link.ogg', isFile: () => false },
        { name: 'notes.txt', isFile: () => true },
      ]),
      unlink: vi.fn(async () => undefined),
    };
    const clear = createClearRecordingsOperation({ recordingsDir: 'user-data/recordings', io });

    await expect(clear()).resolves.toBe(2);
    expect(io.unlink).toHaveBeenCalledTimes(2);
  });

  it('treats a missing recordings folder as empty and propagates other failures', async () => {
    const missing = createClearRecordingsOperation({ recordingsDir: 'user-data/recordings', io: {
      readdir: vi.fn(async () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); }), unlink: vi.fn(),
    } });
    await expect(missing()).resolves.toBe(0);
    const blocked = createClearRecordingsOperation({ recordingsDir: 'user-data/recordings', io: {
      readdir: vi.fn(async () => [{ name: 'locked.webm', isFile: () => true }]), unlink: vi.fn(async () => { throw new Error('access denied'); }),
    } });
    await expect(blocked()).rejects.toThrow('access denied');
  });
});
