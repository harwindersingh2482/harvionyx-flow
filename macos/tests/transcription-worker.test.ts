import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createTranscriptionWorker } = require('../electron/transcription-worker.cjs') as {
  createTranscriptionWorker: (options: Record<string, unknown>) => {
    transcribe: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
    cancel: (id: string) => boolean;
    stop: () => void;
  };
};

function fakeChild() {
  const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; stdin: { write: ReturnType<typeof vi.fn> }; kill: ReturnType<typeof vi.fn> };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = { write: vi.fn((_line: string, callback?: (error?: Error | null) => void) => callback?.()) };
  child.kill = vi.fn(() => { child.emit('close', 0); return true; });
  return child;
}

describe('resident local transcription worker', () => {
  afterEach(() => vi.useRealTimers());

  it('reuses the same worker process for multiple local transcriptions', async () => {
    const child = fakeChild(), spawn = vi.fn(() => child), jobs = new Map();
    const worker = createTranscriptionWorker({ spawn, runtime: { command: 'worker.exe', prefixArgs: [] }, modelDir: 'models', jobs, idleTimeoutMs: 60000 });
    const progress = vi.fn();
    const first = worker.transcribe({ id: 'one', recordingPath: 'one.webm', model: 'medium', language: 'auto', vocabulary: [], onProgress: progress });
    expect(spawn).toHaveBeenCalledOnce();
    expect(spawn).toHaveBeenCalledWith('worker.exe', ['--serve'], expect.objectContaining({ stdio: ['pipe', 'pipe', 'pipe'], env: expect.objectContaining({ HARVIONYX_MODEL_DIR: 'models' }) }));
    expect(JSON.parse(child.stdin.write.mock.calls[0][0])).toMatchObject({ id: 'one', model: 'medium' });
    child.stderr.emit('data', Buffer.from('{"id":"one","progress":"Transcribing audio"}\n'));
    expect(progress).toHaveBeenCalledWith('Transcribing audio');
    child.stdout.emit('data', Buffer.from('{"id":"one","ok":true,"result":{"text":"hello"}}\n'));
    await expect(first).resolves.toEqual({ text: 'hello' });

    const second = worker.transcribe({ id: 'two', recordingPath: 'two.webm', model: 'medium', language: 'auto', vocabulary: [] });
    expect(spawn).toHaveBeenCalledOnce();
    child.stdout.emit('data', Buffer.from('{"id":"two","ok":true,"result":{"text":"again"}}\n'));
    await expect(second).resolves.toEqual({ text: 'again' });
    worker.stop();
  });

  it('releases a cancelled job and restarts the worker on the next request', async () => {
    const children = [fakeChild(), fakeChild()], spawn = vi.fn(() => children[spawn.mock.calls.length - 1]);
    const worker = createTranscriptionWorker({ spawn, runtime: { command: 'worker.exe', prefixArgs: [] }, modelDir: 'models', idleTimeoutMs: 60000 });
    const first = worker.transcribe({ id: 'cancel-me', recordingPath: 'one.webm', model: 'base', language: 'auto', vocabulary: [] });
    expect(worker.cancel('cancel-me')).toBe(true);
    await expect(first).rejects.toThrow(/cancel/i);
    const second = worker.transcribe({ id: 'next', recordingPath: 'two.webm', model: 'base', language: 'auto', vocabulary: [] });
    expect(spawn).toHaveBeenCalledTimes(2);
    children[1].stdout.emit('data', Buffer.from('{"id":"next","ok":true,"result":{"text":"ready"}}\n'));
    await expect(second).resolves.toEqual({ text: 'ready' });
    worker.stop();
  });
});
