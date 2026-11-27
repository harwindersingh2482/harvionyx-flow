import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createTextInserter } = require('../electron/text-inserter.cjs') as {
  createTextInserter: (options: Record<string, unknown>) => { insert: (text: string) => Promise<{ inserted: boolean }> };
};

describe('clipboard-preserving text insertion', () => {
  it('inserts text and restores all captured clipboard formats afterward', async () => {
    const formats = ['text/plain', 'application/x-test'];
    const data = new Map([['text/plain', Buffer.from('prior text')], ['application/x-test', Buffer.from([1, 2, 3])]]);
    const order: string[] = [];
    const clipboard = {
      availableFormats: vi.fn(() => formats),
      readBuffer: vi.fn((format: string) => data.get(format)!),
      writeText: vi.fn((text: string) => { order.push(`write:${text}`); }),
      clear: vi.fn(() => { order.push('clear'); }),
      writeBuffer: vi.fn((format: string, buffer: Buffer) => { order.push(`restore:${format}`); expect(buffer).toEqual(data.get(format)); }),
    };
    const insert = createTextInserter({ clipboard, sendPaste: vi.fn(async () => { order.push('paste'); }), wait: async () => { order.push('wait'); } });
    await expect(insert.insert('spoken words')).resolves.toEqual({ inserted: true });
    expect(order).toEqual(['write:spoken words', 'paste', 'wait', 'clear', 'restore:text/plain', 'restore:application/x-test']);
  });

  it('restores the clipboard after paste-helper failure and rejects invalid payloads', async () => {
    const clipboard = { availableFormats: () => ['text/plain'], readBuffer: () => Buffer.from('saved'), writeText: vi.fn(), clear: vi.fn(), writeBuffer: vi.fn() };
    const insert = createTextInserter({ clipboard, sendPaste: vi.fn(async () => { throw new Error('SendInput failed'); }), wait: async () => undefined });
    await expect(insert.insert('words')).rejects.toThrow('SendInput failed');
    expect(clipboard.clear).toHaveBeenCalledOnce();
    expect(clipboard.writeBuffer).toHaveBeenCalledWith('text/plain', Buffer.from('saved'));
    await expect(insert.insert('')).rejects.toThrow(/invalid text/i);
  });

  it('restores the clipboard promptly after paste completes', async () => {
    const wait = vi.fn(async () => undefined);
    const clipboard = { availableFormats: () => [], readBuffer: () => Buffer.alloc(0), writeText: vi.fn(), clear: vi.fn(), writeBuffer: vi.fn() };
    const insert = createTextInserter({ clipboard, sendPaste: vi.fn(async () => undefined), wait });
    await insert.insert('quick text');
    expect(wait).toHaveBeenCalledWith(500);
  });
});
