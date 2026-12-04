import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { computePauseTimeline } from '../src/audio/pause-timeline';
import { computeQuality } from '../src/ui/InsightsPage';

const require = createRequire(import.meta.url);
const { pauseLayout, renderPoints, sanitizeTimeline, formatEnglish } = require('../electron/speech-layout.cjs');
const { editProblem, revertWordSwaps, hasCorrectionCue } = require('../electron/edit-guard.cjs');
const { readParts, wrapDictation, createRewriteService } = require('../electron/rewrite-service.cjs');
const { applyBacktrack } = require('../electron/backtrack.cjs');
const { restoreTermCasing } = require('../electron/vocabulary-correction.cjs');
const { learnCorrections } = require('../electron/correction-learning.cjs');
const { createDictationPipeline } = require('../electron/dictation-pipeline.cjs');
const { createSettingsStore } = require('../electron/settings-store.cjs');

const RATE = 16000;
// Speech-like bursts separated by the given silences, over a quiet noise floor.
function audio(parts: { speak: number; gap: number }[]) {
  const total = parts.reduce((sum, part) => sum + part.speak + part.gap, 0.5);
  const samples = new Float32Array(Math.round(total * RATE));
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed / 0x7fffffff - 0.5) * 0.002; };
  for (let i = 0; i < samples.length; i++) samples[i] = noise();
  let cursor = 0.25;
  for (const part of parts) {
    for (let i = Math.round(cursor * RATE); i < Math.round((cursor + part.speak) * RATE); i++) samples[i] += 0.3 * Math.sin(i * 0.2) * (0.6 + 0.4 * Math.sin(i * 0.004));
    cursor += part.speak + part.gap;
  }
  return samples;
}
const words = (text: string, times: [number, number][]) => text.split(' ').map((word, i) => ({ word, start: times[i][0], end: times[i][1] }));

describe('audio pause timeline', () => {
  it('finds the silences between speech and ignores the ends', () => {
    const timeline = computePauseTimeline(audio([{ speak: 1, gap: 1.5 }, { speak: 1.2, gap: 0.3 }, { speak: 0.8, gap: 2 }, { speak: 1, gap: 0 }]), RATE);
    expect(timeline.pauses.map(p => Math.round((p.end - p.start) * 10) / 10)).toEqual([1.5, 0.3, 2]);
    expect(timeline.speech!.start).toBeCloseTo(0.25, 1);
  });
  it('reports nothing for silence, noise or an empty recording', () => {
    expect(computePauseTimeline(new Float32Array(RATE * 2), RATE).speech).toBeNull();
    expect(computePauseTimeline(new Float32Array(0), RATE).pauses).toEqual([]);
  });
  it('accepts only a well-formed timeline from the renderer', () => {
    expect(sanitizeTimeline({ duration: 5, speech: { start: 0.2, end: 4.8 }, pauses: [{ start: 1, end: 2.5, extra: 'x' }] })).toEqual({ version: 1, duration: 5, speech: { start: 0.2, end: 4.8 }, pauses: [{ start: 1, end: 2.5 }] });
    expect(sanitizeTimeline({ duration: 5, speech: { start: 0, end: 5 }, pauses: [{ start: 3, end: 2 }] })).toBeNull();
    expect(sanitizeTimeline({ duration: 5, speech: { start: 0, end: 5 }, pauses: [{ start: 2, end: 3 }, { start: 1, end: 1.5 }] })).toBeNull();
    expect(sanitizeTimeline('x')).toBeNull();
    expect(sanitizeTimeline(undefined)).toBeNull();
  });
});

describe('pause layout', () => {
  const text = 'Call the bank. Renew the domain.';
  // The provider stretched "Renew" back over a 1.5 s silence, hiding the pause.
  const stretched = words(text, [[0.2, 0.5], [0.5, 0.7], [0.7, 1.1], [1.1, 2.9], [2.9, 3.1], [3.1, 3.6]]);
  const timeline = { version: 1, duration: 4, speech: { start: 0.2, end: 3.6 }, pauses: [{ start: 1.15, end: 2.65 }] };
  it('breaks at a measured pause the provider timestamps hide', () => {
    expect(pauseLayout(text, { words: stretched, mode: 'smart' }).text).toBe(text);
    const result = pauseLayout(text, { words: stretched, timeline, mode: 'smart' });
    expect(result.text).toBe('Call the bank.\n\nRenew the domain.');
    expect(result).toMatchObject({ breaks: 1, heard: 1, source: 'audio+words' });
  });
  it('works for plain-text providers with no timestamps', () => {
    const result = pauseLayout(text, { timeline, mode: 'smart' });
    expect(result.text).toBe('Call the bank.\n\nRenew the domain.');
    expect(result.source).toBe('audio+text');
  });
  it('smart mode ignores a short mid-sentence pause, strict mode follows it', () => {
    const run = 'we should move the launch to next week';
    const timed = words(run, [[0.2, 0.4], [0.4, 0.7], [0.7, 1], [1, 1.2], [1.2, 1.6], [3, 3.2], [3.2, 3.5], [3.5, 3.9]]);
    const pause = { version: 1, duration: 4.2, speech: { start: 0.2, end: 3.9 }, pauses: [{ start: 1.65, end: 2.95 }] };
    expect(pauseLayout(run, { words: timed, timeline: pause, mode: 'smart' }).text).toBe(run);
    expect(pauseLayout(run, { words: timed, timeline: pause, mode: 'strict' }).text).toBe('we should move the launch\n\nto next week');
  });
  it('never drops or reorders a word and respects the threshold and off switch', () => {
    for (const mode of ['smart', 'strict']) for (const source of [stretched, undefined]) {
      const out = pauseLayout(text, { words: source, timeline, mode }).text;
      expect(out.replace(/\s+/g, ' ')).toBe(text);
    }
    // After a finished sentence about half the set pause is enough.
    expect(pauseLayout(text, { words: stretched, timeline, threshold: 2 }).text).toBe('Call the bank.\n\nRenew the domain.');
    expect(pauseLayout(text, { words: stretched, timeline, threshold: 4 }).text).toBe(text);
    expect(pauseLayout(text, { words: stretched, timeline, layout: 'off' }).text).toBe(text);
  });
  it('keeps a spoken correction attached to what it corrects', () => {
    const said = 'The call is at nine. Actually, make it ten.';
    const timed = words(said, [[0.2, 0.4], [0.4, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 1.1], [2.8, 3.2], [3.2, 3.4], [3.4, 3.5], [3.5, 3.8]]);
    const pause = { version: 1, duration: 4, speech: { start: 0.2, end: 3.8 }, pauses: [{ start: 1.15, end: 2.75 }] };
    expect(pauseLayout(said, { words: timed, timeline: pause, mode: 'strict' }).text).toBe(said);
  });
  it('renders pauses as separate lines or bullets', () => {
    expect(renderPoints('One.\n\nTwo.', 'lines')).toBe('One.\nTwo.');
    expect(renderPoints('One.\n\nTwo.', 'bullets')).toBe('• One.\n• Two.');
    expect(renderPoints('One.\n\nTwo.', 'paragraphs')).toBe('One.\n\nTwo.');
  });
});

describe('edit guard', () => {
  it('lets the editor tidy without changing facts', () => {
    expect(editProblem('i dont think its ready', "I don't think it's ready.", true)).toBe('');
    expect(editProblem('lets meet at 4.30 pm on the 5th of january', "Let's meet at 4:30 PM on the 5th of January.", true)).toBe('');
    expect(editProblem('order twenty five chairs', 'Order 25 chairs.', true)).toBe('');
    expect(editProblem('it costs one lakh twenty five thousand rupees', 'It costs ₹1,25,000.', true)).toBe('');
    expect(editProblem('half past eleven on monday', '11:30 on Monday.', true)).toBe('');
  });
  it('blocks new or altered numbers, days and negations', () => {
    expect(editProblem('Pay 12.5%', 'Pay 15%', true)).toBeTruthy();
    expect(editProblem('Meet on Monday', 'Meet on Tuesday', true)).toBeTruthy();
    expect(editProblem('Meet at 5 PM', 'Meet at 5 AM', true)).toBeTruthy();
    expect(editProblem('We will ship it', 'We will not ship it', true)).toBeTruthy();
    expect(editProblem('Do not publish', 'Publish', true)).toBeTruthy();
    expect(editProblem('Send 40 units on Friday', 'Send the units.', true)).toBeTruthy();
  });
  it('accepts a dropped fact only when the speaker corrected themselves', () => {
    const said = 'The demo is on Wednesday at 11:30 AM. Actually, move it to Thursday at 2:45 PM.';
    expect(hasCorrectionCue(said)).toBe(true);
    expect(editProblem(said, 'The demo is on Thursday at 2:45 PM.', true)).toBe('');
    expect(editProblem(said, 'The demo is on Saturday at 2:45 PM.', true)).toBeTruthy();
    expect(editProblem('The demo is on Wednesday and the review is on Thursday.', 'The demo is on Thursday.', true)).toBeTruthy();
  });
  it('keeps paused paragraphs unless a paragraph was only a correction', () => {
    expect(editProblem('First\n\nSecond', 'First, second', true)).toBeTruthy();
    expect(editProblem('It starts at 9.\n\nSorry, I meant 10.', 'It starts at 10.', true, [['It starts at 9.', 'It starts at 10.'], ['Sorry, I meant 10.', '']])).toBe('');
    expect(editProblem('Call the bank.\n\nRenew the domain.', 'Call the bank.', true, [['Call the bank.', 'Call the bank.'], ['Renew the domain.', '']])).toBeTruthy();
  });
  it('puts back a content word the editor swapped for another word', () => {
    const fixed = revertWordSwaps('we are expecting some delays this week', 'We are experiencing some delays this week.');
    expect(fixed.text).toBe('We are expecting some delays this week.');
    expect(fixed.reverted).toHaveLength(1);
    expect(revertWordSwaps('Expecting delays today', 'Experiencing delays today.').text).toBe('Expecting delays today.');
  });
  it('leaves spelling, grammar and known terms alone', () => {
    expect(revertWordSwaps('the vendor recieved the shipment', 'The vendor received the shipment.').reverted).toEqual([]);
    expect(revertWordSwaps('he walk to the office yesterday', 'He walked to the office yesterday.').reverted).toEqual([]);
    expect(revertWordSwaps('open harvey in the browser', 'Open Harvionyx in the browser.', { allowed: ['Harvionyx'] }).reverted).toEqual([]);
    expect(revertWordSwaps('there going to the market', "They're going to the market.").reverted).toEqual([]);
  });
});

describe('numbered parts for the editor', () => {
  it('sends paused paragraphs as numbered parts and reads them back', () => {
    const prompt = wrapDictation('a\n\nb', ['a', 'b'], false);
    expect(prompt).toContain('[[1]] a');
    expect(prompt).toContain('[[2]] b');
    expect(readParts('[[1]] A.\n\n[[2]] B.', 2)).toEqual(['A.', 'B.']);
    expect(readParts('[[1]] A.\n[[2]]', 2)).toEqual(['A.', '']);
    expect(readParts('[[1]] A and B.', 2)).toBeNull();
    expect(readParts('[[2]] B.\n[[2]] A.', 2)).toBeNull();
    expect(readParts('Sure! [[1]] A.\n[[2]] B.', 2)).toBeNull();
  });
  it('returns the edited parts and rejects a merged answer', async () => {
    const service = (content: string) => createRewriteService({
      providers: { list: async () => [{ id: 'p', baseUrl: 'https://example.test/v1', model: 'm' }], getSecret: async () => 'k' },
      settings: { get: async () => ({ vocabulary: [], personalInstructions: '' }) },
      fetcher: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content } }] }) }),
    });
    const good = await service('[[1]] Call the bank.\n\n[[2]] Renew the domain.').rewrite('p', 'call the bank\n\nrenew the domain', 'clean', { preserveBlocks: true });
    expect(good.text).toBe('Call the bank.\n\nRenew the domain.');
    expect(good.parts).toEqual([['call the bank', 'Call the bank.'], ['renew the domain', 'Renew the domain.']]);
    await expect(service('Call the bank and renew the domain.').rewrite('p', 'call the bank\n\nrenew the domain', 'clean', { preserveBlocks: true })).rejects.toThrow(/paused paragraphs/);
  });
});

describe('spoken self-corrections', () => {
  it.each([
    ['Book eight seats for the workshop, sorry, I mean twelve seats.', 'Book twelve seats for the workshop.'],
    ['Email the proposal to Nisha, no wait, email it to Farhan.', 'Email the proposal to Farhan.'],
    ['The webinar begins at 3 PM on Friday.\n\nSorry, I meant it begins at 4 PM on Friday.', 'The webinar begins at 4 PM on Friday.'],
    ['Park near the north gate. Actually no, make that the south gate.', 'Park near the south gate.'],
    ['We need it by the 3rd, scratch that, the 10th.', 'We need it by the 10th.'],
  ])('resolves %j', (said, expected) => { expect(applyBacktrack(said)).toBe(expected); });
  it.each([
    'I paid the vendor. No wait, I also paid the driver.',
    'We missed the deadline. Sorry, the team was sick.',
    'I actually enjoyed the Friday session, and the Monday one was good too.',
    'We can meet on Wednesday or on Thursday, whichever suits you.',
    'He said no. Make that clear to everyone.',
    'Sorry, I mean no disrespect to the team.',
  ])('leaves %j alone', said => { expect(applyBacktrack(said)).toBe(said); });
});

describe('personal terms', () => {
  it('uses the capitalisation saved in the dictionary without special cases', () => {
    expect(restoreTermCasing('connect N8N to github with flow', ['n8n', 'GitHub', 'Flow'])).toBe('connect n8n to GitHub with flow');
    expect(restoreTermCasing('the iphone and IPHONE', ['iPhone'])).toBe('the iPhone and iPhone');
    expect(restoreTermCasing('unchanged text', [])).toBe('unchanged text');
    expect(formatEnglish('run it on N8N')).toBe('run it on N8N');
  });
  it('never learns text damaged by a wrong character encoding', () => {
    expect(learnCorrections('Meet at Societe today', 'Meet at SociÃ©tÃ© today')).toEqual([]);
    expect(learnCorrections('Send it to harvey onyx', 'Send it to Harvionyx')).toEqual([{ from: 'harvey onyx', to: 'Harvionyx' }]);
  });
});

describe('pipeline', () => {
  const base = { formatting: 'clean', pauseLayout: 'paragraphs', pauseMode: 'smart', pauseSeconds: 1.1, aiProviderId: 'p', vocabulary: ['n8n'] };
  const text = 'call the bank. renew the domain on N8N.';
  const stretched = words(text, [[0.2, 0.5], [0.5, 0.7], [0.7, 1.1], [1.1, 2.9], [2.9, 3.1], [3.1, 3.4], [3.4, 3.5], [3.5, 3.9]]);
  const pauses = { version: 1, duration: 4.2, speech: { start: 0.2, end: 3.9 }, pauses: [{ start: 1.15, end: 2.65 }] };
  const make = (rewrite: unknown, settings = base) => createDictationPipeline({
    settings: { get: async () => settings },
    localTranscribe: async () => ({ text, words: stretched, language: 'en' }),
    rewrite,
  });
  it('lays out measured pauses, keeps them through AI editing and reports quality', async () => {
    const rewrite = async (_id: string, input: string) => {
      const parts = input.split('\n\n');
      return { text: parts.map(part => part + '!').join('\n\n'), parts: parts.map(part => [part, part + '!']) };
    };
    const result = await make(rewrite).process({ recordingPath: 'a.webm', model: 'base', pauses });
    expect(result.text).toBe('Call the bank.!\n\nRenew the domain on n8n.!');
    expect(result.quality).toMatchObject({ editor: 'applied', pauseSource: 'audio+words', pausesHeard: 1, breaks: 1, reverted: 0 });
  });
  it('keeps the local text when the editor merges paused paragraphs', async () => {
    const result = await make(async () => ({ text: 'Call the bank and renew the domain on n8n.' })).process({ recordingPath: 'a.webm', model: 'base', pauses });
    expect(result.text).toBe('Call the bank.\n\nRenew the domain on n8n.');
    expect(result.quality.editor).toBe('rejected');
  });
  it('restores a swapped word instead of discarding the whole edit', async () => {
    const pipeline = createDictationPipeline({
      settings: { get: async () => base },
      localTranscribe: async () => ({ text: 'we are expecting delays this week', language: 'en' }),
      rewrite: async () => ({ text: 'We are experiencing delays this week.' }),
    });
    const result = await pipeline.process({ recordingPath: 'a.webm', model: 'base' });
    expect(result.text).toBe('We are expecting delays this week.');
    expect(result.quality).toMatchObject({ editor: 'applied', reverted: 1 });
  });
  it('supports separate lines and strict pauses', async () => {
    const result = await make(null, { ...base, aiProviderId: '', pauseLayout: 'lines', pauseMode: 'strict' }).process({ recordingPath: 'a.webm', model: 'base', pauses });
    expect(result.text).toBe('Call the bank.\nRenew the domain on n8n.');
  });
});

describe('settings and insights', () => {
  it('stores the pause mode and the lines layout', async () => {
    let file = '';
    const store = createSettingsStore('settings.json', { readFile: async () => { if (!file) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return file; }, writeFile: async (_p: string, data: string) => { file = data; }, mkdir: async () => undefined, rename: async () => undefined });
    expect((await store.get()).pauseMode).toBe('smart');
    expect((await store.update({ pauseMode: 'strict', pauseLayout: 'lines' })).pauseLayout).toBe('lines');
    await expect(store.update({ pauseMode: 'loose' })).rejects.toThrow();
  });
  it('summarises engine health from saved numbers only', () => {
    const quality = computeQuality([
      { createdAt: '', text: 'a', quality: { editor: 'applied', pauseSource: 'audio+words', breaks: 2, reverted: 1, confidence: 0.9, sttMs: 400, editMs: 600 } },
      { createdAt: '', text: 'b', quality: { editor: 'rejected', pauseSource: 'provider', breaks: 0, confidence: 0.4, sttMs: 600, editMs: 800 } },
      { createdAt: '', text: 'c' },
    ]);
    expect(quality).toMatchObject({ total: 2, measured: 1, breaks: 2, applied: 1, rejected: 1, restored: 1, unsure: 1 });
  });
});
