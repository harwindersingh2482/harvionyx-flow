// Spoken PC actions for AI command mode: "open YouTube in Brave", "open
// Notepad", "search for lo-fi music on YouTube", "volume up", "lock the PC".
//
// The spoken words are never run as a command line. They are matched against
// a fixed set of actions, and the only things taken from speech are a web
// address (http/https only), a search query (URL-encoded) or the name of an
// app that Windows itself lists in the Start menu. Anything that does not
// clearly match is left to the AI writer, exactly as before.

const path = require('node:path');

const BROWSERS = Object.freeze({
  brave: { name: 'Brave', exe: [['ProgramFiles', 'BraveSoftware/Brave-Browser/Application/brave.exe'], ['ProgramFiles(x86)', 'BraveSoftware/Brave-Browser/Application/brave.exe'], ['LOCALAPPDATA', 'BraveSoftware/Brave-Browser/Application/brave.exe']] },
  chrome: { name: 'Chrome', exe: [['ProgramFiles', 'Google/Chrome/Application/chrome.exe'], ['ProgramFiles(x86)', 'Google/Chrome/Application/chrome.exe'], ['LOCALAPPDATA', 'Google/Chrome/Application/chrome.exe']] },
  edge: { name: 'Edge', exe: [['ProgramFiles(x86)', 'Microsoft/Edge/Application/msedge.exe'], ['ProgramFiles', 'Microsoft/Edge/Application/msedge.exe']] },
  firefox: { name: 'Firefox', exe: [['ProgramFiles', 'Mozilla Firefox/firefox.exe'], ['ProgramFiles(x86)', 'Mozilla Firefox/firefox.exe']] },
  opera: { name: 'Opera', exe: [['LOCALAPPDATA', 'Programs/Opera/opera.exe'], ['ProgramFiles', 'Opera/opera.exe']] },
  vivaldi: { name: 'Vivaldi', exe: [['LOCALAPPDATA', 'Vivaldi/Application/vivaldi.exe'], ['ProgramFiles', 'Vivaldi/Application/vivaldi.exe']] },
});

// Spoken form -> browser id. Longer forms first so "google chrome" wins.
const BROWSER_WORDS = [['google chrome', 'chrome'], ['chrome', 'chrome'], ['brave', 'brave'], ['microsoft edge', 'edge'], ['ms edge', 'edge'], ['edge', 'edge'], ['mozilla firefox', 'firefox'], ['fire fox', 'firefox'], ['firefox', 'firefox'], ['opera', 'opera'], ['vivaldi', 'vivaldi']];
const NAMED_BROWSER = BROWSER_WORDS.map(([spoken]) => spoken.replace(/ /g, '\\s*')).join('|');
// "brave", "the Brave browser", "bravebrowser", "my default browser", "the browser".
const BROWSER = `(?:the |my |a )?(?:(?:${NAMED_BROWSER})(?:\\s*(?:web )?browser)?|(?:(?:default|system|main|normal|usual) )?(?:web )?browser)`;

function browserFrom(phrase) {
  const compact = phrase.replace(/\s+/g, '');
  for (const [spoken, id] of BROWSER_WORDS) if (compact.includes(spoken.replace(/ /g, ''))) return id;
  return 'default';
}

// Keys are compared without spaces, so "you tube" and "youtube" both match.
const SITES = Object.freeze({
  youtube: 'https://www.youtube.com/', youtubemusic: 'https://music.youtube.com/', google: 'https://www.google.com/', gmail: 'https://mail.google.com/',
  googlemaps: 'https://www.google.com/maps', maps: 'https://www.google.com/maps', googledrive: 'https://drive.google.com/', drive: 'https://drive.google.com/',
  googledocs: 'https://docs.google.com/document/', googlesheets: 'https://docs.google.com/spreadsheets/', googleslides: 'https://docs.google.com/presentation/',
  googlecalendar: 'https://calendar.google.com/', googlephotos: 'https://photos.google.com/', googlemeet: 'https://meet.google.com/', googletranslate: 'https://translate.google.com/',
  facebook: 'https://www.facebook.com/', instagram: 'https://www.instagram.com/', insta: 'https://www.instagram.com/', twitter: 'https://x.com/', x: 'https://x.com/',
  whatsapp: 'https://web.whatsapp.com/', whatsappweb: 'https://web.whatsapp.com/', telegram: 'https://web.telegram.org/', linkedin: 'https://www.linkedin.com/',
  github: 'https://github.com/', gitlab: 'https://gitlab.com/', stackoverflow: 'https://stackoverflow.com/', reddit: 'https://www.reddit.com/',
  amazon: 'https://www.amazon.com/', flipkart: 'https://www.flipkart.com/', netflix: 'https://www.netflix.com/', primevideo: 'https://www.primevideo.com/', hotstar: 'https://www.hotstar.com/',
  spotify: 'https://open.spotify.com/', twitch: 'https://www.twitch.tv/', pinterest: 'https://www.pinterest.com/', discord: 'https://discord.com/app',
  chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/', gemini: 'https://gemini.google.com/', perplexity: 'https://www.perplexity.ai/',
  wikipedia: 'https://www.wikipedia.org/', canva: 'https://www.canva.com/', notion: 'https://www.notion.so/', figma: 'https://www.figma.com/',
  outlook: 'https://outlook.live.com/', bing: 'https://www.bing.com/', duckduckgo: 'https://duckduckgo.com/', yahoo: 'https://www.yahoo.com/',
});

const ENGINES = Object.freeze({
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  youtube: { name: 'YouTube', url: 'https://www.youtube.com/results?search_query=' },
  youtubemusic: { name: 'YouTube Music', url: 'https://music.youtube.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  wikipedia: { name: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Special:Search?search=' },
  amazon: { name: 'Amazon', url: 'https://www.amazon.com/s?k=' },
  flipkart: { name: 'Flipkart', url: 'https://www.flipkart.com/search?q=' },
  github: { name: 'GitHub', url: 'https://github.com/search?q=' },
  reddit: { name: 'Reddit', url: 'https://www.reddit.com/search/?q=' },
  spotify: { name: 'Spotify', url: 'https://open.spotify.com/search/' },
  maps: { name: 'Google Maps', url: 'https://www.google.com/maps/search/' },
  googlemaps: { name: 'Google Maps', url: 'https://www.google.com/maps/search/' },
});
const ENGINE = 'you ?tube music|you ?tube|google maps|google|bing|duck ?duck ?go|wikipedia|amazon|flipkart|git ?hub|reddit|spotify|maps';

const FOLDERS = Object.freeze({ downloads: 'downloads', download: 'downloads', documents: 'documents', document: 'documents', desktop: 'desktop', pictures: 'pictures', photos: 'pictures', music: 'music', videos: 'videos', home: 'home', user: 'home' });

const SETTINGS_PAGES = Object.freeze({
  '': 'ms-settings:', bluetooth: 'ms-settings:bluetooth', wifi: 'ms-settings:network-wifi', 'wi-fi': 'ms-settings:network-wifi', network: 'ms-settings:network', internet: 'ms-settings:network',
  display: 'ms-settings:display', sound: 'ms-settings:sound', audio: 'ms-settings:sound', notification: 'ms-settings:notifications', notifications: 'ms-settings:notifications',
  battery: 'ms-settings:batterysaver', power: 'ms-settings:powersleep', storage: 'ms-settings:storagesense', update: 'ms-settings:windowsupdate', 'windows update': 'ms-settings:windowsupdate',
  privacy: 'ms-settings:privacy', apps: 'ms-settings:appsfeatures', personalization: 'ms-settings:personalization', keyboard: 'ms-settings:keyboard', mouse: 'ms-settings:mousetouchpad',
  language: 'ms-settings:regionlanguage', 'date and time': 'ms-settings:dateandtime', time: 'ms-settings:dateandtime', microphone: 'ms-settings:privacy-microphone', camera: 'ms-settings:privacy-webcam',
});

// Whole-utterance system actions. Each maps to one fixed operation.
const SYSTEM = [
  [/^lock (?:the |my |this )?(?:pc|computer|screen|laptop|system|windows|device)$/, 'lock'],
  [/^(?:take|capture|grab) (?:a |the )?(?:screenshot|screen shot|snip|screen capture)$/, 'screenshot'],
  [/^(?:(?:turn|make|put) )?(?:the )?(?:volume|sound) up$|^(?:turn up|increase|raise) (?:the )?(?:volume|sound)$|^turn (?:the )?(?:volume|sound) up$|^louder$/, 'volume-up'],
  [/^(?:(?:turn|make|put) )?(?:the )?(?:volume|sound) down$|^(?:turn down|decrease|lower|reduce) (?:the )?(?:volume|sound)$|^turn (?:the )?(?:volume|sound) down$|^quieter$/, 'volume-down'],
  [/^(?:mute|unmute)(?: (?:the |my )?(?:volume|sound|audio|pc|computer|speakers?|laptop))?$/, 'mute'],
  [/^(?:play|pause|resume|stop)(?: (?:the |my |this |that )?(?:music|song|video|media|playback|track))?$/, 'play-pause'],
  [/^(?:next|skip)(?: (?:the |this )?(?:song|track|video))?$|^(?:play )?(?:the )?next (?:song|track|video)$/, 'next'],
  [/^(?:previous|last|go back to the (?:previous|last))(?: (?:song|track|video))$|^(?:play )?(?:the )?previous (?:song|track|video)$/, 'previous'],
];
const SYSTEM_MESSAGES = Object.freeze({ lock: 'Locked this PC', screenshot: 'Opened the screenshot tool', 'volume-up': 'Turned the volume up', 'volume-down': 'Turned the volume down', mute: 'Toggled mute', 'play-pause': 'Sent play/pause', next: 'Skipped to the next track', previous: 'Went back to the previous track' });
// Virtual media keys: [key code, how many presses].
const MEDIA_KEYS = Object.freeze({ 'volume-up': [175, 5], 'volume-down': [174, 5], mute: [173, 1], 'play-pause': [179, 1], next: [176, 1], previous: [177, 1] });

// Power actions end the session, so they never run straight from speech: the
// caller must ask the user to confirm first, then call power().
const POWER = [
  [/^(?:shut ?down|power off|power down)(?: (?:the |my |this )?(?:pc|computer|laptop|system|windows|device))?$|^(?:turn off|switch off) (?:the |my |this )?(?:pc|computer|laptop|system|device)$/, 'shutdown'],
  [/^(?:restart|reboot)(?: (?:the |my |this )?(?:pc|computer|laptop|system|windows|device))?$/, 'restart'],
  [/^(?:sleep|go to sleep)$|^sleep (?:the |my |this )?(?:pc|computer|laptop|system|device)$|^put (?:the |my |this )?(?:pc|computer|laptop|system|device) to sleep$/, 'sleep'],
];
const POWER_PROMPTS = Object.freeze({
  shutdown: { title: 'Shut down this PC?', body: 'Save your work first. Nothing happens unless you confirm.', accept: 'Shut down' },
  restart: { title: 'Restart this PC?', body: 'Save your work first. Nothing happens unless you confirm.', accept: 'Restart' },
  sleep: { title: 'Put this PC to sleep?', body: 'Nothing happens unless you confirm.', accept: 'Sleep' },
});

// What people say -> the name Windows uses in the Start menu.
const APP_ALIASES = Object.freeze({
  'vs code': 'visual studio code', vscode: 'visual studio code', code: 'visual studio code', calc: 'calculator', explorer: 'file explorer', files: 'file explorer', 'file manager': 'file explorer',
  'windows explorer': 'file explorer', cmd: 'command prompt', 'windows terminal': 'terminal', 'ms word': 'word', 'microsoft word': 'word', 'ms excel': 'excel', 'microsoft excel': 'excel',
  powerpoint: 'powerpoint', 'power point': 'powerpoint', 'microsoft powerpoint': 'powerpoint', 'snip tool': 'snipping tool', 'control panel': 'control panel', 'microsoft store': 'microsoft store', store: 'microsoft store',
  'task manager': 'task manager', photos: 'photos', 'google chrome': 'google chrome', chrome: 'google chrome', edge: 'microsoft edge',
});

const OPEN_VERB = '(?:open up|open|launch|start up|start|run|go to|goto|visit|navigate to|browse to|show me|show|take me to|bring up|pull up|load)';
const POLITE_START = /^(?:hey|hi|ok|okay|please|kindly|flow|harvionyx|can you|could you|would you|will you|i want you to|i need you to|i want to|i would like to|just|now|then|and|also)\s+/;
const POLITE_END = /\s+(?:please|for me|now|right now|thanks|thank you|quickly)$/;

function normalise(text) {
  let value = String(text || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+dot\s+/g, '.');
  value = value.replace(/[,;!?"\u201c\u201d()]/g, ' ').replace(/\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  for (let again = true; again;) {
    again = false;
    if (POLITE_START.test(value)) { value = value.replace(POLITE_START, ''); again = true; }
    if (POLITE_END.test(value)) { value = value.replace(POLITE_END, ''); again = true; }
  }
  return value;
}

const squash = value => value.replace(/[^a-z0-9]/g, '');

function siteUrl(target) {
  const known = SITES[squash(target)];
  if (known) return known;
  // "github.com", "www.example.org/docs", or "git hub.com" as speech heard it.
  let address = target.replace(/^https?:\/\//, '');
  if (/\.[a-z]{2,}(?:\/\S*)?$/.test(address) && address.split(' ').length <= 3) address = address.replace(/ /g, '');
  if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[\w\-./%]*)?$/.test(address)) return null;
  try { const url = new URL('https://' + address); return url.protocol === 'https:' ? url.href : null; } catch { return null; }
}

function parseOpen(target, browser) {
  let hint = null;
  target = target.replace(/^(?:(?:the|my|a|an|this|that|up) )+/, '');
  if (browser) hint = 'site';
  if (/(?:^| )(?:web ?site|site|web ?page|home ?page|page|url|link)(?= |$)/.test(target)) { hint = 'site'; target = target.replace(/(?:^| )(?:web ?site|site|web ?page|home ?page|page|url|link)(?= |$)/g, ' '); }
  else if (/ (?:desktop app|app|application|program|software)$/.test(target)) { if (!browser) hint = 'app'; target = target.replace(/ (?:desktop app|app|application|program|software)$/, ''); }
  else if (/ (?:folder|directory)$/.test(target)) { if (!browser) hint = 'folder'; target = target.replace(/ (?:folder|directory)$/, ''); }
  target = target.replace(/\s+/g, ' ').trim().replace(/^(?:(?:the|my|a|an|called|named|of) )+/, '');
  if (!target || target.split(' ').length > 6) return null;
  if (!browser) {
    if (new RegExp(`^${BROWSER}$`).test(target)) return { type: 'browser', browser: browserFrom(target) };
    const settings = target.match(/^(?:windows |pc |system )?settings$/) ? '' : (target.match(/^(?:the )?(.+?) settings$/) || target.match(/^settings for (.+)$/) || [])[1];
    if (settings !== undefined && Object.hasOwn(SETTINGS_PAGES, settings)) return { type: 'settings', page: settings };
  }
  return { type: 'open', target, browser: browser || null, hint };
}

function parseClause(clause, browser) {
  let match;
  if ((match = clause.match(new RegExp(`^(?:search up|search for|search|look up|look for|find|google)(?: for)? (.+?) (?:on|in|at|from|using) (?:the )?(${ENGINE})$`)))) return { type: 'search', engine: squash(match[2]), query: match[1], browser: browser || null };
  if ((match = clause.match(new RegExp(`^search (?:on |in )?(${ENGINE}) for (.+)$`)))) return { type: 'search', engine: squash(match[1]), query: match[2], browser: browser || null };
  // "play Despacito", "play Shape of You on YouTube Music". Phrases such as
  // "play with the wording" are writing requests and are left alone.
  if ((match = clause.match(new RegExp(`^(?:play|put on|watch|listen to) (?:(?:the|a|some) )?(?:(?:song|video|track|music)(?: called| named)? )?(.+?)(?: (?:on|in|from) (${ENGINE}))?$`))) && match[1].split(' ').length <= 12 && !/^(?:with|around|along|down|up|it|this|that|a role|the role|a part|the part|out|nice|safe|fair)(?: |$)/.test(match[1])) return { type: 'play', engine: match[2] ? squash(match[2]) : 'youtube', query: match[1], browser: browser || null };
  // A plain "search for ..." keeps its existing meaning (the AI answers in
  // text) unless a browser was named.
  if (browser && (match = clause.match(/^(?:search up|search the web for|search for|search|look up|google|find)(?: for)? (.+)$/))) return { type: 'search', engine: 'google', query: match[1], browser };
  if ((match = clause.match(new RegExp(`^${OPEN_VERB} (.+)$`)))) return parseOpen(match[1], browser);
  return null;
}

// Turns the spoken request into one allowed action, or null when it is not
// clearly a PC action (the AI writer then handles it).
function parseAction(text) {
  const spoken = normalise(text);
  if (!spoken || spoken.length > 300 || spoken.split(' ').length > 24) return null;
  for (const [pattern, action] of SYSTEM) if (pattern.test(spoken)) return { type: 'system', action };
  for (const [pattern, action] of POWER) if (pattern.test(spoken)) return { type: 'power', action };
  let match;
  // "open Brave browser and open YouTube in that"
  if ((match = spoken.match(new RegExp(`^(?:open up|open|launch|start|run|use) (${BROWSER})(?: (and then|and|then))? (.+)$`)))) {
    const rest = match[3].replace(/ (?:in|into|in to|on|inside|within) (?:that one|that|it|there|this|the same|(?:that|this|the same|the) (?:browser|window|tab|one))$/, '');
    const hasVerb = new RegExp(`^(?:${OPEN_VERB}|search|look up|google|find|play|put on|watch|listen to) `).test(rest);
    // A browser was named, so a clause that names no site or search is not
    // re-read as something else.
    if (hasVerb || match[2]) return parseClause(hasVerb ? rest : 'open ' + rest, browserFrom(match[1]));
  }
  // "in Chrome, open YouTube"
  if ((match = spoken.match(new RegExp(`^(?:in|on|using|with) (${BROWSER}) (.+)$`)))) {
    return parseClause(match[2], browserFrom(match[1]));
  }
  // "open YouTube in the Chrome browser"
  if ((match = spoken.match(new RegExp(`^(.+?) (?:in|into|in to|on|using|with|via|inside|through) (${BROWSER})$`)))) {
    return parseClause(match[1], browserFrom(match[2]));
  }
  return parseClause(spoken, null);
}

function createPcActions({ openExternal, openPath, getPath, exists, launch, powershell, fetchText = null, env = process.env, now = () => Date.now() }) {
  const systemRoot = env.SystemRoot || env.windir || 'C:\\Windows';
  let apps = null, appsAt = 0, loading = null;

  // Everything in the Start menu, including Store apps, as Windows lists it.
  async function listApps() {
    if (apps && now() - appsAt < 5 * 60 * 1000) return apps;
    if (!loading) {
      loading = Promise.resolve()
        .then(() => powershell('[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress'))
        .then(out => {
          const parsed = JSON.parse(String(out || '').trim() || '[]');
          apps = (Array.isArray(parsed) ? parsed : [parsed])
            .filter(item => item && typeof item.Name === 'string' && typeof item.AppID === 'string' && item.AppID.length < 400 && !/[\r\n"]/.test(item.AppID) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(item.AppID))
            .map(item => ({ name: item.Name, key: item.Name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), id: item.AppID }));
          appsAt = now();
          return apps;
        })
        .finally(() => { loading = null; });
    }
    return loading;
  }

  async function findApp(target, { loose }) {
    const wanted = (APP_ALIASES[target] || target).replace(/[^a-z0-9]+/g, ' ').trim();
    if (!wanted) return null;
    const list = (await listApps()).filter(app => !/^uninstall\b/.test(app.key));
    const exact = list.find(app => app.key === wanted) || list.find(app => app.key.replace(/ /g, '') === wanted.replace(/ /g, ''));
    if (exact || !loose || wanted.length < 3) return exact || null;
    const words = ` ${wanted} `;
    return list.filter(app => ` ${app.key} `.includes(words)).sort((a, b) => a.key.length - b.key.length)[0] || null;
  }

  function browserExe(id) {
    for (const [root, relative] of BROWSERS[id].exe) {
      if (!env[root]) continue;
      const file = path.win32.join(env[root], ...relative.split('/'));
      if (exists(file)) return file;
    }
    return null;
  }

  async function openUrl(address, browser) {
    const url = new URL(address);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only web addresses can be opened');
    if (!browser || browser === 'default') { await openExternal(url.href); return ''; }
    const exe = browserExe(browser);
    if (!exe) throw new Error(`${BROWSERS[browser].name} is not installed on this PC`);
    launch(exe, [url.href]);
    return ` in ${BROWSERS[browser].name}`;
  }

  // The id of the first video YouTube lists for a query, or '' when unknown.
  async function firstVideo(query) {
    if (typeof fetchText !== 'function') return '';
    try {
      const page = await fetchText(ENGINES.youtube.url + encodeURIComponent(query));
      const found = /"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/.exec(String(page || ''));
      return found ? found[1] : '';
    } catch { return ''; }
  }

  function startApp(app) { launch(path.win32.join(systemRoot, 'explorer.exe'), [`shell:AppsFolder\\${app.id}`]); return `Opened ${app.name}`; }
  const siteName = address => new URL(address).hostname.replace(/^www\./, '');

  async function perform(intent) {
    if (intent.type === 'system') {
      if (intent.action === 'lock') launch(path.win32.join(systemRoot, 'System32', 'rundll32.exe'), ['user32.dll,LockWorkStation']);
      else if (intent.action === 'screenshot') await openExternal('ms-screenclip:');
      else { const [code, times] = MEDIA_KEYS[intent.action]; await powershell(`$keys = New-Object -ComObject WScript.Shell; 1..${times} | ForEach-Object { $keys.SendKeys([char]${code}) }`); }
      return SYSTEM_MESSAGES[intent.action];
    }
    if (intent.type === 'settings') { await openExternal(SETTINGS_PAGES[intent.page]); return intent.page ? `Opened ${intent.page} settings` : 'Opened Settings'; }
    if (intent.type === 'browser') {
      if (intent.browser === 'default') { await openExternal('https://www.google.com/'); return 'Opened your browser'; }
      const exe = browserExe(intent.browser);
      if (exe) { launch(exe, []); return `Opened ${BROWSERS[intent.browser].name}`; }
      const app = await findApp(BROWSERS[intent.browser].name.toLowerCase(), { loose: true });
      if (!app) throw new Error(`${BROWSERS[intent.browser].name} is not installed on this PC`);
      return startApp(app);
    }
    if (intent.type === 'play') {
      const engine = ENGINES[intent.engine] || ENGINES.youtube;
      // On YouTube the first result is opened so the song starts by itself;
      // if it cannot be found, the results page is shown instead.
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
      return `Searched ${engine.name} for \u201c${intent.query}\u201d${where}`;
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
      // An unknown site name is looked up rather than guessed at.
      if (target.split(' ').length > 4) return null;
      return `Searched the web for \u201c${target}\u201d${await openUrl(ENGINES.google.url + encodeURIComponent(target), browser)}`;
    }
    if (hint === 'app') {
      const app = await findApp(target, { loose: true });
      if (!app) throw new Error(`Could not find an app called \u201c${target}\u201d on this PC`);
      return startApp(app);
    }
    const exact = await findApp(target, { loose: false }).catch(() => null);
    if (exact) return startApp(exact);
    if (address) return `Opened ${siteName(address)}${await openUrl(address, null)}`;
    const close = await findApp(target, { loose: true }).catch(() => null);
    return close ? startApp(close) : null;
  }

  return Object.freeze({
    // { handled: false } means "not a PC action": the request goes to the AI.
    async run(text) {
      if (typeof text !== 'string' || text.length > 2000) return { handled: false };
      const intent = parseAction(text);
      if (!intent) return { handled: false };
      if (intent.type === 'power') return { handled: true, ok: true, type: 'power', confirm: { action: intent.action, ...POWER_PROMPTS[intent.action] }, message: `${POWER_PROMPTS[intent.action].title} Confirm on the floating bar.` };
      try {
        const message = await perform(intent);
        return message ? { handled: true, ok: true, type: intent.type, message } : { handled: false };
      } catch (error) {
        return { handled: true, ok: false, type: intent.type, message: String(error && error.message || 'That action failed').slice(0, 200) };
      }
    },
    // Runs a power action. Call only after the user confirmed it.
    async power(action) {
      const shutdown = path.win32.join(systemRoot, 'System32', 'shutdown.exe');
      if (action === 'shutdown') launch(shutdown, ['/s', '/t', '0']);
      else if (action === 'restart') launch(shutdown, ['/r', '/t', '0']);
      else if (action === 'sleep') await powershell("Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)");
      else throw new Error('Unknown power action');
    },
    warm() { void listApps().catch(() => undefined); },
  });
}

module.exports = { createPcActions, parseAction, siteUrl, ENGINES, FOLDERS, POWER_PROMPTS };
