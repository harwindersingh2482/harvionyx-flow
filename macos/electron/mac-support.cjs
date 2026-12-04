// macOS pieces: app names as the rest of the app knows them, and the spoken
// "open / search / volume" actions done the Mac way.
const { parseAction, siteUrl, ENGINES, FOLDERS, POWER_PROMPTS } = require('./pc-actions.cjs');

// The app in front is reported by its Mac name; dictation styles and meeting
// detection look for the short names below.
const PROCESS_NAMES = Object.freeze({
  'google chrome': 'chrome', 'microsoft edge': 'msedge', 'brave browser': 'brave', firefox: 'firefox', opera: 'opera', vivaldi: 'vivaldi', arc: 'arc',
  'microsoft word': 'winword', 'microsoft excel': 'excel', 'microsoft powerpoint': 'powerpnt', 'microsoft onenote': 'onenote', 'microsoft outlook': 'outlook',
  'microsoft teams': 'ms-teams', 'microsoft teams (work or school)': 'ms-teams', 'zoom.us': 'zoom', zoom: 'zoom', webex: 'webex', 'cisco webex meetings': 'webex',
  'visual studio code': 'code', code: 'code', 'sublime text': 'sublime_text', 'adobe acrobat': 'acrobat', 'adobe acrobat reader': 'acrobat',
  whatsapp: 'whatsapp', telegram: 'telegram', slack: 'slack', discord: 'discord', signal: 'signal', messages: 'messenger', mail: 'outlook',
});

function macProcessName(name) {
  const key = typeof name === 'string' ? name.trim().toLocaleLowerCase() : '';
  return PROCESS_NAMES[key] || (typeof name === 'string' ? name.trim() : '');
}

const BROWSER_APPS = Object.freeze({ brave: 'Brave Browser', chrome: 'Google Chrome', edge: 'Microsoft Edge', firefox: 'Firefox', opera: 'Opera', vivaldi: 'Vivaldi', safari: 'Safari' });
const APP_NAMES = Object.freeze({
  calculator: 'Calculator', notes: 'Notes', notepad: 'TextEdit', 'text edit': 'TextEdit', textedit: 'TextEdit', terminal: 'Terminal', 'command prompt': 'Terminal',
  finder: 'Finder', 'file explorer': 'Finder', explorer: 'Finder', files: 'Finder', safari: 'Safari', mail: 'Mail', calendar: 'Calendar', photos: 'Photos',
  music: 'Music', maps: 'Maps', messages: 'Messages', facetime: 'FaceTime', 'app store': 'App Store', preview: 'Preview', reminders: 'Reminders',
  word: 'Microsoft Word', excel: 'Microsoft Excel', powerpoint: 'Microsoft PowerPoint', outlook: 'Microsoft Outlook', teams: 'Microsoft Teams',
  chrome: 'Google Chrome', 'google chrome': 'Google Chrome', brave: 'Brave Browser', edge: 'Microsoft Edge', vscode: 'Visual Studio Code', 'vs code': 'Visual Studio Code',
  zoom: 'zoom.us', whatsapp: 'WhatsApp', spotify: 'Spotify', slack: 'Slack', discord: 'Discord', telegram: 'Telegram',
});
const SYSTEM_SCRIPTS = Object.freeze({
  'volume-up': 'set volume output volume (((output volume of (get volume settings)) + 12) as integer)',
  'volume-down': 'set volume output volume (((output volume of (get volume settings)) - 12) as integer)',
  mute: 'set volume output muted (not (output muted of (get volume settings)))',
});
const SYSTEM_MESSAGES = Object.freeze({ lock: 'Turned the screen off', screenshot: 'Opened the screenshot tool', 'volume-up': 'Turned the volume up', 'volume-down': 'Turned the volume down', mute: 'Toggled mute' });
const POWER_SCRIPTS = Object.freeze({ shutdown: 'tell application "System Events" to shut down', restart: 'tell application "System Events" to restart', sleep: 'tell application "System Events" to sleep' });
const MAC_PROMPTS = Object.freeze(Object.fromEntries(Object.entries(POWER_PROMPTS).map(([key, value]) => [key, { ...value, title: value.title.replace('this PC', 'this Mac') }])));

// `run(file, args)` resolves when the command exits with 0 and rejects otherwise.
function createMacActions({ openExternal, openPath, getPath, run, fetchText = null }) {
  const script = text => run('/usr/bin/osascript', ['-e', text]);
  const openApp = name => run('/usr/bin/open', ['-a', name]);
  const siteName = address => new URL(address).hostname.replace(/^www\./, '');

  async function openUrl(address, browser) {
    const url = new URL(address);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web addresses can be opened');
    if (!browser || browser === 'default' || !BROWSER_APPS[browser]) { await openExternal(url.href); return ''; }
    try { await run('/usr/bin/open', ['-a', BROWSER_APPS[browser], url.href]); }
    catch { throw new Error(`${BROWSER_APPS[browser]} is not installed on this Mac`); }
    return ` in ${BROWSER_APPS[browser]}`;
  }

  async function firstVideo(query) {
    if (typeof fetchText !== 'function') return '';
    try {
      const page = await fetchText(ENGINES.youtube.url + encodeURIComponent(query));
      const found = /"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/.exec(String(page || ''));
      return found ? found[1] : '';
    } catch { return ''; }
  }

  async function startApp(spoken) {
    const cleaned = String(spoken || '').replace(/[^\p{L}\p{N} .+&'-]/gu, '').trim().slice(0, 60);
    if (!cleaned) return null;
    const name = APP_NAMES[cleaned.toLocaleLowerCase()] || cleaned;
    try { await openApp(name); return `Opened ${name}`; } catch { return null; }
  }

  async function perform(intent) {
    if (intent.type === 'system') {
      if (intent.action === 'lock') await run('/usr/bin/pmset', ['displaysleepnow']);
      else if (intent.action === 'screenshot') await openApp('Screenshot');
      else if (SYSTEM_SCRIPTS[intent.action]) await script(SYSTEM_SCRIPTS[intent.action]);
      else throw new Error('That action is not available on the Mac yet');
      return SYSTEM_MESSAGES[intent.action];
    }
    if (intent.type === 'settings') { await openApp('System Settings').catch(() => openApp('System Preferences')); return 'Opened System Settings'; }
    if (intent.type === 'browser') {
      if (intent.browser === 'default' || !BROWSER_APPS[intent.browser]) { await openExternal('https://www.google.com/'); return 'Opened your browser'; }
      try { await openApp(BROWSER_APPS[intent.browser]); } catch { throw new Error(`${BROWSER_APPS[intent.browser]} is not installed on this Mac`); }
      return `Opened ${BROWSER_APPS[intent.browser]}`;
    }
    if (intent.type === 'play') {
      const engine = ENGINES[intent.engine] || ENGINES.youtube;
      if (intent.engine === 'youtube' || intent.engine === 'youtubemusic') {
        const id = await firstVideo(intent.query);
        if (id) {
          const where = await openUrl((intent.engine === 'youtube' ? 'https://www.youtube.com/watch?v=' : 'https://music.youtube.com/watch?v=') + id, intent.browser);
          return `Playing “${intent.query}” on ${engine.name}${where}`;
        }
      }
      const where = await openUrl(engine.url + encodeURIComponent(intent.query), intent.browser);
      return `Opened ${engine.name} results for “${intent.query}”${where}`;
    }
    if (intent.type === 'search') {
      const engine = ENGINES[intent.engine] || ENGINES.google;
      const where = await openUrl(engine.url + encodeURIComponent(intent.query), intent.browser);
      return `Searched ${engine.name} for “${intent.query}”${where}`;
    }
    const { target, browser, hint } = intent;
    if (hint === 'folder' || (!hint && Object.hasOwn(FOLDERS, target))) {
      if (!Object.hasOwn(FOLDERS, target)) return null;
      const failure = await openPath(getPath(FOLDERS[target]));
      if (failure) throw new Error(`Could not open the ${target} folder`);
      return `Opened the ${target} folder`;
    }
    const address = siteUrl(target);
    if (hint === 'site') {
      if (address) return `Opened ${siteName(address)}${await openUrl(address, browser)}`;
      if (target.split(' ').length > 4) return null;
      return `Searched the web for “${target}”${await openUrl(ENGINES.google.url + encodeURIComponent(target), browser)}`;
    }
    if (hint === 'app') {
      const opened = await startApp(target);
      if (!opened) throw new Error(`Could not find an app called “${target}” on this Mac`);
      return opened;
    }
    if (Object.hasOwn(APP_NAMES, String(target).toLocaleLowerCase())) { const opened = await startApp(target); if (opened) return opened; }
    if (address) return `Opened ${siteName(address)}${await openUrl(address, null)}`;
    return startApp(target);
  }

  return Object.freeze({
    async run(text) {
      if (typeof text !== 'string' || text.length > 2000) return { handled: false };
      const intent = parseAction(text);
      if (!intent) return { handled: false };
      if (intent.type === 'power') return { handled: true, ok: true, type: 'power', confirm: { action: intent.action, ...MAC_PROMPTS[intent.action] }, message: `${MAC_PROMPTS[intent.action].title} Confirm on the floating bar.` };
      try {
        const message = await perform(intent);
        return message ? { handled: true, ok: true, type: intent.type, message } : { handled: false };
      } catch (error) {
        return { handled: true, ok: false, type: intent.type, message: String(error && error.message || 'That action failed').slice(0, 200) };
      }
    },
    async power(action) {
      if (!POWER_SCRIPTS[action]) throw new Error('Unknown power action');
      await script(POWER_SCRIPTS[action]);
    },
    warm() {},
  });
}

module.exports = { createMacActions, macProcessName };
