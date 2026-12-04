import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import fixture from './fixtures/real-six-sentences.json';

const require = createRequire(import.meta.url);
const { pauseLayout, renderPoints, formatEnglish, sanitizeTimeline } = require('../electron/speech-layout.cjs');
const { editProblem, revertWordSwaps } = require('../electron/edit-guard.cjs');
const { applyBacktrack } = require('../electron/backtrack.cjs');
const { formatDictation } = require('../electron/dictation-formatter.cjs');
const { correctVocabulary } = require('../electron/vocabulary-correction.cjs');
const { createDictationPipeline } = require('../electron/dictation-pipeline.cjs');
const { createPauseProfile, thresholdsFrom, MIN_SAMPLES } = require('../electron/pause-profile.cjs');
const { createDictationTrace } = require('../electron/dictation-trace.cjs');
const { transcriptionPrompt, isPrimerEcho } = require('../electron/cloud-transcription.cjs');
const P = require('../electron/pronunciation.cjs');

type Word = { word: string; start: number; end: number };
// Sentences spoken one after another with the same silence between them.
function spoken(sentences: string[], gap: number) {
  let t = 0.3;
  const words: Word[] = [];
  const pauses: { start: number; end: number }[] = [];
  sentences.forEach((sentence, index) => {
    for (const word of sentence.split(' ')) { words.push({ word, start: t, end: t + 0.3 }); t += 0.32; }
    if (index < sentences.length - 1) { pauses.push({ start: t + 0.02, end: t + gap - 0.02 }); t += gap; }
  });
  return { text: sentences.join(' '), words, timeline: { version: 1, duration: t + 0.4, speech: { start: 0.3, end: t }, pauses } };
}
const SIX = ['Call the bank about the loan.', 'Renew the domain today.', 'Send the invoice to Priya.', 'Book the flight for Monday.', 'Review the hiring plan.', 'Order new laptops for the team.'];
const TEN = ['Buy milk.', 'Call Asha.', 'Pay rent.', 'Fix the gate.', 'Email the bank.', 'Book a cab.', 'Renew the pass.', 'Water the plants.', 'Print the form.', 'Charge the laptop.'];

function pipelineFor(source: ReturnType<typeof spoken> | { text: string; words?: Word[] }, settings: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return createDictationPipeline({
    settings: { get: async () => ({ formatting: 'clean', pauseLayout: 'paragraphs', pauseMode: 'smart', pauseSeconds: 1.1, vocabulary: [], ...settings }) },
    localTranscribe: async () => ({ text: source.text, words: source.words, language: 'en' }),
    ...extra,
  });
}
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

describe('earlier fixes stay fixed', () => {
  it('keeps "expecting" when the editor writes "experiencing"', () => {
    const source = 'We are expecting the payment by Friday.';
    expect(revertWordSwaps(source, 'We are experiencing the payment by Friday.').text).toBe(source);
  });
  it('writes rupee amounts with Indian grouping and percentages with a sign', () => {
    expect(formatEnglish('The budget is 275000 rupees.')).toBe('The budget is ₹2,75,000.');
    expect(formatEnglish('The budget is Rs 275000 and growth is 17.5 percent.')).toBe('The budget is ₹2,75,000 and growth is 17.5%.');
  });
  it('moves a meeting from Tuesday to Friday', () => {
    expect(applyBacktrack('Schedule the review for Tuesday. Actually, move it to Friday.')).toBe('Schedule the review for Friday.');
    expect(applyBacktrack('The call is on Tuesday, actually Friday, at 4 PM.')).toBe('The call is on Friday at 4 PM.');
    expect(applyBacktrack('Let us meet on Tuesday, actually Friday.')).toBe('Let us meet on Friday.');
  });
  it('leaves a list of days and an ordinary "actually" alone', () => {
    const list = 'We are open Monday, Tuesday, Friday, and Sunday.';
    expect(applyBacktrack(list)).toBe(list);
    expect(applyBacktrack('I actually like the Friday plan.')).toBe('I actually like the Friday plan.');
  });
  it('removes fillers and repeated words', () => {
    expect(formatDictation('um so we are uh expecting the the payment', { removeFillers: true })).toBe('So we are expecting the payment');
  });
  it('accepts a subject-verb agreement fix in the last sentence', () => {
    const source = 'The invoices is ready. The team are waiting and the numbers is final.';
    const edited = 'The invoices are ready. The team are waiting and the numbers are final.';
    expect(editProblem(source, edited)).toBeFalsy();
    expect(revertWordSwaps(source, edited).text).toBe(edited);
  });
});

describe('professional formatting', () => {
  it.each([
    ['2 lakh 75 thousand rupees', '₹2,75,000'],
    ['Rs 2.75 lakh', '₹2,75,000'],
    ['1 crore 20 lakh rupees', '₹1,20,00,000'],
    ['2 lakh 75,000 rupees', '₹2,75,000'],
    ['INR 1500000', '₹15,00,000'],
    ['17.5 percent', '17.5%'],
    ['12 per cent', '12%'],
    ['at 5 pm', 'at 5 PM'],
    ['at 10:30 p.m. today', 'at 10:30 PM today'],
  ])('%s -> %s', (input, output) => { expect(formatEnglish(input)).toBe(output); });
  it('does not invent a currency or collapse a range', () => {
    for (const text of ['10 lakh people came', 'between 2 lakh and 3 lakh rupees', 'It costs 500 dollars', 'version 2.75 is out', 'room 275000']) expect(formatEnglish(text)).toBe(text);
  });
  it('keeps the full stop after a dotted time that ends a sentence', () => {
    expect(formatEnglish('We start at 5 p.m. Then we eat.')).toBe('We start at 5 PM. Then we eat.');
  });
});

describe('strict pause modes', () => {
  const shapes: [string, (text: string) => string[]][] = [
    ['paragraphs', text => text.split('\n\n')],
    ['lines', text => text.split('\n')],
    ['bullets', text => text.split('\n').map(line => line.replace(/^• /, ''))],
    ['numbered', text => text.split('\n').map(line => line.replace(/^\d+\. /, ''))],
  ];
  const editors: [string, unknown][] = [
    ['no AI', null],
    ['an AI that merges points', async () => ({ text: SIX.slice(0, 2).join(' ').replace('. R', ' and r') + ' ' + SIX.slice(2).join(' ') })],
    ['an AI that drops points', async (_id: string, input: string) => ({ text: input.split('\n\n').slice(0, 4).join('\n\n') })],
    ['an AI that splits a point', async (_id: string, input: string) => ({ text: input.replace('Call the bank about the loan.', 'Call the bank.\n\nAsk about the loan.') })],
    ['an AI that reorders points', async (_id: string, input: string) => ({ text: input.split('\n\n').reverse().join('\n\n') })],
  ];
  for (const [layout, split] of shapes) for (const [name, rewrite] of editors) {
    it(`${layout}: six pauses give six points with ${name}`, async () => {
      const source = spoken(SIX, 2);
      const result = await pipelineFor(source, { pauseLayout: layout, pauseMode: 'strict', aiProviderId: rewrite ? 'p' : '' }, { rewrite }).process({ recordingPath: 'a.webm', model: 'base', pauses: source.timeline, purpose: 'dictation' });
      expect(split(result.text)).toEqual(SIX);
      expect(result.quality.points).toBe(6);
    });
  }
  it('numbers the points in order', async () => {
    const source = spoken(SIX, 2);
    const result = await pipelineFor(source, { pauseLayout: 'numbered', pauseMode: 'strict' }).process({ recordingPath: 'a.webm', model: 'base', pauses: source.timeline });
    expect(result.text.split('\n').map((line: string) => line.slice(0, 3))).toEqual(['1. ', '2. ', '3. ', '4. ', '5. ', '6. ']);
  });
  it('keeps the editor’s wording when it keeps every point', async () => {
    const source = spoken(['call the bank about the loan', 'renew the domain today', 'send the invoice to priya'], 2);
    const rewrite = async (_id: string, input: string) => ({ text: input.split('\n\n').map(part => part.replace(/[.]?$/, '!')).join('\n\n') });
    const result = await pipelineFor(source, { pauseLayout: 'bullets', pauseMode: 'strict', aiProviderId: 'p' }, { rewrite }).process({ recordingPath: 'a.webm', model: 'base', pauses: source.timeline });
    expect(result.quality.editor).toBe('applied');
    expect(result.text.split('\n')).toHaveLength(3);
    expect(result.text).toContain('!');
  });
  it('ten short points with one-second pauses give ten points', () => {
    const source = spoken(TEN, 1);
    for (const options of [{ words: source.words }, {}]) {
      const strict = pauseLayout(source.text, { ...options, timeline: source.timeline, mode: 'strict', threshold: 0.9, layout: 'numbered' });
      expect(strict.breaks).toBe(9);
      expect(renderPoints(strict.text, 'numbered').split('\n')).toHaveLength(10);
    }
  });
  it('continuous mode never breaks', () => {
    const source = spoken(SIX, 2);
    expect(pauseLayout(source.text, { words: source.words, timeline: source.timeline, layout: 'off' }).text).toBe(source.text);
  });
  it('a spoken correction may remove a point, and nothing else does', async () => {
    const source = spoken(['Book the flight for Monday.', 'No wait, book the flight for Tuesday.', 'Review the hiring plan.'], 2);
    const result = await pipelineFor(source, { pauseLayout: 'bullets', pauseMode: 'strict', backtrack: true }).process({ recordingPath: 'a.webm', model: 'base', pauses: source.timeline });
    expect(result.text).toContain('Tuesday');
    expect(result.text).not.toContain('Monday');
    expect(result.text).toContain('Review the hiring plan.');
  });
});

describe('pauses without good provider timing', () => {
  const source = spoken(SIX, 2);
  it('places every break from the audio alone when the provider sends no timestamps', () => {
    for (const mode of ['smart', 'strict']) {
      const result = pauseLayout(source.text, { timeline: source.timeline, mode });
      expect(result).toMatchObject({ breaks: 5, source: 'audio+text', estimated: 5 });
      expect(result.text.split('\n\n')).toEqual(SIX);
    }
  });
  it('ignores provider timestamps that disagree with the measured audio', () => {
    const wrong = source.words.map(word => ({ word: word.word, start: word.start * 0.6 + 1.5, end: word.end * 0.6 + 1.5 }));
    const result = pauseLayout(source.text, { words: wrong, timeline: source.timeline, mode: 'strict' });
    expect(result.text.split('\n\n')).toEqual(SIX);
  });
  it('falls back to provider timestamps when the recording could not be measured', () => {
    expect(pauseLayout(source.text, { words: source.words })).toMatchObject({ breaks: 5, source: 'provider' });
  });
  it('explains every pause it measured', () => {
    const result = pauseLayout(source.text, { words: source.words, timeline: source.timeline });
    expect(result.decisions).toHaveLength(5);
    for (const note of result.decisions) {
      expect(note).toMatchObject({ action: 'break', kind: 'sentence' });
      expect(typeof note.reason).toBe('string');
      expect(note.seconds).toBeGreaterThan(1.5);
    }
  });
  it('natural mode does not break on a short pause inside an unfinished sentence, strict mode does', () => {
    const text = 'We should move the launch to next week because the build is late.';
    const parts = text.split(' ');
    let t = 0.2;
    const words: Word[] = [];
    let pause = { start: 0, end: 0 };
    parts.forEach((word, index) => { words.push({ word, start: t, end: t + 0.3 }); t += 0.32; if (index === 5) { pause = { start: t + 0.02, end: t + 1.28 }; t += 1.3; } });
    const timeline = { version: 1, duration: t + 0.3, speech: { start: 0.2, end: t }, pauses: [pause] };
    const natural = pauseLayout(text, { words, timeline, mode: 'smart' });
    expect(natural.breaks).toBe(0);
    expect(natural.decisions[0]).toMatchObject({ action: 'ignored', kind: 'inside' });
    expect(pauseLayout(text, { words, timeline, mode: 'strict' }).breaks).toBe(1);
  });
  it('rejects a damaged timeline instead of trusting it', () => {
    expect(sanitizeTimeline({ duration: -1, speech: { start: 0, end: 1 }, pauses: [] })).toBeNull();
    expect(sanitizeTimeline({ duration: 5, speech: { start: 0, end: 4 }, pauses: new Array(500).fill({ start: 1, end: 2 }) })).toBeNull();
  });
});

describe('a real six-sentence recording (timing only, no words kept)', () => {
  const data = fixture as unknown as { duration: number; speech: { start: number; end: number }; pauses: { start: number; end: number }[]; text: string; wordTimes: { s: number; e: number }[]; sentences: number };
  const timeline = { version: 1, duration: data.duration, speech: data.speech, pauses: data.pauses };
  const tokens = data.text.split(' ');
  const words = data.wordTimes.map((time, index) => ({ word: tokens[index], start: time.s, end: time.e }));
  it.each([['smart', true], ['strict', true], ['smart', false], ['strict', false]])('%s mode, provider words %s: one block per sentence', (mode, withWords) => {
    const result = pauseLayout(data.text, { ...(withWords ? { words } : {}), timeline, mode, threshold: 1.1 });
    expect(result.breaks).toBe(data.sentences - 1);
    expect(result.text.split('\n\n')).toHaveLength(data.sentences);
  });
});

describe('personal pause profile', () => {
  it('needs enough samples before it changes anything', () => {
    expect(thresholdsFrom({ sentence: [1.6, 1.8], inside: [] }, 1.1)).toEqual({});
  });
  it('learns a shorter sentence pause from a speaker who pauses briefly', () => {
    // Two clear groups: short pauses between sentences of one point, long ones between points.
    const sentence = [...Array.from({ length: MIN_SAMPLES }, (_, index) => 0.5 + (index % 3) * 0.03), ...Array.from({ length: MIN_SAMPLES }, (_, index) => 1.6 + (index % 3) * 0.1)];
    const learned = thresholdsFrom({ sentence, inside: [] }, 1.1);
    expect(learned.sentenceThreshold).toBeGreaterThan(0.56);
    expect(learned.sentenceThreshold).toBeLessThanOrEqual(1.1);
    // One group only: nothing to learn, the chosen length stands.
    expect(thresholdsFrom({ sentence: Array(MIN_SAMPLES + 4).fill(1.5), inside: [] }, 1.1).sentenceThreshold).toBeUndefined();
  });
  it('records measured pauses only, and forgets on request', async () => {
    const files = new Map<string, string>();
    const fs = {
      readFile: async (file: string) => { if (!files.has(file)) throw new Error('missing'); return files.get(file)!; },
      writeFile: async (file: string, body: string) => { files.set(file, body); },
      mkdir: async () => undefined,
      unlink: async (file: string) => { files.delete(file); },
    };
    const profile = createPauseProfile({ filePath: 'C:/data/pause-profile.json', fs });
    await profile.record([{ kind: 'sentence', seconds: 1.4 }, { kind: 'inside', seconds: 0.4 }, { kind: 'sentence', seconds: 2, estimated: true }, { kind: 'other', seconds: 1 }]);
    expect(await profile.summary()).toMatchObject({ sentence: 1, inside: 1, ready: false });
    expect(JSON.stringify([...files.values()])).not.toMatch(/[a-z]{12,}/i);
    await profile.clear();
    expect(await profile.summary()).toMatchObject({ sentence: 0, inside: 0 });
    expect(files.size).toBe(0);
  });
});

describe('names and terms never seen before', () => {
  it.each([['Sreyas', 'Shreyas'], ['Tanmai', 'Tanmay'], ['Gurprit', 'Gurpreet'], ['Dillon', 'Dhillon'], ['Quadrant', 'Qdrant'], ['Baibhav', 'Vaibhav'], ['Barma', 'Verma']])('%s sounds like %s', (heard, term) => {
    expect(P.soundsAlike(heard, term)).toBe(true);
  });
  it.each([['Karma', 'Verma'], ['Sharma', 'Verma'], ['Rishika', 'Rishabh'], ['Bob', 'Viv'], ['Eva', 'Ivy'], ['Monday', 'Mumbai']])('%s is not %s', (heard, term) => {
    expect(P.soundsAlike(heard, term)).toBe(false);
  });
  it('reads letters and digits aloud to match how a term is spoken', () => {
    expect(P.spokenForm('n8n')).toBe('en eight en');
    expect(P.spokenForm('K8s')).toMatch(/^kay eight/);
    expect(P.soundsAlike('Anetan', 'n8n')).toBe(true);
  });
  it('fixes a taught pronunciation and close variants of it', () => {
    const aliases = P.aliasIndex([{ term: 'Zylkor', heard: ['Sil Core'] }], []);
    const out = correctVocabulary('Send the report to Sil Core today and Silcor tomorrow.', ['Zylkor'], { aliases });
    expect(out.text).toBe('Send the report to Zylkor today and Zylkor tomorrow.');
    expect(correctVocabulary('Send the report to Sil Core today.', ['Zylkor']).text).toContain('Sil Core');
    expect(out.corrections[0]).toMatchObject({ term: 'Zylkor' });
  });
  it('keeps at most a few pronunciations per term and ignores junk', () => {
    let list: { term: string; heard: string[] }[] = [];
    for (let index = 0; index < 20; index++) list = P.mergePronunciations(list, [{ term: 'Zylkor', heard: 'Silkor ' + 'abcdefghijklmnopqrst'[index] }]) || list;
    expect(list).toHaveLength(1);
    expect(list[0].heard).toHaveLength(12);
    for (const heard of ['Zylkor', 'zylkor', '', 'x'.repeat(90), list[0].heard[0]]) expect(P.mergePronunciations(list, [{ term: 'Zylkor', heard }])).toBeNull();
  });
  describe('AI name check is only trusted when the sound agrees', () => {
    const text = 'I travel daily to meet Abhishek Barma about Anetan and the 500 rupees.';
    const accept = (proposals: unknown[], vocabulary: string[] = []) => P.acceptRepairs(text, proposals, { vocabulary }).map((item: { heard: string; term: string }) => `${item.heard}>${item.term}`);
    it('accepts a sound-alike name', () => {
      expect(accept([{ heard: 'Abhishek Barma', likely: 'Abhishek Verma' }, { heard: 'Anetan', likely: 'n8n' }])).toEqual(['Abhishek Barma>Abhishek Verma', 'Anetan>n8n']);
    });
    it('rejects an ordinary word, a different name, a number and text that was not said', () => {
      expect(accept([{ heard: 'daily', likely: 'Delhi' }, { heard: 'Abhishek Barma', likely: 'Abhinav Sharma' }, { heard: '500', likely: '5000' }, { heard: 'Zomato', likely: 'Zomato Ltd' }, { heard: 'meet', likely: 'Meet' }])).toEqual([]);
    });
    it('never rewrites a spelling the user put in the dictionary', () => {
      expect(accept([{ heard: 'Barma', likely: 'Verma' }], ['Barma'])).toEqual([]);
    });
  });
  it('applies an accepted name fix in the pipeline, remembers it, and drops a rejected one', async () => {
    const remembered: unknown[] = [];
    const repair = vi.fn(async () => [{ heard: 'Anetan', likely: 'n8n' }, { heard: 'workflow', likely: 'Workday' }]);
    const pipeline = pipelineFor({ text: 'Move the workflow to Anetan tonight.' }, { aiProviderId: 'p', vocabulary: ['n8n'], pauseLayout: 'off' }, { repair, rewrite: async (_id: string, input: string) => ({ text: input }), rememberHeard: (pairs: unknown[]) => { remembered.push(...pairs); } });
    const result = await pipeline.process({ recordingPath: 'a.webm', model: 'base', purpose: 'dictation' });
    await settle();
    expect(result.text).toBe('Move the workflow to n8n tonight.');
    expect(result.quality.repaired).toBe(1);
    expect(remembered).toEqual([{ term: 'n8n', heard: 'Anetan' }]);
  });
  it('does not ask the AI about names when the setting is off', async () => {
    const repair = vi.fn(async () => []);
    await pipelineFor({ text: 'Move the workflow to Anetan tonight.' }, { aiProviderId: 'p', termRepair: false, pauseLayout: 'off' }, { repair, rewrite: async (_id: string, input: string) => ({ text: input }) }).process({ recordingPath: 'a.webm', model: 'base', purpose: 'dictation' });
    expect(repair).not.toHaveBeenCalled();
  });
});

describe('speech recognition primer', () => {
  it('asks for punctuation and lists the user’s terms', () => {
    const prompt = transcriptionPrompt(['Zylkor', 'n8n'], 'en');
    expect(prompt).toMatch(/[,.]/);
    expect(prompt).toContain('Zylkor');
  });
  it('recognises the primer coming back as a transcript of silence', () => {
    const primer = transcriptionPrompt([], 'en');
    expect(isPrimerEcho(primer)).toBe(true);
    expect(isPrimerEcho('Please send the invoice to the finance team today.')).toBe(false);
  });
});

describe('dictation details (opt-in)', () => {
  const source = spoken(SIX.slice(0, 3), 2);
  it('records nothing unless it is switched on', async () => {
    const saveTrace = vi.fn();
    await pipelineFor(source, {}, { saveTrace }).process({ recordingPath: 'a.webm', model: 'base', pauses: source.timeline, purpose: 'dictation' });
    await settle();
    expect(saveTrace).not.toHaveBeenCalled();
  });
  it('records pauses, decisions, stages, timings and the final text when on', async () => {
    const saveTrace = vi.fn();
    const result = await pipelineFor(source, { dictationTrace: true }, { saveTrace }).process({ recordingPath: 'a.webm', model: 'base', pauses: source.timeline, purpose: 'dictation', durationSeconds: 9 });
    await settle();
    expect(saveTrace).toHaveBeenCalledTimes(1);
    const trace = saveTrace.mock.calls[0][0];
    expect(trace.final).toBe(result.text);
    expect(trace.pause).toMatchObject({ heard: 2, breaks: 2 });
    expect(trace.pause.decisions).toHaveLength(2);
    expect(trace.timeline.pauses).toHaveLength(2);
    expect(trace.provider.words).toHaveLength(source.words.length);
    expect(trace.stages.length).toBeGreaterThan(1);
    expect(trace.stages[0].text).toBe(source.text);
    expect(Number.isFinite(trace.timings.stt)).toBe(true);
    expect(Number.isFinite(trace.timings.total)).toBe(true);
    expect(JSON.stringify(trace)).not.toMatch(/api[_-]?key|authorization/i);
  });
  it('keeps only the newest traces and can delete them all', async () => {
    const files = new Map<string, string>();
    const fs = {
      mkdir: async () => undefined,
      writeFile: async (file: string, body: string) => { files.set(file.replace(/\\/g, '/'), body); },
      readFile: async (file: string) => { const body = files.get(file.replace(/\\/g, '/')); if (body === undefined) throw new Error('missing'); return body; },
      readdir: async () => [...files.keys()].map(file => file.split('/').pop()!),
      unlink: async (file: string) => { files.delete(file.replace(/\\/g, '/')); },
      rm: async (file: string) => { files.delete(file.replace(/\\/g, '/')); },
      rename: async (from: string, to: string) => { const a = from.replace(/\\/g, '/'); files.set(to.replace(/\\/g, '/'), files.get(a)!); files.delete(a); },
    };
    const store = createDictationTrace({ directory: 'C:/data/traces', fs, keep: 3 });
    const ids: string[] = [];
    for (let index = 0; index < 5; index++) { ids.push(await store.save({ at: new Date(2026, 0, 1, 0, 0, index).toISOString(), final: `text ${index}`, pause: { heard: 1, breaks: 1, decisions: [] }, timings: { total: 10 } })); await new Promise(resolve => setTimeout(resolve, 3)); }
    const list = await store.list();
    expect(list).toHaveLength(3);
    expect((await store.get(list[0].id)).final).toBe('text 4');
    await expect(store.get('../../settings')).rejects.toThrow();
    await store.clear();
    expect(await store.list()).toHaveLength(0);
  });
});
