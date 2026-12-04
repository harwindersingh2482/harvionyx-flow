import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createTranscriptionProgressParser } = require('../electron/transcription-progress.cjs');

describe('transcription progress parser', () => {
  it('converts worker JSON progress to readable messages, including split chunks', () => {
    const messages: string[] = [];
    const parser = createTranscriptionProgressParser((message: string) => messages.push(message));
    parser.push(Buffer.from('{"progress":"Loading local '));
    parser.push(Buffer.from('base model"}\n{"progress":"Transcribing audio"}\n'));
    expect(messages).toEqual(['Loading local base model', 'Transcribing audio']);
  });

  it('flushes a final unterminated plain-text diagnostic safely', () => {
    const send = vi.fn();
    const parser = createTranscriptionProgressParser(send);
    parser.push('worker warning');
    parser.flush();
    expect(send).toHaveBeenCalledWith('worker warning');
  });
});
