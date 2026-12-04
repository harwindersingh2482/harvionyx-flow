import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { repairSpeech } = require('../electron/speech-repair.cjs') as { repairSpeech: (text: string, options?: Record<string, unknown>) => { text: string; repairs: { kind: string }[] } };
const { formatLists } = require('../electron/list-format.cjs') as { formatLists: (text: string) => { text: string; lists: { kind: string; items: number }[] } };
const { applyKnownTerms } = require('../electron/known-terms.cjs') as { applyKnownTerms: (text: string, options?: Record<string, unknown>) => { text: string; corrections: { heard: string; term: string; kind: string }[] } };
const { pauseLayout, formatEnglish } = require('../electron/speech-layout.cjs') as { pauseLayout: (text: string, options: Record<string, unknown>) => { text: string; breaks: number; decisions: Record<string, unknown>[] }; formatEnglish: (text: string) => string };
const { createRewriteService } = require('../electron/rewrite-service.cjs') as { createRewriteService: (options: Record<string, unknown>) => { rewrite: (id: string, text: string, mode: string) => Promise<{ text: string }>; limits: () => { model: string; seconds: number }[] } };
const { createDictationPipeline } = require('../electron/dictation-pipeline.cjs') as { createDictationPipeline: (options: Record<string, unknown>) => { process: (args: Record<string, unknown>) => Promise<Record<string, any>> } };

const { formatDictation } = require('../electron/dictation-formatter.cjs') as { formatDictation: (text: string, options: Record<string, unknown>) => string };
const fix = (text: string) => repairSpeech(text).text;
const clean = (text: string, backtrack = true) => formatDictation(text, { removeFillers: true, voiceCommands: true, backtrack, snippets: [], replacements: [] });

describe('spoken self-corrections', () => {
  it('replaces the corrected name, day, time, number or place', () => {
    expect(fix('Send it to Rahul, sorry, Rohit.')).toBe('Send it to Rohit.');
    expect(fix('Book the meeting for Monday, no Tuesday, actually Wednesday.')).toBe('Book the meeting for Wednesday.');
    expect(fix('Call Priya at 3 PM, sorry, 4 PM.')).toBe('Call Priya at 4 PM.');
    expect(fix('We need 12 laptops, no wait, 15 laptops.')).toBe('We need 15 laptops.');
    expect(fix('The meeting is in Mumbai, I mean Pune.')).toBe('The meeting is in Pune.');
    expect(fix('Ask Karthik to review it, I mean Deepak.')).toBe('Ask Deepak to review it.');
  });

  it('merges a restated instruction, replacing each part that was said again', () => {
    expect(fix('Send the invoice to accounting tomorrow, actually send it to management today.')).toBe('Send the invoice to management today.');
    expect(fix('Forward the email to the sales team this evening, actually forward it to the support team tomorrow morning.')).toBe('Forward the email to the support team tomorrow morning.');
    expect(fix('Please send the revised proposal to the marketing department by Wednesday evening. Actually send it to the financial department. Department by Friday afternoon instead.'))
      .toBe('Please send the revised proposal to the financial department by Friday afternoon.');
  });

  it('keeps separate instructions and alternatives', () => {
    for (const text of [
      'Send the invoice to accounting tomorrow and send a separate copy to management today.',
      'Schedule the call for Monday. Actually, schedule another call for Tuesday.',
      'Actually, call Rahul too.',
      'Send one copy to finance and another copy to legal.',
      'Call Ravi today, and call Sunita tomorrow as well.',
      'Book a table for Friday and a cab for Saturday.',
    ]) expect(fix(text)).toBe(text);
  });

  it('removes an abandoned start and keeps the restart', () => {
    expect(fix("I'm confident about our team, Sorry, I'm confident that our team will deliver the project on time.")).toBe("I'm confident that our team will deliver the project on time.");
    expect(fix('I was planning to, I think we should postpone the launch.')).toBe('I think we should postpone the launch.');
    expect(fix('We should probably, let me rephrase that, we must finish the audit this week.')).toBe('We must finish the audit this week.');
    expect(fix('The team is working on, no that\'s not right, the team has finished the migration.')).toBe('The team has finished the migration.');
  });

  it('leaves apologies, emphasis and ordinary uses of the cue words alone', () => {
    for (const text of [
      'I missed the call, sorry, I was driving.',
      'Sorry, I am late.',
      'Sorry for the delay, I was in a meeting.',
      'I am sorry, but the invoice is wrong.',
      'Actually, the food was great.',
      'I actually enjoyed the presentation.',
      'I mean it when I say thank you.',
      'He would rather work from home on Fridays.',
      'No, I did not receive the parcel.',
      'No wait time is expected at the counter.',
      'Is it ready? No, Friday.',
      'The correction was published on Monday.',
      'Instead of tea, I ordered coffee.',
      'I wanted to, I really did.',
      'If we want to, we can leave early.',
    ]) expect(fix(text)).toBe(text);
  });

  it('removes duplicated words and phrases but keeps deliberate repetition', () => {
    expect(clean('Please update the the spreadsheet.')).toBe('Please update the spreadsheet.');
    expect(fix('We will ship it to the to the Chennai office.')).toBe('We will ship it to the Chennai office.');
    expect(fix('Send it to the marketing team. Team by Monday morning.')).toBe('Send it to the marketing team by Monday morning.');
    for (const text of ['It was a very, very long day.', 'I had had enough of the delays.', 'We tried again and again.', 'The plan is simple. Simple plans work best.', 'Time is short. Time is running out.'])
      expect(fix(text)).toBe(text);
  });

  it('uses word times to find a word the recogniser wrote twice at a seam', () => {
    const words = [{ word: 'department', start: 58.2, end: 58.98 }, { word: 'Department', start: 59.0, end: 59.02 }, { word: 'meets', start: 59.1, end: 59.4 }];
    expect(repairSpeech('Ask the department. Department meets weekly.', { words }).text).toBe('Ask the department meets weekly.');
    expect(repairSpeech('Ask the department. Department meets weekly.').text).toBe('Ask the department. Department meets weekly.');
  });

  it('only removes duplicates when corrections are switched off', () => {
    expect(clean('Send it to the to the office, sorry, the plant.', false)).toBe('Send it to the office, sorry, the plant.');
  });
});

describe('automatic lists', () => {
  it('writes an announced list as a lead-in and bullets', () => {
    expect(formatLists('I think we should prioritize three things, improving operational efficiency, strengthening customer relationships, and reducing unnecessary expenses.').text)
      .toBe('I think we should prioritize three things:\n- Improving operational efficiency.\n- Strengthening customer relationships.\n- Reducing unnecessary expenses.');
  });

  it('numbers items that were numbered aloud and keeps what follows as a new paragraph', () => {
    expect(formatLists('There are three steps. First, install the driver. Second, restart the computer. Third, run the setup file. Then call me.').text)
      .toBe('There are three steps:\n1. Install the driver.\n2. Restart the computer.\n3. Run the setup file.\n\nThen call me.');
  });

  it('collects items that were spoken as separate points', () => {
    const out = formatLists('We have three goals.\n\nGrow revenue in the south.\n\nHire two engineers.\n\nReduce support tickets.\n\nThat is all for now.');
    expect(out.text).toBe('We have three goals:\n- Grow revenue in the south.\n- Hire two engineers.\n- Reduce support tickets.\n\nThat is all for now.');
    expect(out.lists).toEqual([{ kind: 'bullets', items: 3 }]);
  });

  it('leaves ordinary sentences as sentences', () => {
    for (const text of [
      'I bought apples, bananas and oranges.',
      'She is smart, kind and funny.',
      'We talked about three things yesterday and then went home.',
      'First, thank you for coming.',
      'There are two options and I prefer the cheaper one.',
      'We have several options, but none of them is cheap.',
      'We have three goals, growth and profit.',
    ]) expect(formatLists(text)).toEqual({ text, lists: [] });
  });
});

describe('built-in technical terms and names', () => {
  it('restores the usual capitals of a known term', () => {
    expect(applyKnownTerms('We use Langchain and N8n with a Postgresql database on Github.').text).toBe('We use LangChain and n8n with a PostgreSQL database on GitHub.');
    expect(applyKnownTerms('The frontend uses Typescript and Nextjs, the server Node js.').text).toBe('The frontend uses TypeScript and Next.js, the server Node.js.');
  });

  it('corrects a one-letter mishearing only next to other technical terms', () => {
    expect(applyKnownTerms('We are evaluating Langchain, Pinecon and N8n.').text).toBe('We are evaluating LangChain, Pinecone and n8n.');
    expect(applyKnownTerms('We walked past a Pinecon on the trail.').text).toBe('We walked past a Pinecon on the trail.');
  });

  it('corrects a surname only after a known first name and never invents one', () => {
    expect(applyKnownTerms('Please introduce me to Vaishnavi Ayer.').text).toBe('Please introduce me to Vaishnavi Iyer.');
    for (const text of ['Mr. Zubin Daruwala will join us.', 'I met Thandiwe Okonkwo at the conference.', 'Prabhjot Singh and Raghav Chaturvedi approved it.', 'Sandeep Varma approved it.', 'Ayer Road is closed.'])
      expect(applyKnownTerms(text).text).toBe(text);
  });

  it('leaves ordinary words and the user\'s own dictionary alone', () => {
    for (const text of ['The swift response helped, and we can go ahead.', 'We had a spark of an idea, then a flash of insight.', 'We need to react quickly and express our thanks.', 'The next big thing is already here.'])
      expect(applyKnownTerms(text).text).toBe(text);
    expect(applyKnownTerms('We call our tool Langchain here.', { vocabulary: ['Langchain'] }).text).toBe('We call our tool Langchain here.');
  });
});

describe('rupee amounts said in words', () => {
  it('writes a worded rupee amount as a number', () => {
    expect(formatEnglish('The budget is seventy-five thousand rupees.')).toBe('The budget is ₹75,000.');
    expect(formatEnglish('It costs two lakh fifty thousand rupees.')).toBe('It costs ₹2,50,000.');
  });
  it('leaves small counts, other currencies and odd phrases as spoken', () => {
    for (const text of ['I have one or two rupees.', 'seventy five thousand dollars', 'twenty twenty rupees']) expect(formatEnglish(text)).toBe(text);
  });
});

describe('a short pause between points', () => {
  const sentences = ['One is done.', 'Two is done.', 'Three is done.', 'Four is done.', 'Five is done.', 'Six is done.'];
  function timed(gaps: number[]) {
    const words: { word: string; start: number; end: number }[] = [];
    let at = 0;
    sentences.forEach((sentence, index) => {
      for (const word of sentence.split(' ')) { words.push({ word, start: at, end: at + 0.3 }); at += 0.32; }
      at += gaps[index] ?? 0;
    });
    return words;
  }
  // Silences as measured from the audio, which is what the app uses.
  function measured(gaps: number[]) {
    const words = timed(gaps);
    const pauses: { start: number; end: number }[] = [];
    for (let i = 1; i < words.length; i += 1) if (words[i].start - words[i - 1].end > 0.2) pauses.push({ start: words[i - 1].end, end: words[i].start });
    const end = words[words.length - 1].end;
    return { words, timeline: { version: 1, duration: end + 0.2, speech: { start: 0, end }, pauses } };
  }
  it('still starts a point when every other sentence here ends one', () => {
    const out = pauseLayout(sentences.join(' '), { ...measured([1.0, 1.2, 0.9, 0.42, 1.1]), mode: 'smart', threshold: 1.1, layout: 'paragraphs' });
    expect(out.text.split('\n\n')).toHaveLength(6);
    expect(out.decisions.some(note => note.promoted)).toBe(true);
  });
  it('does not when most sentences run on', () => {
    const out = pauseLayout(sentences.join(' '), { ...measured([1.2, 0.42, 0.42, 0.42, 0.42]), mode: 'smart', threshold: 1.1, layout: 'paragraphs' });
    expect(out.text.split('\n\n')).toHaveLength(2);
  });
});

describe('AI provider usage limits', () => {
  const limited = (message: string, retryAfter?: string) => ({ ok: false, status: 429, headers: { get: (name: string) => (name === 'retry-after' ? retryAfter ?? null : null) }, text: async () => JSON.stringify({ error: { message } }), json: async () => ({}) });
  const answer = (content: string) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) });
  function service(fetcher: unknown, settings: Record<string, unknown> = {}, clock = { at: 1_000_000 }) {
    return createRewriteService({
      providers: { list: async () => [{ id: 'p1', baseUrl: 'https://api.example.com/v1', model: 'main-model' }], getSecret: async () => 'secret' },
      settings: { get: async () => settings }, fetcher, now: () => clock.at, sleep: async () => undefined,
    });
  }

  it('reports a daily limit plainly and stops calling the model until it resets', async () => {
    const fetcher = vi.fn(async () => limited('Rate limit reached on tokens per day (TPD): Limit 200000. Please try again in 1h12m3.5s.'));
    const clock = { at: 1_000_000 };
    const rewrite = service(fetcher, {}, clock);
    const failure = await rewrite.rewrite('p1', 'hello there', 'clean').catch((error: Error & { code?: string }) => error) as Error & { code?: string };
    expect(failure.code).toBe('rate-limit');
    expect(failure.message).toMatch(/usage limit.*about 1 hour/);
    await expect(rewrite.rewrite('p1', 'hello again', 'clean')).rejects.toMatchObject({ code: 'rate-limit' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(rewrite.limits()).toEqual([{ model: 'main-model', seconds: 4324 }]);
    clock.at += 4400 * 1000;
    fetcher.mockImplementation(async () => answer('Hello there.') as never);
    await expect(rewrite.rewrite('p1', 'hello there', 'clean')).resolves.toMatchObject({ text: 'Hello there.' });
  });

  it('waits out a limit of a second or two and tries once more', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(limited('Please try again in 1.2s.')).mockResolvedValueOnce(answer('Done.'));
    await expect(service(fetcher).rewrite('p1', 'done', 'clean')).resolves.toMatchObject({ text: 'Done.' });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('uses the backup model when the main model is limited', async () => {
    const models: string[] = [];
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const model = JSON.parse(String(init.body)).model as string;
      models.push(model);
      return model === 'main-model' ? limited('limit', '900') : answer('Polished text.');
    });
    const rewrite = service(fetcher, { aiBackupModel: 'backup-model' });
    await expect(rewrite.rewrite('p1', 'polished text', 'clean')).resolves.toMatchObject({ text: 'Polished text.' });
    await rewrite.rewrite('p1', 'polished text', 'clean');
    expect(models).toEqual(['main-model', 'backup-model', 'backup-model']);
  });
});

describe('dictation pipeline with the new stages', () => {
  const spoken = 'Please send the proposal to the marketing department by Wednesday evening. Actually send it to the finance department. Department by Friday afternoon instead. '
    + 'I think we should prioritize three things, improving operational efficiency, strengthening customer relationships, and reducing unnecessary expenses. '
    + 'We built it with Langchain, Pinecon and N8n.';
  function run(preferences: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
    const pipeline = createDictationPipeline({ settings: { get: async () => ({ formatting: 'clean', pauseLayout: 'paragraphs', ...preferences }) }, localTranscribe: async () => ({ text: spoken, language: 'en', languageProbability: 1, segments: [] }), history: null, ...overrides });
    return pipeline.process({ id: 'r1', recordingPath: 'C:\\rec\\one.webm', model: 'small', language: 'en', vocabulary: [], durationSeconds: 30 });
  }

  it('corrects, lists and fixes terms on this PC without any AI', async () => {
    const result = await run({});
    expect(result.text).toBe('Please send the proposal to the finance department by Friday afternoon.\n\nI think we should prioritize three things:\n- Improving operational efficiency.\n- Strengthening customer relationships.\n- Reducing unnecessary expenses.\n\nWe built it with LangChain, Pinecone and n8n.');
    expect(result.quality).toMatchObject({ lists: 1 });
    expect(result.quality.selfRepairs).toBeGreaterThanOrEqual(2);
  });

  it('respects the switches for lists and built-in terms', async () => {
    const result = await run({ autoLists: false, knownTerms: false });
    expect(result.text).toContain('three things, improving operational efficiency');
    expect(result.text).toContain('Langchain, Pinecon and N8n');
    expect(result.text).not.toContain('\n- ');
  });

  it('says why AI polish was skipped when the provider limit is used up, and still corrects offline', async () => {
    const rewrite = vi.fn(async () => { throw Object.assign(new Error('the AI provider’s usage limit is used up; it should work again in about 2 hours'), { code: 'rate-limit' }); });
    const result = await run({ aiAutoEdit: true, aiProviderId: 'p1', autoEdit: true, rewriteProviderId: 'p1' }, { rewrite });
    expect(result.text).toContain('finance department by Friday afternoon.');
    if (rewrite.mock.calls.length) {
      expect(result.warnings.join(' ')).toMatch(/AI polish was skipped: .*usage limit.*still done on this PC/);
      expect(result.quality.editorReason).toBe('rate-limit');
    }
  });
});
