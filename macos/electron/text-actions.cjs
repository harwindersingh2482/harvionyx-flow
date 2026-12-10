// The text actions offered on selected text (browser right-click menu and the
// quick menu in desktop apps): fixed ones, plus the user's own.

const crypto = require('node:crypto');

const MAX_TEXT = 20000;
const MAX_CUSTOM = 12;
const SPEAK_KINDS = Object.freeze(['read', 'explain', 'podcast-short', 'podcast-full']);

const replyRules = language => `Write it as me, ${language === 'english' ? 'in English' : 'in the same language and script as the message (for example, a message in Hindi, Punjabi or Hindi typed in English letters gets a reply written the same way)'}, with the same level of formality as the message. Keep it short and natural, like something a person would actually send. Do not invent facts, dates, prices, names or commitments; where a detail only I can supply is needed, put a short placeholder in square brackets. Return only the reply text, with no quotes and no commentary.`;

// kind -> instruction given to the AI together with the selected text.
const ACTIONS = Object.freeze({
  'reply-yes': (gist, language) => `The selected text is a message someone sent me. Write my reply: I am interested and my answer is yes. ${replyRules(language)}`,
  'reply-no': (gist, language) => `The selected text is a message someone sent me. Write my reply: I politely decline, with thanks. ${replyRules(language)}`,
  'reply-details': (gist, language) => `The selected text is a message someone sent me. Write my reply: I thank them and ask for the further details I would need before deciding. ${replyRules(language)}`,
  'reply-custom': (gist, language) => `The selected text is a message someone sent me. Write my reply. What I want to say (JSON string): ${JSON.stringify(gist)}. ${replyRules(language)}`,
  summarise: () => 'Summarise the selected text in a few short bullet points, in the language it is written in. Keep names, numbers and dates exact. Return only the summary.',
  translate: () => 'Translate the selected text into English. If it is already in English, return it unchanged. Return only the translation.',
  rewrite: () => 'Rewrite the selected text so it is clear and correct, keeping its meaning, language, tone and all facts. Return only the rewritten text.',
});

// The fixed menu, in display order. `reply` items draft a message to send;
// `replace` items produce text that can take the place of the selection.
const MENU = Object.freeze([
  { id: 'reply-yes', title: 'Reply: yes, I am interested', reply: true },
  { id: 'reply-no', title: 'Reply: decline politely', reply: true },
  { id: 'reply-details', title: 'Reply: ask for more details', reply: true },
  { id: 'reply-custom', title: 'Reply in my own words…', reply: true, ask: true },
  { id: 'summarise', title: 'Summarise' },
  { id: 'translate', title: 'Translate to English', replace: true },
  { id: 'rewrite', title: 'Rewrite clearly', replace: true },
]);

const customId = kind => (typeof kind === 'string' && /^custom:[a-z0-9]{6,16}$/.test(kind) ? kind.slice(7) : '');

function instructionFor(kind, gist, { language = 'same', custom = [] } = {}) {
  const own = customId(kind);
  if (own) {
    const item = custom.find(entry => entry.id === own);
    if (!item) throw new Error('That menu item no longer exists');
    return `Follow this instruction of mine (JSON string) on the selected text: ${JSON.stringify(item.instruction)}. Do not invent facts, names or numbers that are not in the text or the instruction. Return only the result, with no commentary.`;
  }
  if (!Object.hasOwn(ACTIONS, kind)) throw new Error('Unknown action');
  const note = typeof gist === 'string' ? gist.trim().slice(0, 2000) : '';
  if (kind === 'reply-custom' && !note) throw new Error('Say what the reply should tell them');
  return ACTIONS[kind](note, language === 'english' ? 'english' : 'same');
}

function normaliseCustom(input, randomBytes = crypto.randomBytes) {
  const seen = new Set();
  const list = [];
  for (const raw of Array.isArray(input) ? input : []) {
    if (!raw || typeof raw !== 'object') continue;
    const title = String(raw.title || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const instruction = String(raw.instruction || '').trim().slice(0, 600);
    if (!title || !instruction) continue;
    let id = typeof raw.id === 'string' && /^[a-z0-9]{6,16}$/.test(raw.id) && !seen.has(raw.id) ? raw.id : '';
    while (!id || seen.has(id)) id = randomBytes(5).toString('hex');
    seen.add(id);
    list.push({ id, title, instruction });
    if (list.length >= MAX_CUSTOM) break;
  }
  return list;
}

// The user's own menu items, kept in their own small file in the app's data folder.
function createCustomActions({ file, io, randomBytes = crypto.randomBytes }) {
  let cached = null;
  async function list() {
    if (cached) return cached;
    try { cached = normaliseCustom(JSON.parse(await io.readFile(file, 'utf8')), randomBytes); } catch { cached = []; }
    return cached;
  }
  async function save(items) {
    cached = normaliseCustom(items, randomBytes);
    await io.writeFile(file, JSON.stringify(cached), 'utf8');
    return cached;
  }
  return Object.freeze({ list, save });
}

// Picks the AI provider the user chose for writing, or the only one saved.
async function resolveProvider(settings, providers) {
  const preferences = await settings.get();
  const list = await providers.list();
  const chosen = list.find(item => item.id === preferences.aiProviderId) || list[0];
  if (!chosen) throw new Error('Add an AI provider in Syllorbit Settings first');
  return chosen.id;
}

function createActionRunner({ settings, providers, rewrite, custom = null }) {
  const own = async () => (custom ? custom.list() : []);
  async function run({ kind, text, gist, language } = {}) {
    const source = typeof text === 'string' ? text.trim() : '';
    if (!source) throw new Error('Select some text first');
    if (source.length > MAX_TEXT) throw new Error('The selected text is too long; select a shorter part');
    const instruction = instructionFor(kind, gist, { language, custom: await own() });
    const providerId = await resolveProvider(settings, providers);
    const result = await rewrite(providerId, instruction, 'command', { selectedText: source });
    if (!result || typeof result.text !== 'string' || !result.text.trim()) throw new Error('The AI returned nothing');
    return result.text.trim();
  }
  async function known(kind) {
    if (typeof kind !== 'string') return false;
    if (Object.hasOwn(ACTIONS, kind)) return true;
    const id = customId(kind);
    return Boolean(id) && (await own()).some(item => item.id === id);
  }
  // Everything a menu should show: the fixed items, then the user's own.
  async function menu() {
    return [...MENU.map(item => ({ ...item })), ...(await own()).map(item => ({ id: `custom:${item.id}`, title: item.title, replace: true, custom: true }))];
  }
  return Object.freeze({ run, known, menu, customItems: async () => (await own()).map(item => ({ id: `custom:${item.id}`, title: item.title })) });
}

module.exports = { createActionRunner, createCustomActions, normaliseCustom, instructionFor, resolveProvider, ACTIONS, MENU, SPEAK_KINDS, MAX_TEXT, MAX_CUSTOM };
