import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const vaultModule = require('../electron/provider-vault.cjs');
const { compareVersions, createUpdateChecker, RELEASES_PAGE } = require('../electron/update-check.cjs');
const { pickWheel, createGpuPack } = require('../electron/gpu-pack.cjs');
const { createTranscriptionWorker } = require('../electron/transcription-worker.cjs');
const { createMeetingNotesAI } = require('../electron/meeting-notes-ai.cjs');

function memoryVault() {
  const files = new Map<string, string>();
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(`protected:${value}`),
    decryptString: (value: Buffer) => value.toString().replace('protected:', ''),
  };
  const io = {
    readFile: async (file: string) => { if (!files.has(file)) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return files.get(file); },
    writeFile: async (file: string, data: string) => { files.set(file, data); },
    rename: async (from: string, to: string) => { files.set(to, files.get(from) as string); files.delete(from); },
    mkdir: async () => undefined,
  };
  return vaultModule.createProviderVault('vault.json', safeStorage, io);
}

describe('local AI (Ollama) provider', () => {
  it('saves a local provider without an API key', async () => {
    const vault = memoryVault();
    const saved = await vault.save({ id: 'ollama-1', name: 'Ollama', provider: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'llama3.2', apiKey: '' });
    expect(saved).toMatchObject({ provider: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'llama3.2' });
    expect(await vault.getSecret('ollama-1')).toBe('local');
  });

  it('still requires a key for a cloud provider', async () => {
    const vault = memoryVault();
    await expect(vault.save({ id: 'groq-1', name: 'Groq', provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'm', apiKey: '  ' })).rejects.toThrow('Invalid API key');
    await expect(vault.save({ id: 'far-1', name: 'Far', provider: 'ollama', baseUrl: 'https://ollama.example.com/v1', model: 'm', apiKey: '' })).rejects.toThrow('Invalid API key');
  });

  it('knows which endpoints are on this PC and waits longer for them', () => {
    expect(vaultModule.isLocalEndpoint('http://localhost:11434/v1')).toBe(true);
    expect(vaultModule.isLocalEndpoint('http://127.0.0.1:1234/v1')).toBe(true);
    expect(vaultModule.isLocalEndpoint('https://api.groq.com/openai/v1')).toBe(false);
    expect(vaultModule.isLocalEndpoint('not a url')).toBe(false);
    expect(vaultModule.providerTimeout('http://localhost:11434/v1', 1000, 9000)).toBe(9000);
    expect(vaultModule.providerTimeout('https://api.groq.com/openai/v1', 1000, 9000)).toBe(1000);
  });

  it('tells the user to start Ollama when the local server is not running', async () => {
    const providers = { list: async () => [{ id: 'ollama-1', baseUrl: 'http://localhost:11434/v1', model: 'llama3.2' }], getSecret: async () => 'local' };
    const ai = createMeetingNotesAI({ providers, fetcher: async () => { throw new TypeError('fetch failed'); } });
    await expect(ai.summarize('ollama-1', { title: 'Sync', transcript: 'We agreed to ship on Friday.', thoughts: '' }, 'concise')).rejects.toThrow('Start Ollama and try again');
  });
});

describe('update check', () => {
  const reply = (status: number, body: unknown) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

  it('compares versions', () => {
    expect(compareVersions('0.2.0', '0.1.0')).toBe(1);
    expect(compareVersions('v0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('0.1.9', '0.2.0')).toBe(-1);
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('nonsense', '0.1.0')).toBe(0);
  });

  it('reports a newer release with its own release page', async () => {
    const fetcher = vi.fn(async (_url: string) => reply(200, { tag_name: 'v0.2.0', html_url: 'https://github.com/harwindersingh2482/harvionyx-flow/releases/tag/v0.2.0', body: 'New things' }));
    const result = await createUpdateChecker({ currentVersion: '0.1.0', fetcher }).check();
    expect(result).toMatchObject({ available: true, latest: '0.2.0', current: '0.1.0', url: 'https://github.com/harwindersingh2482/harvionyx-flow/releases/tag/v0.2.0' });
    expect(String(fetcher.mock.calls[0][0])).toBe('https://api.github.com/repos/harwindersingh2482/harvionyx-flow/releases/latest');
  });

  it('never links outside the project and is quiet when up to date', async () => {
    const outside = await createUpdateChecker({ currentVersion: '0.1.0', fetcher: async () => reply(200, { tag_name: 'v9.0.0', html_url: 'https://evil.example/download' }) }).check();
    expect(outside.url).toBe(RELEASES_PAGE);
    const same = await createUpdateChecker({ currentVersion: '0.2.0', fetcher: async () => reply(200, { tag_name: 'v0.2.0', html_url: 'x' }) }).check();
    expect(same.available).toBe(false);
    const none = await createUpdateChecker({ currentVersion: '0.2.0', fetcher: async () => reply(404, {}) }).check();
    expect(none.available).toBe(false);
    await expect(createUpdateChecker({ currentVersion: '0.2.0', fetcher: async () => reply(500, {}) }).check()).rejects.toThrow('HTTP 500');
  });
});

describe('GPU pack', () => {
  const sha = 'a'.repeat(64);
  const wheel = (version: string, extra: Record<string, unknown> = {}) => ({ filename: `pkg-${version}-py3-none-win_amd64.whl`, url: `https://files.pythonhosted.org/packages/pkg-${version}-win_amd64.whl`, size: 10, digests: { sha256: sha }, ...extra });
  let dir: string;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gpu-pack-test-')); });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it('picks the newest Windows wheel of the right major version from the official host', () => {
    const metadata = { releases: {
      '12.4.5.8': [{ ...wheel('12.4.5.8'), filename: 'pkg-12.4.5.8-py3-none-manylinux2014_x86_64.whl' }, wheel('12.4.5.8')],
      '12.9.1.4': [wheel('12.9.1.4')],
      '12.10.0.1': [wheel('12.10.0.1', { yanked: true })],
      '12.11.0.0': [wheel('12.11.0.0', { url: 'https://example.com/pkg.whl' })],
      '13.0.0.1': [wheel('13.0.0.1')],
      '12.99rc1': [wheel('12.99rc1')],
    } };
    expect(pickWheel(metadata, 12)).toMatchObject({ version: '12.9.1.4' });
    expect(pickWheel(metadata, 9)).toBeNull();
    expect(pickWheel({}, 12)).toBeNull();
  });

  function fakeNetwork(payloads: Record<string, Buffer>, tamper = false) {
    return vi.fn(async (url: string) => {
      const meta = /pypi\.org\/pypi\/(.+)\/json$/.exec(url);
      if (meta) {
        const data = payloads[meta[1]], version = meta[1].includes('cublas') ? '12.9.1.4' : '9.10.2.21';
        return { ok: true, status: 200, json: async () => ({ releases: { [version]: [{ filename: `${meta[1]}-${version}-py3-none-win_amd64.whl`, url: `https://files.pythonhosted.org/packages/${meta[1]}.whl`, size: data.length, digests: { sha256: createHash('sha256').update(data).digest('hex') } }] } }) };
      }
      const name = /packages\/(.+)\.whl$/.exec(url)?.[1] as string;
      const data = tamper ? Buffer.from(payloads[name].toString().replace(/.$/, '!')) : payloads[name];
      return { ok: true, status: 200, body: (async function* () { yield data.subarray(0, 3); yield data.subarray(3); })() };
    });
  }
  const payloads = { 'nvidia-cublas-cu12': Buffer.from('cublas wheel bytes'), 'nvidia-cudnn-cu12': Buffer.from('cudnn wheel bytes') };
  // Stands in for tar: writes the DLLs a real wheel would contain.
  const fakeUnpack = async (_command: string, args: string[]) => {
    const target = args[3], cublas = String(args[1]).includes('cublas');
    const bin = path.join(target, 'nvidia', cublas ? 'cublas' : 'cudnn', 'bin');
    await fs.mkdir(bin, { recursive: true });
    for (const name of cublas ? ['cublas64_12.dll', 'cublasLt64_12.dll'] : ['cudnn64_9.dll', 'cudnn_ops64_9.dll']) await fs.writeFile(path.join(bin, name), 'dll');
  };

  it('downloads, verifies and unpacks the libraries', async () => {
    const pack = createGpuPack({ dir, io: fs, fetcher: fakeNetwork(payloads), run: fakeUnpack });
    expect((await pack.status()).installed).toBe(false);
    const stages: string[] = [];
    const result = await pack.install((event: { stage: string }) => stages.push(event.stage));
    expect(result).toMatchObject({ installed: true, files: 4, busy: false });
    expect(stages).toContain('download');
    expect(stages.at(-1)).toBe('done');
    expect((await fs.readdir(dir)).sort()).toEqual(['cublas64_12.dll', 'cublasLt64_12.dll', 'cudnn64_9.dll', 'cudnn_ops64_9.dll']);
    expect((await pack.remove()).installed).toBe(false);
  });

  it('discards a download that does not match its checksum', async () => {
    const run = vi.fn(fakeUnpack);
    const pack = createGpuPack({ dir, io: fs, fetcher: fakeNetwork(payloads, true), run });
    await expect(pack.install()).rejects.toThrow('checksum');
    expect(run).not.toHaveBeenCalled();
    expect(await fs.readdir(dir)).toEqual([]);
    expect((await pack.status()).installed).toBe(false);
  });
});

describe('transcription worker GPU settings', () => {
  it('passes the GPU settings to the worker and remembers which device ran', async () => {
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; stdin: { write: (line: string, done?: () => void) => void }; kill: () => void };
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.stdin = { write: (_line, done) => done?.() }; child.kill = () => { child.emit('close', 0); };
    const spawn = vi.fn(() => child);
    const worker = createTranscriptionWorker({ spawn, runtime: { command: 'worker.exe', prefixArgs: [] }, modelDir: 'models', extraEnv: () => ({ HARVIONYX_DEVICE: 'auto', HARVIONYX_CUDA_DIR: 'C:\\gpu-pack', HARVIONYX_MODEL_DIR: 'ignored' }), idleTimeoutMs: 0 });
    expect(worker.lastDevice()).toBe('');
    const pending = worker.transcribe({ id: 'one', recordingPath: 'one.webm', model: 'base' });
    const env = (spawn.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }])[2].env;
    expect(env).toMatchObject({ HARVIONYX_DEVICE: 'auto', HARVIONYX_CUDA_DIR: 'C:\\gpu-pack', HARVIONYX_MODEL_DIR: 'models' });
    child.stdout.emit('data', `${JSON.stringify({ id: 'one', ok: true, result: { text: 'hi', device: 'cuda' } })}\n`);
    await expect(pending).resolves.toMatchObject({ text: 'hi' });
    expect(worker.lastDevice()).toBe('cuda');
  });
});
