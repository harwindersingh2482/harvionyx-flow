import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const formatter = require('../electron/dictation-formatter.cjs') as {
  formatDictation: (text: unknown, options?: Record<string, unknown>) => string;
  removeFillers: (text: string) => string;
  applyVoiceCommands: (text: string) => string;
  applySnippets: (text: string, snippets: unknown) => string;
  applyReplacements: (text: string, replacements: unknown) => string;
  countWords: (text: unknown) => number;
};

describe('offline dictation formatter', () => {
  it('removes hesitation sounds without touching real words', () => {
    expect(formatter.formatDictation('um I think uh we should go')).toBe('I think we should go');
    expect(formatter.formatDictation('the umbrella is under the album')).toBe('The umbrella is under the album');
    expect(formatter.formatDictation('um okay', { removeFillers: false })).toBe('Um okay');
  });

  it('applies spoken line, paragraph and scratch-that commands', () => {
    expect(formatter.formatDictation('send the report new line thanks')).toBe('Send the report\nThanks');
    expect(formatter.formatDictation('first point new paragraph second point')).toBe('First point\n\nSecond point');
    expect(formatter.formatDictation('Meet at five. Actually meet at six scratch that. Meet at seven.')).toBe('Meet at five. Meet at seven.');
    expect(formatter.formatDictation('send the report new line thanks', { voiceCommands: false })).toBe('Send the report new line thanks');
  });

  it('tidies spacing and capitalises sentences', () => {
    expect(formatter.formatDictation('hello , world . how are you ?')).toBe('Hello, world. How are you?');
    expect(formatter.formatDictation('  ')).toBe('');
    expect(formatter.formatDictation(42)).toBe('');
  });

  it('expands snippets and applies personal replacements case-insensitively on word boundaries', () => {
    const snippets = [{ trigger: 'my calendar link', expansion: 'https://cal.example/me' }];
    expect(formatter.formatDictation('please see my calendar link', { snippets })).toBe('Please see https://cal.example/me');
    expect(formatter.applySnippets('my calendaring link', snippets)).toBe('my calendaring link');
    const replacements = [{ from: 'harvey onyx', to: 'Harvionyx' }];
    expect(formatter.formatDictation('open Harvey Onyx flow', { replacements })).toBe('Open Harvionyx flow');
    expect(formatter.applyReplacements('harvey onyxes', replacements)).toBe('harvey onyxes');
    expect(formatter.applyReplacements('a.b', [{ from: 'a.b', to: 'x' }, { from: '', to: 'bad' }, null])).toBe('x');
  });

  it('counts words including contractions, hyphenation and numbers', () => {
    expect(formatter.countWords("It's a well-known fact, 42 times.")).toBe(6);
    expect(formatter.countWords('')).toBe(0);
    expect(formatter.countWords(undefined)).toBe(0);
  });
});
