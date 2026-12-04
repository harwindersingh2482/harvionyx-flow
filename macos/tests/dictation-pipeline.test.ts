import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createDictationPipeline } = require('../electron/dictation-pipeline.cjs') as {
  createDictationPipeline: (options: Record<string, unknown>) => {
    process: (args: Record<string, unknown>) => Promise<Record<string, any>>;
    cancelQueued: (id: string) => void;
    lastText: () => string;
    rememberText: (text: string) => void;
  };
};

const local = { text: 'um send it new line thanks', language: 'en', languageProbability: 0.9, segments: [{ start: 0, end: 1, text: 'um send it new line thanks' }] };

function setup(preferences: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
  const localTranscribe = vi.fn(async () => local);
  const history = { append: vi.fn(async () => ({})) };
  const pipeline = createDictationPipeline({ settings: { get: async () => preferences }, localTranscribe, history, ...overrides });
  return { pipeline, localTranscribe, history };
}

const request = { id: 'r1', recordingPath: 'C:\\rec\\one.webm', model: 'small', language: 'auto', vocabulary: [], durationSeconds: 3 };

describe('dictation pipeline', () => {
  it('cleans the local transcript offline and records it in history', async () => {
    const { pipeline, history } = setup({ formatting: 'raw' });
    const result = await pipeline.process(request);
    expect(result).toMatchObject({ text: 'Send it\nThanks', rawText: 'um send it new line thanks', engine: 'local', polished: false, warnings: [] });
    expect(history.append).toHaveBeenCalledWith(expect.objectContaining({ text: 'Send it\nThanks', recordingName: 'one.webm', model: 'small', wordCount: 3, durationSeconds: 3, purpose: 'dictation' }));
    expect(pipeline.lastText()).toBe('Send it\nThanks');
  });

  it('auto-edits with AI using the active app context and style', async () => {
    const rewrite = vi.fn(async () => ({ text: 'Send it.\nThanks!' }));
    const { pipeline, history } = setup({ formatting: 'clean', aiProviderId: 'p1', appStyles: { messaging: 'casual' } }, { rewrite, getAppContext: async () => ({ process: 'slack', title: 'general' }) });
    const result = await pipeline.process(request);
    expect(rewrite).toHaveBeenCalledWith('p1', 'Send it\nThanks', 'clean', { context: { appName: 'slack', category: 'messaging', style: 'casual', code: false }, preserveBlocks: true });
    expect(result).toMatchObject({ text: 'Send it.\nThanks!', polished: true });
    expect(history.append).toHaveBeenCalledWith(expect.objectContaining({ appName: 'slack', originalText: 'Send it\nThanks' }));
  });

  it('applies snippets AFTER AI rewrite so expansions survive AI formatting', async () => {
    // When user says trigger cue, AI rewrites the sentence, but snippet expands on the rewritten text
    const rewrite = vi.fn(async (_provider, text) => ({ text: `Polished: ${text}` }));
    const { pipeline } = setup({
      formatting: 'clean',
      aiProviderId: 'p1',
      snippets: [{ trigger: 'Thanks', expansion: 'Thank you so much! ❤️' }]
    }, { rewrite });
    const result = await pipeline.process(request);
    expect(result.text).toBe('Polished: Send it\nThank you so much! ❤️');
    expect(result.polished).toBe(true);
  });

  it('keeps the cleaned transcript and warns when AI editing fails', async () => {
    const rewrite = vi.fn(async () => { throw new Error('offline'); });
    const { pipeline } = setup({ formatting: 'professional', aiProviderId: 'p1', appStyles: { messaging: 'excited' } }, { rewrite, getAppContext: async () => ({ process: 'discord', title: '' }) });
    const result = await pipeline.process({ ...request });
    expect(result.text).toBe('Send it\nThanks');
    expect(result.polished).toBe(false);
    expect(result.warnings[0]).toMatch(/AI auto-edit was skipped \(offline\)/);
  });

  it('uses the cloud engine when selected and falls back to the local model on failure', async () => {
    const cloud = { transcribe: vi.fn(async () => ({ text: 'cloud words', language: 'en', languageProbability: 1, segments: [], engine: 'cloud' })) };
    const { pipeline, localTranscribe, history } = setup({ formatting: 'raw', transcriptionEngine: 'cloud', transcriptionProviderId: 'groq-1' }, { cloud });
    await expect(pipeline.process(request)).resolves.toMatchObject({ text: 'Cloud words', engine: 'cloud' });
    expect(localTranscribe).not.toHaveBeenCalled();
    expect(history.append).toHaveBeenCalledWith(expect.objectContaining({ model: 'cloud' }));

    cloud.transcribe.mockRejectedValueOnce(new Error('HTTP 500'));
    const fallback = await pipeline.process(request);
    expect(fallback.engine).toBe('local');
    expect(fallback.warnings[0]).toMatch(/Cloud transcription failed \(HTTP 500\)/);

    cloud.transcribe.mockRejectedValueOnce(new Error('HTTP 500'));
    await expect(pipeline.process({ ...request, model: '' })).rejects.toThrow(/HTTP 500/);
  });

  it('returns meeting transcripts unformatted and without history', async () => {
    const { pipeline, history } = setup({ formatting: 'professional', aiProviderId: 'p1' }, { rewrite: vi.fn() });
    const result = await pipeline.process({ ...request, purpose: 'meeting' });
    expect(result.text).toBe('um send it new line thanks');
    expect(result.segments).toHaveLength(1);
    expect(history.append).not.toHaveBeenCalled();
    expect(pipeline.lastText()).toBe('');
  });

  it('does not apply snippets or voice commands to AI commands', async () => {
    const { pipeline } = setup({ formatting: 'raw', snippets: [{ trigger: 'thanks', expansion: 'Thank you!' }] });
    const result = await pipeline.process({ ...request, purpose: 'command' });
    expect(result.text).toBe('Send it new line thanks');
    expect(pipeline.lastText()).toBe('');
  });

  it('requires a model for local transcription, validates input and honours cancellation', async () => {
    const { pipeline, localTranscribe } = setup({ formatting: 'raw' });
    await expect(pipeline.process({ ...request, model: '' })).rejects.toThrow(/Download a local model/);
    await expect(pipeline.process({})).rejects.toThrow(/Invalid transcription request/);
    pipeline.cancelQueued('r1');
    await expect(pipeline.process(request)).rejects.toThrow(/cancelled/);
    expect(localTranscribe).not.toHaveBeenCalled();
    pipeline.rememberText('Pasted again');
    expect(pipeline.lastText()).toBe('Pasted again');
  });
});
