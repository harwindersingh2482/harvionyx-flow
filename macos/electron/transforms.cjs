// One-key transforms applied to selected text by the AI provider.

const BUILTIN_TRANSFORMS = Object.freeze([
  { id: 'polish', name: 'Polish', prompt: 'Polish this text: fix grammar, spelling, punctuation and awkward phrasing, keep the meaning, tone, language and length about the same.' },
  { id: 'shorter', name: 'Make shorter', prompt: 'Make this text noticeably shorter and tighter while keeping every important point and the original tone.' },
  { id: 'bullets', name: 'Bullet points', prompt: 'Turn this text into a clear, concise bulleted list using "- " bullets. Keep all facts.' },
  { id: 'professional', name: 'Professional', prompt: 'Rewrite this text in a clear, polite, professional tone suitable for work email.' },
  { id: 'friendly', name: 'Friendly', prompt: 'Rewrite this text in a warm, friendly, conversational tone.' },
  { id: 'grammar', name: 'Fix grammar only', prompt: 'Fix only grammar, spelling and punctuation. Do not change word choice, tone or structure otherwise.' },
  { id: 'translate-en', name: 'Translate to English', prompt: 'Translate this text into natural, fluent English. If it is already English, return it with only grammar fixes.' },
  { id: 'prompt', name: 'Prompt-engineer', prompt: 'Rewrite this text as a clear, well-structured prompt for an AI assistant: state the goal, context, constraints and the expected output format. Do not answer it.' },
]);

function listTransforms(custom = []) {
  return [...BUILTIN_TRANSFORMS.map(item => ({ ...item, builtin: true })), ...(Array.isArray(custom) ? custom : []).map(item => ({ ...item, builtin: false }))];
}

function resolveTransform(id, custom = []) {
  return listTransforms(custom).find(item => item.id === id) || null;
}

module.exports = { BUILTIN_TRANSFORMS, listTransforms, resolveTransform };
