const SPOKEN_EMOJI_PHRASES = Object.freeze([
  { pattern: /\b(?:red\s+heart(?:\s+emoji)?|heart\s+emoji|love\s+emoji)\b/gi, emoji: '❤️' },
  { pattern: /\b(?:laugh(?:ing)?\s+emoji|laughing\s+face(?:\s+emoji)?)\b/gi, emoji: '😂' },
  { pattern: /\b(?:smile\s+emoji|smiling\s+face(?:\s+emoji)?)\b/gi, emoji: '😊' },
  { pattern: /\bthumbs\s+up(?:\s+emoji)?\b/gi, emoji: '👍' },
  { pattern: /\bfire\s+emoji\b/gi, emoji: '🔥' },
  { pattern: /\bparty\s+popper(?:\s+emoji)?\b/gi, emoji: '🎉' },
  { pattern: /\bthinking\s+face(?:\s+emoji)?\b/gi, emoji: '🤔' },
]);

function replaceSpokenEmojiCommands(text) {
  if (typeof text !== 'string') throw new Error('Transcript must be text');
  return SPOKEN_EMOJI_PHRASES.reduce((result, item) => result.replace(item.pattern, item.emoji), text);
}

module.exports = { replaceSpokenEmojiCommands };
