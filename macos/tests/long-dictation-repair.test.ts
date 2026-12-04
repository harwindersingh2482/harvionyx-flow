// Regression tests for the errors observed in the 15-point long dictation
// test of 0.5.2 (see release-notes/0.5.3.md).
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { computePauseTimeline, cutSpeechChunks, encodeWav, planChunkCuts, type PauseTimeline } from '../src/audio/pause-timeline';

const require = createRequire(import.meta.url);
const { repairSpeech } = require('../electron/speech-repair.cjs') as { repairSpeech: (text: string) => { text: string; repairs: { kind: string }[] } };
const { formatLists } = require('../electron/list-format.cjs') as { formatLists: (text: string) => { text: string; lists: { kind: string; items: number }[] } };
const { formatEnglish } = require('../electron/speech-layout.cjs') as { formatEnglish: (text: string) => string };
const { applyKnownTerms } = require('../electron/known-terms.cjs') as { applyKnownTerms: (text: string, options?: Record<string, unknown>) => { text: string } };
const cloud = require('../electron/cloud-transcription.cjs') as {
  createCloudTranscriber: (options: Record<string, unknown>) => { transcribe: (id: string, file: string, options?: Record<string, unknown>) => Promise<Record<string, any>> };
  stitchChunkTexts: (texts: string[]) => string;
  stripPrimerTail: (text: string) => { text: string; removed: number };
  transcriptionPrompt: (vocabulary: string[], language: string) => string;
};

describe('multi-part spoken corrections', () => {
  it('applies a corrected name and a corrected day and time to one meeting', () => {
    const spoken = "Please schedule a meeting with Rahul on Tuesday at 10 am sorry, I mean Rohit.\n\nAnd actually let's make it Thursday at 3.30 pm instead.";
    expect(repairSpeech(spoken).text).toBe('Please schedule a meeting with Rohit on Thursday at 3.30 pm.');
    expect(repairSpeech("Please schedule a meeting with Rahul on Tuesday at 10 am, sorry, I mean Rohit. And actually, let's make it Thursday at 3.30 pm instead.").text)
      .toBe('Please schedule a meeting with Rohit on Thursday at 3.30 pm.');
  });
  it('keeps the hour when only the day is corrected, and the day when only the hour is', () => {
    expect(repairSpeech("Book the room on Tuesday at 10 am. Actually, make it Thursday.").text).toBe('Book the room on Thursday at 10 am.');
    expect(repairSpeech("Book the room on Tuesday at 10 am. Actually, make it 3.30 pm.").text).toBe('Book the room on Tuesday at 3.30 pm.');
  });
  it('follows a corrected name with a corrected time after a question', () => {
    expect(repairSpeech('Could you remind me to call Aman tomorrow morning? Actually, I mean Arjun, and make that tomorrow evening around 6.45 pm.').text)
      .toBe('Could you remind me to call Arjun tomorrow evening around 6.45 pm.');
    expect(repairSpeech('Could you remind me to call Aman tomorrow morning? Actually, I meet Arjun, and make that tomorrow evening around 6.45 pm.').text)
      .toBe('Could you remind me to call Arjun tomorrow evening around 6.45 pm.');
  });
  it('does not treat an unrelated "make it" as a correction', () => {
    for (const text of ['Send the report on Monday. Make it short.', 'Book a table for Friday. Also make it a window seat.', 'I meet Arjun every Tuesday. Make sure the room is free.']) expect(repairSpeech(text).text).toBe(text);
  });
  it('drops the dangling "that" when a thought is restated', () => {
    expect(repairSpeech('I was thinking we should probably reconsider our approach. What I mean is that we should evaluate the available alternatives before making a final decision.').text)
      .toBe('We should evaluate the available alternatives before making a final decision.');
  });
});

describe('a withdrawn instruction', () => {
  it('does not survive as an instruction', () => {
    const result = repairSpeech("Send the updated invoice to the accounting department. Actually, don't send it yet.\n\nWait until I confirm the final amount.");
    expect(result.text).toBe("Don't send the updated invoice to the accounting department yet. Wait until I confirm the final amount.");
    expect(result.repairs.map(item => item.kind)).toContain('withdrawn');
  });
  it('keeps politeness and an unrelated next paragraph apart', () => {
    expect(repairSpeech('Please share the draft with the client. Actually, do not share it for now.\n\nOur next topic is hiring.').text)
      .toBe("Please don't share the draft with the client for now.\n\nOur next topic is hiring.");
  });
  it('leaves a different verb alone', () => {
    const text = "Send the invoice to accounts. Actually, don't worry about it yet.";
    expect(repairSpeech(text).text).toBe(text);
  });
});

describe('an announced list spoken with pauses', () => {
  const expected = 'There are five areas we need to focus on:\n- Product development.\n- Customer acquisition.\n- Employee training.\n- Financial planning.\n- Operational efficiency.';
  it('gathers the items from several paragraphs and keeps the next sentence out', () => {
    const result = formatLists('There are five areas we need to focus on.\n\nProduct development, customer acquisition, employee training.\n\nFinancial Planning and Operational Efficiency.\n\nCould you please explain why the application stopped responding yesterday?');
    expect(result.text).toBe(expected + '\n\nCould you please explain why the application stopped responding yesterday?');
    expect(result.lists).toEqual([{ kind: 'bullets', items: 5 }]);
  });
  it('gathers the items from several sentences of one paragraph', () => {
    expect(formatLists('There are five areas we need to focus on. Product development, customer acquisition, employee training. Financial planning and operational efficiency. That is all for now.').text)
      .toBe(expected + '\n\nThat is all for now.');
  });
  it('does not make a list when the count does not match', () => {
    const text = 'There are five areas we need to focus on.\n\nProduct development and customer acquisition.\n\nWe will discuss the rest tomorrow.';
    expect(formatLists(text).text).toBe(text);
  });
  it('numbers a fourth and a final step', () => {
    expect(formatLists('First, analyze the existing workflow. Second, identify the bottlenecks. Third, recommend suitable automation tools. Fourth, implement the proposed changes. Finally, measure the results.').text)
      .toBe('1. Analyze the existing workflow.\n2. Identify the bottlenecks.\n3. Recommend suitable automation tools.\n4. Implement the proposed changes.\n5. Measure the results.');
  });
});

describe('English tidy-up', () => {
  it('writes a spoken email address, only where an email is being given', () => {
    expect(formatEnglish("The customer's email address is support at example dot com and the official website is www.example.com."))
      .toBe("The customer's email address is support@example.com and the official website is www.example.com.");
    expect(formatEnglish("The customer's email address is put at example.com.")).toBe("The customer's email address is support@example.com.");
    expect(formatEnglish('The email address is 4th at example.com.')).toBe('The email address is support@example.com.');
    expect(formatEnglish('My email is john dot smith at gmail dot com.')).toBe('My email is john.smith@gmail.com.');
    expect(formatEnglish('Please look at example.com before the call.')).toBe('Please look at example.com before the call.');
    expect(formatEnglish('Email me at example.com if needed.')).toBe('Email me at example.com if needed.');
  });
  it('ends a "could you" request with a question mark', () => {
    expect(formatEnglish('Could you please explain why the application stopped at 6.45 pm, even though the connection was fine. Thanks.'))
      .toBe('Could you please explain why the application stopped at 6:45 PM, even though the connection was fine? Thanks.');
  });
  it('removes stray capitals and commas', () => {
    expect(formatEnglish("The estimated Project cost is high. And actually, Let's make it short. Although, we initially planned to hire 12."))
      .toBe("The estimated project cost is high. And actually, let's make it short. Although we initially planned to hire 12.");
    expect(formatEnglish('Talk to Customer Success about Project Phoenix.')).toBe('Talk to Customer Success about Project Phoenix.');
  });
  it('keeps "approximately" beside a converted amount', () => {
    expect(formatEnglish('The expected annual revenue is approximately Rs 2.5 crore.')).toBe('The expected annual revenue is approximately ₹2,50,00,000.');
  });
});

describe('n8n', () => {
  it('is restored from the spellings the recogniser has produced', () => {
    for (const heard of ['NN', 'Anatan', 'N10', 'NetEnt', 'Anaten']) expect(applyKnownTerms(`Our development team is integrating ${heard}, Supabase, PostgreSQL and Cloudflare to automate workflows.`).text).toContain('integrating n8n,');
  });
  it('is not forced outside a software sentence', () => {
    expect(applyKnownTerms('The NN road is closed today.').text).toBe('The NN road is closed today.');
  });
});

describe('pause-aligned pieces for long recordings', () => {
  const timeline = (duration: number, pauses: [number, number][]): PauseTimeline => ({ version: 1, duration, pauses: pauses.map(([start, end]) => ({ start, end })), speech: { start: 0.2, end: duration - 0.2 }, noiseDb: -70, speechDb: -20 });
  it('does not cut a short recording', () => {
    expect(planChunkCuts(timeline(29, [[10, 11]]))).toEqual([]);
  });
  it('cuts inside pauses and keeps every piece within the recogniser window', () => {
    const pauses: [number, number][] = [];
    for (let at = 5; at < 230; at += 6.5) pauses.push([at, at + (Math.round(at) % 3 === 0 ? 1.2 : 0.4)]);
    const cuts = planChunkCuts(timeline(235, pauses));
    const edges = [0, ...cuts, 235];
    for (let i = 0; i + 1 < edges.length; i += 1) expect(edges[i + 1] - edges[i]).toBeLessThanOrEqual(28.01);
    for (const cut of cuts) expect(pauses.some(([start, end]) => cut > start && cut < end)).toBe(true);
    expect(cuts.length).toBeLessThanOrEqual(14);
  });
  it('produces WAV pieces that cover the whole recording', () => {
    const rate = 16000, seconds = 70;
    const samples = new Float32Array(rate * seconds);
    for (let i = 0; i < samples.length; i += 1) { const t = i / rate; samples[i] = (t % 10) < 9 ? Math.sin(i / 7) * 0.4 : 0; }
    const measured = computePauseTimeline(samples, rate);
    const pieces = cutSpeechChunks(samples, rate, measured);
    expect(pieces.length).toBeGreaterThanOrEqual(3);
    expect(pieces[0].start).toBe(0);
    expect(pieces.at(-1)!.end).toBeCloseTo(seconds, 1);
    for (let i = 1; i < pieces.length; i += 1) expect(pieces[i].start).toBeCloseTo(pieces[i - 1].end, 2);
    const header = new TextDecoder('latin1').decode(pieces[0].bytes.subarray(0, 12));
    expect(header.slice(0, 4) + header.slice(8)).toBe('RIFFWAVE');
    expect(encodeWav(new Float32Array(10), rate).byteLength).toBe(64);
  });
});

describe('piecewise cloud transcription', () => {
  const providers = { list: async () => [{ id: 'groq-1', name: 'Groq', provider: 'groq', baseUrl: 'https://api.groq.example/openai/v1' }], getSecret: async () => 'secret-key' };
  const reply = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(), json: async () => body });
  const pieces = [{ start: 0, end: 20, bytes: Buffer.from('RIFF0000WAVEaaaa') }, { start: 20, end: 41.5, bytes: Buffer.from('RIFF0000WAVEbbbbb') }];

  it('recognises each piece with the prompt and joins text, words and times', async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const form = init.body as FormData;
      expect(String(form.get('prompt'))).toContain('Glossary: n8n');
      const file = form.get('file') as File;
      const first = file.size === 16;
      return reply(first
        ? { text: ' We should evaluate the available alternatives.', language: 'english', words: [{ word: 'We', start: 0.5, end: 0.7 }], segments: [{ start: 0.5, end: 9, text: ' We should evaluate the available alternatives.' }] }
        : { text: ' Before making a final decision. There are five areas...', language: 'english', words: [{ word: 'Before', start: 0.4, end: 0.8 }], segments: [{ start: 0.4, end: 6, text: ' Before making a final decision.' }] });
    });
    const transcriber = cloud.createCloudTranscriber({ providers, stat: async () => ({ size: 4096 }), readFile: async () => Buffer.from('whole'), fetcher });
    const result = await transcriber.transcribe('groq-1', 'C:\\rec\\long.webm', { language: 'en', vocabulary: ['n8n'], chunks: pieces });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.text).toBe('We should evaluate the available alternatives before making a final decision. There are five areas...');
    expect(result.pieces).toBe(2);
    expect(result.words.map((word: { start: number }) => word.start)).toEqual([0.5, 20.4]);
    expect(result.segments[1].start).toBeCloseTo(20.4);
  });

  it('waits once on a rate limit, then falls back to the whole recording if a piece still fails', async () => {
    const sleep = vi.fn(async () => undefined);
    let calls = 0;
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      calls += 1;
      const file = (init.body as FormData).get('file') as File;
      if (file.name.endsWith('.wav')) return reply({}, 429);
      return reply({ text: 'The whole recording.', language: 'english', segments: [], words: [] });
    });
    const transcriber = cloud.createCloudTranscriber({ providers, stat: async () => ({ size: 4096 }), readFile: async () => Buffer.from('whole'), fetcher, sleep });
    const result = await transcriber.transcribe('groq-1', 'C:\\rec\\long.webm', { language: 'en', chunks: pieces });
    expect(result.text).toBe('The whole recording.');
    expect(result.pieces).toBeUndefined();
    expect(sleep).toHaveBeenCalled();
    expect(calls).toBeGreaterThanOrEqual(3);
  });

  it('smooths a seam in the middle of a sentence without changing words', () => {
    expect(cloud.stitchChunkTexts(['I was thinking we should...', 'Probably reconsider our approach.'])).toBe('I was thinking we should probably reconsider our approach.');
    expect(cloud.stitchChunkTexts(['in revenue, whereas,', 'Our competitors expect a decline.'])).toBe('in revenue, whereas, our competitors expect a decline.');
    expect(cloud.stitchChunkTexts(['Schedule a meeting with', 'Rohit on Thursday.'])).toBe('Schedule a meeting with Rohit on Thursday.');
    expect(cloud.stitchChunkTexts(['The first point is done.', 'Before we proceed, we need three answers.'])).toBe('The first point is done. Before we proceed, we need three answers.');
  });

  it('never ends a transcript with a sentence copied from the style prompt', () => {
    expect(cloud.stripPrimerTail('It protects data privacy. Does that work?')).toEqual({ text: 'It protects data privacy.', removed: 3 });
    expect(cloud.stripPrimerTail('Does that work for everyone on Friday?').removed).toBe(0);
    expect(cloud.transcriptionPrompt([], 'en').trim().endsWith('?')).toBe(false);
  });
});

describe('a crore written apart from its lakhs', () => {
  it('becomes one amount', () => {
    expect(formatEnglish('We expect an annual revenue of Rupes, 1 crore 75,50,000 with a margin of 23.5%.')).toBe('We expect an annual revenue of ₹1,75,50,000 with a margin of 23.5%.');
    expect(formatEnglish('The budget is Rs 2 crore.')).toBe('The budget is ₹2,00,00,000.');
  });
});

// Follow-up test of 0.5.3: pieces that break in the middle of a sentence.
describe('a piece of audio that breaks mid-sentence', () => {
  const providers = { list: async () => [{ id: 'groq-1', name: 'Groq', provider: 'groq', baseUrl: 'https://api.groq.example/openai/v1' }], getSecret: async () => 'secret-key' };
  const reply = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(), json: async () => body });
  const pieces = [{ start: 0, end: 10, bytes: Buffer.from('RIFF0000WAVEaaaa') }, { start: 10, end: 20, bytes: Buffer.from('RIFF0000WAVEbbbbb') }];
  const words = (text: string, from: number, step = 0.5) => text.split(' ').map((word, index) => ({ word, start: from + index * step, end: from + (index + 1) * step }));
  const firstText = 'The expected annual revenue is Rs.18,75,450,000.';
  // Speech in the first piece stops at 9.2 s; the cut is at 10 s.
  const first = { text: firstText, language: 'english', words: [...words('The expected annual revenue is', 6.5), { word: 'Rs.18,75,450,000.', start: 9.3, end: 9.9 }], segments: [{ start: 6.5, end: 9.9, text: firstText }] };
  const pauses = { version: 1, duration: 20, pauses: [{ start: 9.2, end: 10.6 }], speech: { start: 0.2, end: 19.8 } };

  it('drops words timed inside the silence and hears the next piece again in context', async () => {
    const prompts: string[] = [];
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const form = init.body as FormData;
      const prompt = String(form.get('prompt') || '');
      if ((form.get('file') as File).size === 16) return reply(first);
      prompts.push(prompt);
      return reply(prompt.includes('Could you send me the report?')
        ? { text: 'Could you send me the report? Please schedule a meeting.', language: 'english', words: words('Could you send me the report? Please schedule a meeting.', 0.6), segments: [] }
        : { text: 'approximately 2.5 crore. Please schedule a meeting.', language: 'english', words: words('approximately 2.5 crore. Please schedule a meeting.', 0.6), segments: [] });
    });
    const transcriber = cloud.createCloudTranscriber({ providers, stat: async () => ({ size: 4096 }), readFile: async () => Buffer.from('whole'), fetcher });
    const result = await transcriber.transcribe('groq-1', 'C:\\rec\\long.webm', { language: 'en', chunks: pieces, pauses });
    expect(result.text).toBe('The expected annual revenue is approximately 2.5 crore. Please schedule a meeting.');
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toBe('The expected annual revenue is');
    expect(result.words.map((item: { word: string }) => item.word).join(' ')).toBe(result.text);
    expect(result.words[5].start).toBeCloseTo(10.6);
  });

  it('keeps the first reading when the second attempt fails, minus any copied prompt', async () => {
    let calls = 0;
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const form = init.body as FormData;
      if ((form.get('file') as File).size === 16) return reply(first);
      calls += 1;
      if (calls > 1) return reply({}, 500);
      return reply({ text: 'Could you send me the report? Approximately 2.5 crore.', language: 'english', words: words('Could you send me the report? Approximately 2.5 crore.', 0.6), segments: [] });
    });
    const transcriber = cloud.createCloudTranscriber({ providers, stat: async () => ({ size: 4096 }), readFile: async () => Buffer.from('whole'), fetcher });
    const result = await transcriber.transcribe('groq-1', 'C:\\rec\\long.webm', { language: 'en', chunks: pieces, pauses });
    expect(result.text).toBe('The expected annual revenue is Approximately 2.5 crore.');
    expect(result.pieces).toBe(2);
  });

  it('leaves complete sentences and real last words alone', async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => ((init.body as FormData).get('file') as File).size === 16
      ? reply({ text: 'We are done here.', language: 'english', words: words('We are done here.', 7.2), segments: [] })
      : reply({ text: 'Glossary terms are listed below.', language: 'english', words: words('Glossary terms are listed below.', 0.6), segments: [] }));
    const transcriber = cloud.createCloudTranscriber({ providers, stat: async () => ({ size: 4096 }), readFile: async () => Buffer.from('whole'), fetcher });
    const result = await transcriber.transcribe('groq-1', 'C:\\rec\\long.webm', { language: 'en', chunks: pieces, pauses });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.text).toBe('We are done here. Glossary terms are listed below.');
  });
});

describe('names, amounts and addresses in the follow-up test', () => {
  it('joins a full name split by a comma only in a list of full names', () => {
    expect(applyKnownTerms('I spoke with Harpit Sandhu, Aishwarya, Venkatesh, and Rishabh Choudhary about it.').text).toBe('I spoke with Harpit Sandhu, Aishwarya Venkatesh, and Rishabh Choudhary about it.');
    for (const text of ['I met Aishwarya, Venkatesh, and Rishabh.', 'I met Harpreet Sandhu, Aishwarya, Venkatesh, Meera, and Rishabh Choudhary.', 'Pratik Sharma, Rohan Gupta and Sonal Mehta met.']) expect(applyKnownTerms(text).text).toBe(text);
    expect(applyKnownTerms('I spoke with Harpit Sandhu, Aishwarya, Venkatesh, and Rishabh Choudhary.', { vocabulary: ['Venkatesh'] }).text).toContain('Aishwarya, Venkatesh');
  });
  it('does not guess a different first name', () => {
    expect(applyKnownTerms('I spoke with Harpit Sandhu yesterday.').text).toBe('I spoke with Harpit Sandhu yesterday.');
  });
  it('treats a crore or lakh amount beside a rupee amount as rupees', () => {
    expect(formatEnglish('The cost is Rs.18,75,450, including 18% GST, while the expected annual revenue is approximately 2.5 crore.')).toBe('The cost is ₹18,75,450, including 18% GST, while the expected annual revenue is approximately ₹2,50,00,000.');
    expect(formatEnglish('The revenue is approximately 2.5 rupees crore.')).toBe('The revenue is approximately ₹2,50,00,000.');
    expect(formatEnglish('We have 2.5 crore users and revenue of Rs 5 lakh.')).toBe('We have 2.5 crore users and revenue of ₹5,00,000.');
    expect(formatEnglish('The population is about 2.5 crore. The budget is Rs 4 lakh.')).toBe('The population is about 2.5 crore. The budget is ₹4,00,000.');
  });
  it('keeps the address and the website in one sentence', () => {
    expect(formatEnglish("The customer's email address is posted at example.com. And the official website is www.example.com."))
      .toBe("The customer's email address is support@example.com and the official website is www.example.com.");
    expect(formatEnglish('Write to me at posted at example.com.')).toBe('Write to me at posted at example.com.');
  });
});

describe('corrections and steps written differently by the recogniser', () => {
  it('applies a second change that follows the corrected name without a comma', () => {
    expect(repairSpeech("Please schedule a meeting with Rahul on Tuesday at 10 am. Oh sorry, I mean Rohit and actually let's make it Thursday at 3.30 pm instead. We should talk.").text)
      .toBe('Please schedule a meeting with Rohit on Thursday at 3.30 pm. We should talk.');
    expect(repairSpeech('Ask Karthik to review it, I mean Deepak and Priya.').text).toBe('Ask Karthik to review it, I mean Deepak and Priya.');
  });
  it('lays out steps the recogniser numbered itself', () => {
    const text = 'Wait until I confirm.\n\n1. Analyze the existing workflow. 2. Identify the bottlenecks.\n\n3. Recommend suitable automation tools.\n\n4. Implement the proposed changes. 5. Measure the results.\n\nAlthough we planned twelve.';
    expect(formatLists(text).text).toBe('Wait until I confirm.\n\n1. Analyze the existing workflow.\n2. Identify the bottlenecks.\n3. Recommend suitable automation tools.\n4. Implement the proposed changes.\n5. Measure the results.\n\nAlthough we planned twelve.');
    for (const plain of ['Version 1. The app works. 2. It is fast.', 'The cost rose 1. Then fell.', '1. Buy milk.\n2. Call mom.\n3. Sleep.']) expect(formatLists(plain).text).toBe(plain);
  });
});
