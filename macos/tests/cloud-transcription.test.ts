import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const cloud = require('../electron/cloud-transcription.cjs') as {
  createCloudTranscriber: (options: Record<string, unknown>) => { transcribe: (id: string, file: string, options?: Record<string, unknown>) => Promise<Record<string, unknown>> };
  supportsCloudTranscription: (provider: unknown) => boolean;
  vocabularyPrompt: (vocabulary: unknown) => string;
  MAX_CLOUD_BYTES: number;
};

const providers = {
  list: async () => [
    { id: 'groq-1', name: 'Groq', provider: 'groq', baseUrl: 'https://api.groq.example/openai/v1' },
    { id: 'claude-1', name: 'Anthropic', provider: 'anthropic', baseUrl: 'https://api.anthropic.example/v1' },
  ],
  getSecret: vi.fn(async () => 'secret-key'),
};

function setup(fetcher: (url: string, init: RequestInit) => Promise<unknown>, size = 2048) {
  return cloud.createCloudTranscriber({ providers, stat: async () => ({ size }), readFile: async () => Buffer.from('audio'), fetcher });
}

describe('cloud speech-to-text', () => {
  it('posts the recording with model, language and vocabulary to the chosen provider', async () => {
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      expect(init.redirect).toBe('error');
      expect(url).toBe('https://api.groq.example/openai/v1/audio/transcriptions');
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret-key');
      const form = init.body as FormData;
      expect(form.get('model')).toBe('whisper-large-v3-turbo');
      expect(form.getAll('timestamp_granularities[]')).toEqual(['word','segment']);
      expect(form.get('language')).toBe('en');
      expect(String(form.get('prompt'))).toMatch(/. Glossary: Harvionyx, Kubernetes.$/);
      expect((form.get('file') as File).type).toBe('audio/webm');
      return { ok: true, json: async () => ({ text: ' Hello Harvionyx. ', language: 'english', segments: [{ start: 0, end: 1.2, text: ' Hello Harvionyx. ' }, { start: 'x', end: 2, text: 'bad' }] }) };
    });
    const result = await setup(fetcher).transcribe('groq-1', 'C:\\rec\\a.webm', { language: 'en', vocabulary: ['Harvionyx', ' ', 'Kubernetes'] });
    expect(result).toEqual({ text: 'Hello Harvionyx.', model: 'whisper-large-v3-turbo', language: 'english', languageProbability: 1, segments: [{ start: 0, end: 1.2, text: 'Hello Harvionyx.' }], engine: 'cloud' });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('omits the language for auto-detect and rejects unsupported or oversized requests', async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      expect((init.body as FormData).has('language')).toBe(false);
      return { ok: true, json: async () => ({ text: 'ok' }) };
    });
    await expect(setup(fetcher).transcribe('groq-1', 'C:\\rec\\a.wav')).resolves.toMatchObject({ text: 'ok', language: '', segments: [] });
    await expect(setup(fetcher).transcribe('claude-1', 'C:\\rec\\a.wav')).rejects.toThrow(/does not offer speech-to-text/);
    await expect(setup(fetcher).transcribe('missing', 'C:\\rec\\a.wav')).rejects.toThrow(/not found/);
    await expect(setup(fetcher, cloud.MAX_CLOUD_BYTES + 1).transcribe('groq-1', 'C:\\rec\\a.wav')).rejects.toThrow(/too large/);
    await expect(setup(fetcher, 0).transcribe('groq-1', 'C:\\rec\\a.wav')).rejects.toThrow(/empty/);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('reports HTTP failures and malformed responses', async () => {
    await expect(setup(async () => ({ ok: false, status: 401 })).transcribe('groq-1', 'C:\\rec\\a.webm')).rejects.toThrow(/HTTP 401/);
    await expect(setup(async () => ({ ok: true, json: async () => ({}) })).transcribe('groq-1', 'C:\\rec\\a.webm')).rejects.toThrow(/invalid response/);
  });

  it('retries without timing parameters when a compatible server rejects them', async () => {
    const requests: string[][] = [];
    const result = await setup(async (_url:string, init:RequestInit) => {
      requests.push((init.body as FormData).getAll('timestamp_granularities[]').map(String));
      return requests.length === 1 ? {ok:false,status:422} : {ok:true,json:async()=>({text:'Ready'})};
    }).transcribe('groq-1','clip.wav');
    expect(requests).toEqual([['word','segment'],[]]);
    expect(result).toMatchObject({text:'Ready'});
  });

  it('identifies supported providers and caps the vocabulary prompt', () => {
    expect(cloud.supportsCloudTranscription({ provider: 'openai-compatible' })).toBe(true);
    expect(cloud.supportsCloudTranscription({ provider: 'anthropic' })).toBe(false);
    expect(cloud.supportsCloudTranscription(null)).toBe(false);
    expect(cloud.vocabularyPrompt(Array.from({ length: 200 }, (_, i) => `term${i}`)).length).toBeLessThanOrEqual(800);
    expect(cloud.vocabularyPrompt('nope')).toBe('');
  });
});
