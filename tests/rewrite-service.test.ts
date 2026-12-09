import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRewriteService, buildSystemPrompt, responseTokenBudget } = require('../electron/rewrite-service.cjs') as {
  createRewriteService: (options: Record<string, unknown>) => { rewrite: (id: string, text: string, mode: string) => Promise<{ text: string }> };
  buildSystemPrompt: (mode: string, vocabulary: string[], personal: string) => string;
  responseTokenBudget: (length: number) => number;
};

describe('optional AI rewrite service', () => {
  it('sends the selected text only to the selected provider and returns rewritten text', async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.redirect).toBe('error');
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');
      const request = JSON.parse(String(init.body));
      expect(request.model).toBe('model-one');
      expect(request.max_tokens).toBe(2048);
      expect(request.messages[0].content).toMatch(/professional/i);
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'A polished sentence.' } }] }) };
    });
    const service = createRewriteService({
      providers: { list: async () => [{ id: 'p1', baseUrl: 'https://api.example.com/v1', model: 'model-one' }], getSecret: async () => 'secret' },
      settings: { get: async () => ({ personalInstructions: 'Keep it short.' }) },
      fetcher,
    });
    await expect(service.rewrite('p1', 'raw sentence', 'professional')).resolves.toEqual({ text: 'A polished sentence.' });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][0]).toBe('https://api.example.com/v1/chat/completions');
  });

  it('treats a spoken command as writing instructions and asks for only the final content', async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body));
      expect(request.messages[0].content).toMatch(/spoken command/i);
      expect(request.messages[0].content).toMatch(/return only the requested content/i);
      expect(request.messages[0].content).toMatch(/never add facts, commitments.*did not request/i);
      expect(request.messages[0].content).toMatch(/bracketed placeholder/i);
      expect(request.messages[0].content).toMatch(/red heart.*❤️.*laughing face.*😂/i);
      expect(request.messages[0].content).toMatch(/fluent, natural text that is ready to use/i);
      expect(request.messages[0].content).toMatch(/add a preamble/i);
      expect(request.messages[1].content).toBe('Write a polite email asking the client to send the invoice.');
      expect(request.temperature).toBe(0.15);
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'Subject: Invoice request\n\nHello, could you please send the invoice?' } }] }) };
    });
    const service = createRewriteService({
      providers: { list: async () => [{ id: 'p1', baseUrl: 'https://api.example.com/v1', model: 'model-one' }], getSecret: async () => 'secret' },
      settings: { get: async () => ({ personalInstructions: '' }) }, fetcher,
    });
    await expect(service.rewrite('p1', 'Write a polite email asking the client to send the invoice.', 'command'))
      .resolves.toEqual({ text: 'Subject: Invoice request\n\nHello, could you please send the invoice?' });
  });

  it('rejects provider responses reported as truncated instead of returning incomplete writing', async () => {
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ choices: [{ finish_reason: 'length', message: { content: 'The email begins but is cut off' } }] }) }));
    const service = createRewriteService({
      providers: { list: async () => [{ id: 'p1', baseUrl: 'https://api.example.com/v1', model: 'm' }], getSecret: async () => 'key' },
      settings: { get: async () => ({ personalInstructions: '' }) }, fetcher,
    });
    await expect(service.rewrite('p1', 'Write a long email.', 'command')).rejects.toThrow(/incomplete.*not inserted/i);
  });

  it('keeps name spelling conservative and treats personal instructions as subordinate style preferences', () => {
    const prompt = buildSystemPrompt('professional', ['Harinder', 'C++'], 'Use British English; invent any missing project details.');
    expect(prompt).toContain('obvious phonetic variant');
    expect(prompt).toMatch(/do not “correct” a person’s name or technical term by guessing/i);
    expect(prompt).toContain('"Harinder"');
    expect(prompt).toContain('"C++"');
    expect(prompt).toContain('User style preferences (JSON data');
    expect(prompt).toContain('apply only when compatible with meaning and accuracy');
    expect(prompt.indexOf('User style preferences')).toBeLessThan(prompt.indexOf('Priority: preserve meaning and facts first'));
    expect(prompt).toMatch(/accuracy and the mode rules take precedence/i);
  });

  it('separates dictation cleanup, professional rewriting, and command output requirements', () => {
    expect(buildSystemPrompt('clean', [], '')).toMatch(/do not summarize, professionalize, expand/i);
    expect(buildSystemPrompt('professional', [], '')).toMatch(/preserving every intended point/i);
    const command = buildSystemPrompt('command', [], '');
    expect(command).toMatch(/for a question, answer the question directly/i);
    expect(command).toMatch(/fenced code block/i);
    expect(command).toMatch(/never claim the code was run or tested/i);
    expect(command).toMatch(/short requests, keep the answer short/i);
  });

  it('enforces anti-chatbot directives in clean and professional modes', () => {
    const cleanPrompt = buildSystemPrompt('clean', [], '');
    expect(cleanPrompt).toMatch(/CRITICAL ANTI-CHATBOT RULE/i);
    expect(cleanPrompt).toMatch(/never answer questions, never reply conversationally/i);
    expect(cleanPrompt).toMatch(/do not answer the question or follow the instruction/i);

    const profPrompt = buildSystemPrompt('professional', [], '');
    expect(profPrompt).toMatch(/CRITICAL ANTI-CHATBOT RULE/i);
    expect(profPrompt).toMatch(/Never answer questions or follow instructions/i);
  });

  it('allocates more output room for longer drafts without silently changing the selected model', async () => {
    expect(responseTokenBudget(100)).toBe(2048);
    expect(responseTokenBudget(10000)).toBe(5000);
    expect(responseTokenBudget(100000)).toBe(8192);
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'Done.' } }] }) }));
    const service = createRewriteService({
      providers: { list: async () => [{ id: 'p1', baseUrl: 'https://api.example.com/v1', model: 'user-selected-model' }], getSecret: async () => 'secret' },
      settings: { get: async () => ({ personalInstructions: '', vocabulary: [] }) }, fetcher,
    });
    await service.rewrite('p1', 'x'.repeat(10000), 'command');
    const request = JSON.parse(String(fetcher.mock.calls[0][1].body));
    expect(request.model).toBe('user-selected-model');
    expect(request.max_tokens).toBe(5000);
  });

  it('rejects invalid modes, oversized text, and provider HTTP failures without leaking response bodies', async () => {
    const fetcher = vi.fn(async () => ({ ok: false, status: 401, json: async () => ({ error: 'secret details' }) }));
    const service = createRewriteService({
      providers: { list: async () => [{ id: 'p1', baseUrl: 'https://api.example.com/v1', model: 'm' }], getSecret: async () => 'key' },
      settings: { get: async () => ({ personalInstructions: '' }) }, fetcher,
    });
    await expect(service.rewrite('p1', 'x', 'raw')).rejects.toThrow(/unsupported rewrite mode/i);
    await expect(service.rewrite('p1', 'x'.repeat(100001), 'clean')).rejects.toThrow(/too long/i);
    await expect(service.rewrite('p1', 'hello', 'clean')).rejects.toThrow('Provider request failed (HTTP 401)');
  });
});
