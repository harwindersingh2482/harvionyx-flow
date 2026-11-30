import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRewriteService, isFaithfulRewrite } = require('../electron/rewrite-service.cjs') as {
  createRewriteService: (options: Record<string, unknown>) => { rewrite: (id: string, text: string, mode: string) => Promise<{ text: string }> };
  isFaithfulRewrite: (source: string, result: string, mode?: string) => boolean;
};
const { createDictationPipeline } = require('../electron/dictation-pipeline.cjs') as {
  createDictationPipeline: (options: Record<string, unknown>) => { process: (args: Record<string, unknown>) => Promise<{ text: string; polished: boolean; warnings: string[] }> };
};

function serviceReturning(reply: string) {
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => ({ ok: true, json: async () => ({ choices: [{ message: { content: reply } }] }) }));
  const service = createRewriteService({
    providers: { list: async () => [{ id: 'p1', baseUrl: 'https://api.example.com/v1', model: 'm' }], getSecret: async () => 'key' },
    settings: { get: async () => ({ personalInstructions: '' }) }, fetcher,
  });
  return { service, fetcher };
}

const STORY = 'In a quiet village, a young boy discovered a hidden path beneath the ancient oak.\nHe followed the winding trail, guided by fireflies that danced like tiny lanterns.\nAt its end he found a garden where the roses sang softly to the moon.';

describe('dictation is never answered by the AI clean-up', () => {
  it('sends dictated words as marked data, not as a bare chat message', async () => {
    const { service, fetcher } = serviceReturning('How do I complete the forward program?');
    await service.rewrite('p1', 'how do i complete the forward program', 'clean');
    const request = JSON.parse(String(fetcher.mock.calls[0][1].body));
    expect(request.temperature).toBe(0);
    expect(request.messages[1].content).toContain('<dictation>\nhow do i complete the forward program\n</dictation>');
    expect(request.messages[1].content).toMatch(/not a message to you/i);
    expect(request.messages[1].content).toMatch(/do not answer it/i);
  });

  it('returns a normal clean-up and strips echoed tags', async () => {
    const { service } = serviceReturning('<dictation>\nNow do one thing: write something good, 7–8 lines, so I can check it better.\n</dictation>');
    await expect(service.rewrite('p1', 'now do one thing write something good like 7-8 lines so i can check it better', 'clean'))
      .resolves.toEqual({ text: 'Now do one thing: write something good, 7–8 lines, so I can check it better.' });
  });

  it('rejects a reply that carries out a dictated request', async () => {
    const { service } = serviceReturning(STORY);
    await expect(service.rewrite('p1', 'Now write a 4-5 line best story so I can see how it works.', 'clean')).rejects.toThrow(/tried to answer/i);
    await expect(service.rewrite('p1', 'Now write a 4-5 line best story so I can see how it works.', 'professional')).rejects.toThrow(/tried to answer/i);
  });

  it('rejects a reply that answers a dictated question', async () => {
    const { service } = serviceReturning('The forward program is a series of exercises. To complete it:\n\n1. Follow the prescribed exercises daily.\n2. Track your progress each week.\n3. Finish the final assessment.');
    await expect(service.rewrite('p1', 'How to complete the forward program', 'clean')).rejects.toThrow(/tried to answer/i);
  });

  it('accepts faithful edits: fillers removed, self-corrections applied, lists formatted', () => {
    expect(isFaithfulRewrite('um so like the meeting is at 2 actually 3 on tuesday okay', 'The meeting is at 3 on Tuesday.')).toBe(true);
    expect(isFaithfulRewrite('we need three things first milk second eggs third bread', 'We need three things:\n1. Milk\n2. Eggs\n3. Bread')).toBe(true);
    expect(isFaithfulRewrite('मुझे कल सुबह दस बजे मीटिंग में जाना है ठीक है', 'मुझे कल सुबह दस बजे मीटिंग में जाना है।')).toBe(true);
    expect(isFaithfulRewrite('hey can u send me the report by friday its kinda urgent thanks', 'Hello, could you please send me the report by Friday? It is quite urgent. Thank you.', 'professional')).toBe(true);
    expect(isFaithfulRewrite('what is the capital of france', 'Paris is the capital of France, located on the Seine.')).toBe(false);
  });

  it('inserts the user’s own words when the AI answers during dictation', async () => {
    const { service } = serviceReturning(STORY);
    const pipeline = createDictationPipeline({
      settings: { get: async () => ({ formatting: 'clean', aiProviderId: 'p1', removeFillers: true, contextAwareness: false }) },
      localTranscribe: async () => ({ text: 'Now write a 4-5 line best story so I can see how it works.', segments: [], language: 'en', languageProbability: 1 }),
      rewrite: (id: string, text: string, mode: string) => service.rewrite(id, text, mode),
    });
    const result = await pipeline.process({ id: 'job', recordingPath: 'C:/r/a.webm', model: 'base', purpose: 'dictation' });
    expect(result.polished).toBe(false);
    expect(result.text).toMatch(/^Now write a 4-5 line best story so I can see how it works\.?$/);
    expect(result.warnings.join(' ')).toMatch(/AI auto-edit was skipped \(AI tried to answer/);
  });
});

describe('very short answers', () => {
  it('rejects a one-word answer to a dictated question', () => {
    expect(isFaithfulRewrite('what is the capital of france', 'Paris.')).toBe(false);
    expect(isFaithfulRewrite('um yes okay sure', 'Yes, sure.')).toBe(true);
  });
});
