import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const formatter = require('../electron/dictation-formatter.cjs') as {
  formatDictation: (text: string, options?: Record<string, unknown>) => string;
  removeOkTics: (text: string) => string;
  removeStutters: (text: string) => string;
  paragraphsFromSegments: (segments: unknown, fallback?: string) => string;
};
const { createDictationPipeline } = require('../electron/dictation-pipeline.cjs') as {
  createDictationPipeline: (options: Record<string, unknown>) => { process: (args: Record<string, unknown>) => Promise<Record<string, any>> };
};

describe('verbal "OK" tic removal', () => {
  it('drops a filler OK in the middle of a clause', () => {
    expect(formatter.removeOkTics('put that in my app OK make sure it works')).toBe('put that in my app make sure it works');
  });

  it('keeps sentence punctuation when the tic ends a sentence', () => {
    expect(formatter.removeOkTics('we need summaries OK. If I ask questions')).toBe('we need summaries. If I ask questions');
  });

  it('keeps OK where it carries meaning', () => {
    expect(formatter.removeOkTics('is that OK with you')).toBe('is that OK with you');
    expect(formatter.removeOkTics("it's okay to wait")).toBe("it's okay to wait");
    expect(formatter.removeOkTics('Okay, next point')).toBe('Okay, next point');
    expect(formatter.removeOkTics('Done. Okay, next point')).toBe('Done. Okay, next point');
    expect(formatter.removeOkTics('we ship friday ok?')).toBe('we ship friday ok?');
  });

  it('collapses a doubled tic', () => {
    expect(formatter.formatDictation('send the file OK OK then call me')).toBe('Send the file then call me');
  });
});

describe('stutter removal', () => {
  it('removes accidental repeated words', () => {
    expect(formatter.removeStutters('the the plan')).toBe('the plan');
    expect(formatter.removeStutters('I I I think so')).toBe('I think so');
  });

  it('keeps words that are legitimately doubled', () => {
    expect(formatter.removeStutters('I had had enough')).toBe('I had had enough');
    expect(formatter.removeStutters('I think that that is right')).toBe('I think that that is right');
  });

  it('does not merge different words that share a prefix', () => {
    expect(formatter.removeStutters('the theme works')).toBe('the theme works');
  });
});

function words(count: number, end = '.') {
  return `${Array.from({ length: count }, (_value, index) => `word${index}`).join(' ')}${end}`;
}

describe('paragraphs from speech pauses', () => {
  it('starts a new paragraph after a pause that follows a finished sentence', () => {
    const segments = [
      { start: 0, end: 8, text: words(25) },
      { start: 10, end: 18, text: words(25) },
    ];
    expect(formatter.paragraphsFromSegments(segments, 'fallback').split('\n\n')).toHaveLength(2);
  });

  it('keeps short dictations as one paragraph', () => {
    const segments = [{ start: 0, end: 2, text: 'Hi there.' }, { start: 5, end: 7, text: 'See you soon.' }];
    expect(formatter.paragraphsFromSegments(segments, 'fallback')).toBe('Hi there. See you soon.');
  });

  it('does not break in the middle of a sentence', () => {
    const segments = [
      { start: 0, end: 8, text: words(25, '') },
      { start: 10, end: 18, text: words(25) },
    ];
    expect(formatter.paragraphsFromSegments(segments)).not.toContain('\n\n');
  });

  it('breaks a very long paragraph at the next sentence end even without a pause', () => {
    const segments = [
      { start: 0, end: 20, text: words(85) },
      { start: 20.1, end: 30, text: words(20) },
    ];
    expect(formatter.paragraphsFromSegments(segments).split('\n\n')).toHaveLength(2);
  });

  it('falls back to the plain text when segments are missing', () => {
    expect(formatter.paragraphsFromSegments(undefined, 'plain text')).toBe('plain text');
    expect(formatter.paragraphsFromSegments([{ start: 0, end: 1, text: 'one' }], 'plain text')).toBe('plain text');
  });

  it('keeps the paragraph break through the dictation pipeline', async () => {
    const first = `${words(25)}`;
    const second = `${words(25)}`;
    const localTranscribe = vi.fn(async () => ({ text: `${first} ${second}`, language: 'en', languageProbability: 0.9, segments: [{ start: 0, end: 8, text: first }, { start: 10, end: 18, text: second }] }));
    const pipeline = createDictationPipeline({ settings: { get: async () => ({ formatting: 'raw' }) }, localTranscribe, history: { append: vi.fn(async () => ({})) } });
    const result = await pipeline.process({ id: 'r1', recordingPath: 'C:\\rec\\one.webm', model: 'small', language: 'auto', vocabulary: [], durationSeconds: 18 });
    expect(result.text.split('\n\n')).toHaveLength(2);
    expect(result.text.startsWith('Word0')).toBe(true);
  });
});
