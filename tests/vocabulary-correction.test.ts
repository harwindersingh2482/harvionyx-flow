import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { correctVocabulary, prioritiseVocabulary } = require('../electron/vocabulary-correction.cjs') as {
  correctVocabulary: (text: string, vocabulary: string[]) => { text: string; corrections: { heard: string; term: string }[] };
  prioritiseVocabulary: (vocabulary: string[], budget?: number) => string[];
};
const { createDictationPipeline } = require('../electron/dictation-pipeline.cjs') as {
  createDictationPipeline: (options: Record<string, unknown>) => { process: (args: Record<string, unknown>) => Promise<Record<string, any>> };
};
const { createCloudTranscriber } = require('../electron/cloud-transcription.cjs') as {
  createCloudTranscriber: (options: Record<string, unknown>) => { transcribe: (id: string, file: string, options?: Record<string, unknown>) => Promise<Record<string, unknown>> };
};

const terms = ['Harvionyx', 'Dinero', 'Harwinder Singh', 'DFPL', 'Century', 'ChatGPT', 'iPhone'];
const fix = (text: string) => correctVocabulary(text, terms).text;

describe('dictionary auto-correct', () => {
  it('fixes split, misspelled and mis-cased terms', () => {
    expect(fix('I opened harvey onyx today.')).toBe('I opened Harvionyx today.');
    expect(fix('The harvionix app works.')).toBe('The Harvionyx app works.');
    expect(fix('Meet Harvinder Singh tomorrow.')).toBe('Meet Harwinder Singh tomorrow.');
    expect(fix('Dinaro foods is growing')).toBe('Dinero foods is growing');
    expect(fix('I love chat GPT')).toBe('I love ChatGPT');
    expect(fix('dfpl report and my iphone')).toBe('DFPL report and my iPhone');
  });

  it('leaves everyday words alone', () => {
    expect(fix('We had dinner at eight.')).toBe('We had dinner at eight.');
    expect(fix('the sentry was asleep')).toBe('the sentry was asleep');
    expect(fix('the 21st century team')).toBe('the 21st century team');
    expect(fix('the sis went home')).toBe('the sis went home');
  });

  it('never joins words across punctuation', () => {
    expect(fix('harvey, onyx')).toBe('harvey, onyx');
  });

  it('reports each correction', () => {
    expect(correctVocabulary('open harvey onyx', terms).corrections).toEqual([{ heard: 'harvey onyx', term: 'Harvionyx' }]);
  });

  it('sends the newest terms first within the hint budget', () => {
    expect(prioritiseVocabulary(['Old', 'Middle', 'New', 'new'])).toEqual(['new', 'Middle', 'Old']);
    const many = Array.from({ length: 100 }, (_, index) => `Term${index}Name`);
    const chosen = prioritiseVocabulary(many, 100);
    expect(chosen[0]).toBe('Term99Name');
    expect(chosen.join(', ').length).toBeLessThanOrEqual(100);
  });
});

describe('pipeline dictionary integration', () => {
  const request = { id: 'r1', recordingPath: 'C:\\rec\\one.webm', model: 'small', language: 'auto', vocabulary: ['Old', 'Harvionyx'] };

  it('corrects terms, orders hints and passes preferred languages to the local model', async () => {
    const localTranscribe = vi.fn(async () => ({ text: 'please open harvey onyx', language: 'en', languageProbability: 1, segments: [] }));
    const pipeline = createDictationPipeline({ settings: { get: async () => ({ formatting: 'raw', vocabulary: ['Harvionyx'], preferredLanguages: ['en', 'hi'] }) }, localTranscribe });
    const result = await pipeline.process(request);
    expect(result.text).toBe('Please open Harvionyx');
    expect(result.corrections).toEqual([{ heard: 'harvey onyx', term: 'Harvionyx' }]);
    expect(localTranscribe).toHaveBeenCalledWith(expect.objectContaining({ vocabulary: ['Harvionyx', 'Old'], preferredLanguages: ['en', 'hi'] }));
  });

  it('can be switched off', async () => {
    const localTranscribe = vi.fn(async () => ({ text: 'please open harvey onyx', language: 'en', languageProbability: 1, segments: [] }));
    const pipeline = createDictationPipeline({ settings: { get: async () => ({ formatting: 'raw', vocabulary: ['Harvionyx'], autoCorrectTerms: false }) }, localTranscribe });
    expect((await pipeline.process(request)).text).toBe('Please open harvey onyx');
  });

  it('also fixes meeting transcripts but keeps the raw text', async () => {
    const localTranscribe = vi.fn(async () => ({ text: 'harvey onyx roadmap', language: 'en', languageProbability: 1, segments: [] }));
    const pipeline = createDictationPipeline({ settings: { get: async () => ({ vocabulary: ['Harvionyx'] }) }, localTranscribe });
    const result = await pipeline.process({ ...request, purpose: 'meeting' });
    expect(result.text).toBe('Harvionyx roadmap');
    expect(result.rawText).toBe('harvey onyx roadmap');
  });
});

describe('cloud speech model choice', () => {
  function setup() {
    const fetcher = vi.fn(async (_url: string, _init: { body: FormData }) => new Response(JSON.stringify({ text: 'hello' }), { status: 200 }));
    const transcriber = createCloudTranscriber({
      providers: { list: async () => [{ id: 'oa', name: 'OpenAI', provider: 'openai-compatible', baseUrl: 'https://api.example/v1' }], getSecret: async () => 'key' },
      readFile: async () => Buffer.from('audio'),
      stat: async () => ({ size: 5 }),
      fetcher,
    });
    return { transcriber, fetcher };
  }

  it('uses the chosen model and plain JSON for gpt-4o speech models', async () => {
    const { transcriber, fetcher } = setup();
    await transcriber.transcribe('oa', 'C:\\rec\\a.webm', { model: 'gpt-4o-transcribe' });
    const form = fetcher.mock.calls[0][1].body;
    expect(form.get('model')).toBe('gpt-4o-transcribe');
    expect(form.get('response_format')).toBe('json');
  });

  it('falls back to the provider default model', async () => {
    const { transcriber, fetcher } = setup();
    await transcriber.transcribe('oa', 'C:\\rec\\a.webm', {});
    const form = fetcher.mock.calls[0][1].body;
    expect(form.get('model')).toBe('whisper-1');
    expect(form.get('response_format')).toBe('verbose_json');
  });
});
