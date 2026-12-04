import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { replaceSpokenEmojiCommands } = require('../electron/spoken-emoji.cjs') as { replaceSpokenEmojiCommands: (text: string) => string };

describe('spoken emoji commands', () => {
  it('converts explicit emoji phrases and keeps surrounding punctuation', () => {
    expect(replaceSpokenEmojiCommands('Send a red heart emoji, please.')).toBe('Send a ❤️, please.');
    expect(replaceSpokenEmojiCommands('Please add a red heart.')).toBe('Please add a ❤️.');
    expect(replaceSpokenEmojiCommands('thumbs up emoji!')).toBe('👍!');
    expect(replaceSpokenEmojiCommands('love emoji')).toBe('❤️');
    expect(replaceSpokenEmojiCommands('laughing face')).toBe('😂');
  });

  it('supports common spoken emoji names without changing ordinary words', () => {
    expect(replaceSpokenEmojiCommands('smiling face emoji and fire emoji')).toBe('😊 and 🔥');
    expect(replaceSpokenEmojiCommands('I love this and laugh often')).toBe('I love this and laugh often');
  });
});
