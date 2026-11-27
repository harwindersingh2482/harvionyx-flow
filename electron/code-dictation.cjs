// Developer mode: spoken casing commands and identifier recognition for code
// editors and terminals. "camel case user id" -> userId, "snake case max
// retries" -> max_retries, and "user id" -> userId when userId is on screen.

const CODE_PROCESSES = new Set(['code', 'code - insiders', 'cursor', 'windsurf', 'devenv', 'idea64', 'pycharm64', 'webstorm64', 'rider64', 'clion64', 'goland64', 'phpstorm64', 'studio64', 'sublime_text', 'notepad++', 'zed', 'windowsterminal', 'wt', 'powershell', 'pwsh', 'cmd', 'conhost', 'alacritty', 'wezterm-gui', 'nvim-qt', 'gvim', 'atom', 'fleet']);

function isCodeEditor(processName, title = '') {
  const name = String(processName || '').toLocaleLowerCase().replace(/\.exe$/, '');
  if (CODE_PROCESSES.has(name)) return true;
  return /\b(visual studio code|github\.dev|codespaces|replit|codesandbox|stackblitz)\b/i.test(String(title || ''));
}

const CASES = {
  camel: words => words.map((w, i) => (i ? cap(w) : w.toLocaleLowerCase())).join(''),
  pascal: words => words.map(cap).join(''),
  snake: words => words.map(w => w.toLocaleLowerCase()).join('_'),
  kebab: words => words.map(w => w.toLocaleLowerCase()).join('-'),
  constant: words => words.map(w => w.toLocaleUpperCase()).join('_'),
  dot: words => words.map(w => w.toLocaleLowerCase()).join('.'),
  all: words => words.map(w => w.toLocaleLowerCase()).join(''),
};
function cap(word) { const lower = word.toLocaleLowerCase(); return lower.charAt(0).toLocaleUpperCase() + lower.slice(1); }

const SPOKEN = { camel: 'camel', pascal: 'pascal', snake: 'snake', kebab: 'kebab', constant: 'constant', screaming: 'constant', upper: 'constant', dot: 'dot' };
const COMMAND = /\b(camel|pascal|snake|kebab|constant|screaming|upper|dot)[\s-]?case[,:]?\s+/giu;
// Words that end an identifier phrase: "camel case user id equals 5".
const BREAKS = new Set(['to', 'in', 'is', 'equals', 'equal', 'and', 'or', 'with', 'from', 'of', 'for', 'as', 'then', 'into', 'on', 'at', 'the', 'a', 'an', 'plus', 'minus', 'times', 'than']);

// An identifier phrase runs until punctuation, "end case", a connector word, or 5 words.
function applyCaseCommands(text) {
  if (typeof text !== 'string' || !text) return text;
  let result = '';
  let index = 0;
  COMMAND.lastIndex = 0;
  let match;
  while ((match = COMMAND.exec(text))) {
    const kind = SPOKEN[match[1].toLocaleLowerCase()];
    const rest = text.slice(match.index + match[0].length);
    const words = [];
    let consumed = 0;
    const wordPattern = /^([\p{L}\p{N}]+)(\s*)/u;
    let remaining = rest;
    while (words.length < 5) {
      const next = wordPattern.exec(remaining);
      if (!next) break;
      const lower = next[1].toLocaleLowerCase();
      if (lower === 'end' && /^end\s+case\b/i.test(remaining)) { consumed += /^end\s+case\b\s*/i.exec(remaining)[0].length; break; }
      if (words.length && BREAKS.has(lower)) break;
      words.push(next[1]);
      consumed += next[0].length;
      remaining = remaining.slice(next[0].length);
      if (!next[2]) break; // punctuation follows
    }
    if (!words.length) continue;
    const trailing = /\s+$/.exec(rest.slice(0, consumed));
    result += text.slice(index, match.index) + CASES[kind](words) + (trailing && remaining ? ' ' : '');
    index = match.index + match[0].length + consumed;
    COMMAND.lastIndex = index;
  }
  return result + text.slice(index);
}

function splitIdentifier(identifier) {
  return identifier.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLocaleLowerCase().split(/\s+/).filter(Boolean);
}

// Joins spoken words back into identifiers that appear on screen:
// "call the user id field" + screen has userId -> "call the userId field".
function joinKnownIdentifiers(text, identifiers) {
  if (typeof text !== 'string' || !text || !Array.isArray(identifiers) || !identifiers.length) return text;
  let result = text;
  const list = identifiers
    .filter(item => typeof item === 'string' && /[_A-Z-]/.test(item.slice(1)))
    .map(item => ({ item, words: splitIdentifier(item) }))
    .filter(entry => entry.words.length >= 2 && entry.words.length <= 5)
    .sort((a, b) => b.words.length - a.words.length);
  for (const { item, words } of list) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s-]+')}(?![\\p{L}\\p{N}_])`, 'giu');
    result = result.replace(pattern, item);
  }
  return result;
}

// Code editors do not want sentence capitalisation on a lone identifier or a
// trailing full stop after a one-line command.
function tidyForCode(text) {
  if (typeof text !== 'string') return text;
  const single = !/\n/.test(text) && text.split(/\s+/).length <= 8;
  return single ? text.replace(/\.$/, '') : text;
}

module.exports = { isCodeEditor, applyCaseCommands, joinKnownIdentifiers, tidyForCode, splitIdentifier };
