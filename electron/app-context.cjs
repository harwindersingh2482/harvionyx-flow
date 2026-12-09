// Classifies the foreground application so dictation can follow the
// per-category writing style the user picked (messaging, work, email, other).

const STYLES = Object.freeze(['formal', 'casual', 'very-casual', 'excited']);
const CATEGORIES = Object.freeze(['messaging', 'work', 'email', 'other']);

const PROCESS_CATEGORIES = Object.freeze({
  messaging: ['slack', 'discord', 'teams', 'ms-teams', 'whatsapp', 'telegram', 'signal', 'messenger', 'skype', 'zoom', 'element', 'wechat', 'line'],
  email: ['outlook', 'olk', 'thunderbird', 'mailspring', 'hxoutlook', 'spark', 'em client', 'mailbird'],
  work: ['winword', 'excel', 'powerpnt', 'onenote', 'notion', 'obsidian', 'code', 'cursor', 'devenv', 'idea64', 'pycharm64', 'webstorm64', 'sublime_text', 'notepad++', 'notepad', 'acrobat', 'figma', 'linear', 'jira', 'clickup', 'asana', 'evernote', 'wordpad', 'windowsterminal', 'powershell', 'cmd'],
});
const TITLE_HINTS = Object.freeze([
  { category: 'email', pattern: /\b(?:gmail|outlook|inbox|proton\s?mail|yahoo\s?mail|compose|new message)\b/i },
  { category: 'messaging', pattern: /\b(?:slack|discord|whatsapp|telegram|messenger|microsoft teams|google chat|linkedin messaging|x \/ messages)\b/i },
  { category: 'work', pattern: /\b(?:google docs|google sheets|google slides|notion|confluence|jira|linear|github|gitlab|figma|asana|trello|clickup|airtable|word|excel)\b/i },
]);

function classifyApplication(processName, title) {
  const name = typeof processName === 'string' ? processName.trim().toLocaleLowerCase().replace(/\.exe$/, '') : '';
  for (const category of ['messaging', 'email', 'work']) {
    if (name && PROCESS_CATEGORIES[category].includes(name)) return category;
  }
  const windowTitle = typeof title === 'string' ? title : '';
  for (const hint of TITLE_HINTS) {
    if (hint.pattern.test(windowTitle)) return hint.category;
  }
  return 'other';
}

function normaliseAppStyles(value) {
  const result = { messaging: 'formal', work: 'formal', email: 'formal', other: 'formal' };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  for (const category of CATEGORIES) if (STYLES.includes(value[category])) result[category] = value[category];
  return result;
}

// Purely typographic style changes that never alter the words themselves.
function applyLocalStyle(text, style) {
  if (typeof text !== 'string' || !text) return text;
  if (style === 'very-casual') {
    return text
      .replace(/(^|[.!?]\s+|\n+)(\p{Lu})(?=\p{Ll})/gu, (_m, lead, letter) => lead + letter.toLocaleLowerCase())
      .replace(/(^|\s)I(?=[\s'’,.!?]|$)/g, '$1i')
      .replace(/\.$/, '');
  }
  // Casual: a single-sentence message drops its final full stop, like chat.
  if (style === 'casual') return /[.!?]\s/.test(text) ? text : text.replace(/\.$/, '');
  if (style === 'excited') return text.replace(/\.$/, '!');
  return text;
}

// Ctrl+C in a console window interrupts the running program instead of
// copying, so selection capture is never attempted there.
const CONSOLE_PROCESSES = new Set(['windowsterminal', 'wt', 'cmd', 'powershell', 'pwsh', 'conhost', 'openconsole', 'mintty', 'alacritty', 'wezterm-gui', 'putty', 'kitty', 'hyper', 'tabby', 'warp', 'bash', 'wsl', 'ubuntu']);

function isSelectionCopyUnsafe(processName) {
  const name = typeof processName === 'string' ? processName.trim().toLocaleLowerCase().replace(/\.exe$/, '') : '';
  return !name || CONSOLE_PROCESSES.has(name);
}

// Code editors copy the whole current line when Ctrl+C is pressed with nothing
// selected. Only in these apps is a lone line ending in a newline treated as
// "no selection"; everywhere else (a triple-clicked paragraph in a browser or
// in Word ends in a newline too) it is a real selection.
const LINE_COPY_EDITORS = new Set(['code', 'code - insiders', 'vscodium', 'cursor', 'windsurf', 'trae', 'antigravity', 'zed', 'devenv', 'sublime_text', 'idea64', 'pycharm64', 'webstorm64', 'phpstorm64', 'rider64', 'clion64', 'goland64', 'rubymine64', 'datagrip64', 'studio64']);

function copiesLineWithoutSelection(processName) {
  const name = typeof processName === 'string' ? processName.trim().toLocaleLowerCase().replace(/\.exe$/, '') : '';
  return LINE_COPY_EDITORS.has(name);
}

module.exports = { classifyApplication, normaliseAppStyles, applyLocalStyle, isSelectionCopyUnsafe, copiesLineWithoutSelection, STYLES, CATEGORIES };
