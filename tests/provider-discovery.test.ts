import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { discoverProviderModels } = require('../electron/provider-discovery.cjs');

const provider = { id: 'p1', baseUrl: 'https://api.example.com/v1' };

describe('provider model discovery', () => {
  it('sends the key only to the saved endpoint and refuses redirects', async () => {
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, json: async () => ({ data: [{ id: 'model-a' }, { id: 7 }, null, { id: 'model-b' }] }) }));
    await expect(discoverProviderModels({ provider, apiKey: 'secret', fetcher })).resolves.toEqual(['model-a', 'model-b']);
    expect(fetcher.mock.calls[0][0]).toBe('https://api.example.com/v1/models');
    const init = fetcher.mock.calls[0][1];
    expect(init.redirect).toBe('error');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
  });

  it('omits the Authorization header when the provider has no key', async () => {
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, json: async () => ({ data: [] }) }));
    await discoverProviderModels({ provider, apiKey: '', fetcher });
    expect((fetcher.mock.calls[0][1].headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('reports HTTP failures and unsupported answers without leaking the key', async () => {
    await expect(discoverProviderModels({ provider, apiKey: 'secret', fetcher: async () => ({ ok: false, status: 401, json: async () => ({}) }) })).rejects.toThrow('Provider request failed (HTTP 401)');
    await expect(discoverProviderModels({ provider, apiKey: 'secret', fetcher: async () => ({ ok: true, json: async () => ({ models: [] }) }) })).rejects.toThrow('unsupported model list');
    const failure = await discoverProviderModels({ provider, apiKey: 'secret', fetcher: async () => { throw new TypeError('fetch failed'); } }).catch((error: Error) => error);
    expect(String((failure as Error).message)).not.toContain('secret');
  });

  it('caps the list at 500 models', async () => {
    const data = Array.from({ length: 700 }, (_item, index) => ({ id: `m${index}` }));
    const models = await discoverProviderModels({ provider, apiKey: 'k', fetcher: async () => ({ ok: true, json: async () => ({ data }) }) });
    expect(models).toHaveLength(500);
  });
});
