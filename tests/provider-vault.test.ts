import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createProviderVault } = require('../electron/provider-vault.cjs') as {
  createProviderVault: (filePath: string, safeStorage: Record<string, unknown>, io: Record<string, unknown>) => {
    list: () => Promise<Record<string, unknown>[]>;
    save: (provider: Record<string, unknown>) => Promise<Record<string, unknown>>;
    getSecret: (id: string) => Promise<string>;
    remove: (id: string) => Promise<boolean>;
    setModel: (id: string, model: string) => Promise<Record<string, unknown>>;
  };
};

describe('encrypted provider vault', () => {
  let files: Map<string, string>;
  let vault: ReturnType<typeof createProviderVault>;
  let safeStorage: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    files = new Map();
    safeStorage = {
      isEncryptionAvailable: vi.fn(() => true),
      encryptString: vi.fn((value: string) => Buffer.from(`protected:${value}`)),
      decryptString: vi.fn((value: Buffer) => value.toString().replace('protected:', '')),
    };
    const io = {
      mkdir: vi.fn(async () => undefined),
      readFile: vi.fn(async (name: string) => {
        if (!files.has(name)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        return files.get(name)!;
      }),
      writeFile: vi.fn(async (name: string, value: string) => { files.set(name, value); }),
      rename: vi.fn(async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); }),
    };
    vault = createProviderVault('providers.json', safeStorage, io);
  });

  it('encrypts keys in main storage and returns only non-secret metadata', async () => {
    const row = await vault.save({ id: 'groq-main', name: 'Groq', provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', apiKey: 'gsk-secret-value' });
    expect(row).not.toHaveProperty('apiKey');
    expect(row).not.toHaveProperty('encryptedKey');
    expect(await vault.getSecret('groq-main')).toBe('gsk-secret-value');
    expect(await vault.setModel('groq-main', 'llama-new')).toMatchObject({ model: 'llama-new' });
    expect(files.get('providers.json')).not.toContain('gsk-secret-value');
    expect(await vault.list()).toEqual([{ ...row, model: 'llama-new' }]);
  });

  it('rejects unsafe endpoints and unavailable encryption', async () => {
    await expect(vault.save({ id: 'custom', name: 'Custom', provider: 'openai-compatible', baseUrl: 'file:///etc/passwd', model: 'x', apiKey: 'key' })).rejects.toThrow(/endpoint/i);
    safeStorage.isEncryptionAvailable.mockReturnValue(false);
    await expect(vault.save({ id: 'groq', name: 'Groq', provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'x', apiKey: 'key' })).rejects.toThrow(/secure credential storage/i);
  });

  it('removes by a bounded provider id', async () => {
    await vault.save({ id: 'custom-1', name: 'Local', provider: 'openai-compatible', baseUrl: 'http://127.0.0.1:1234/v1', model: 'small', apiKey: 'local-key' });
    expect(await vault.remove('../providers.json')).toBe(false);
    expect(await vault.remove('custom-1')).toBe(true);
    expect(await vault.list()).toEqual([]);
  });
});
