import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { detectAudioExtension, MAX_IMPORT_BYTES } = require('../electron/import-audio.cjs') as {
  detectAudioExtension: (name: string, bytes: Uint8Array) => string;
  MAX_IMPORT_BYTES: number;
};

describe('external audio import validation', () => {
  it('accepts supported formats only when the file header matches its extension', () => {
    expect(detectAudioExtension('meeting.wav', Buffer.from('RIFF0000WAVEdata'))).toBe('.wav');
    expect(detectAudioExtension('meeting.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))).toBe('.webm');
    expect(detectAudioExtension('meeting.mp3', Buffer.from('ID3payload'))).toBe('.mp3');
    expect(() => detectAudioExtension('meeting.wav', Buffer.from('not an audio file'))).toThrow(/format/i);
    expect(() => detectAudioExtension('meeting.exe', Buffer.from('MZ'))).toThrow(/unsupported/i);
  });

  it('rejects empty and oversized imports', () => {
    expect(() => detectAudioExtension('empty.wav', new Uint8Array())).toThrow(/empty/i);
    expect(MAX_IMPORT_BYTES).toBe(250 * 1024 * 1024);
  });
});
