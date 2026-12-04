import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(import.meta.url);
const { resolveRecordingPath } = require('../electron/recording-path.cjs') as {
  resolveRecordingPath: (root: string, target: string, io: typeof fs) => Promise<string>;
};
let temporary: string;

afterEach(async () => { if (temporary) await fs.rm(temporary, { recursive: true, force: true }); temporary = ''; });

describe('recording file boundary', () => {
  it('accepts files inside the canonical recordings directory', async () => {
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'harvionyx-recording-'));
    const root = path.join(temporary, 'recordings');
    await fs.mkdir(root);
    const audio = path.join(root, 'speech.webm');
    await fs.writeFile(audio, Buffer.from([1, 2, 3]));
    await expect(resolveRecordingPath(root, audio, fs)).resolves.toBe(await fs.realpath(audio));
  });

  it('rejects traversal and sibling-prefix paths', async () => {
    temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'harvionyx-recording-'));
    const root = path.join(temporary, 'recordings'), sibling = path.join(temporary, 'recordings-evil');
    await fs.mkdir(root); await fs.mkdir(sibling);
    const outside = path.join(sibling, 'secret.wav'); await fs.writeFile(outside, 'x');
    await expect(resolveRecordingPath(root, outside, fs)).rejects.toThrow(/outside app data/i);
    await expect(resolveRecordingPath(root, path.join(root, '..', 'secret.wav'), fs)).rejects.toThrow();
  });
});
