// Syllorbit browser extension: background service worker.
// Adds the right-click menu, sends the selected text to the Syllorbit
// app on this PC (127.0.0.1 only) and shows the result in a small card on
// the page. Nothing is sent anywhere else.

const BRIDGE = 'http://127.0.0.1:47821';

const MENU = [
  { id: 'reply-yes', title: 'Reply: yes, I am interested' },
  { id: 'reply-no', title: 'Reply: decline politely' },
  { id: 'reply-details', title: 'Reply: ask for more details' },
  { id: 'reply-custom', title: 'Reply in my own words…' },
  { id: 'sep', type: 'separator' },
  { id: 'summarise', title: 'Summarise' },
  { id: 'translate', title: 'Translate to English' },
  { id: 'rewrite', title: 'Rewrite clearly' },
  { id: 'sep-voice', type: 'separator' },
  { id: 'read', title: 'Read aloud' },
  { id: 'explain', title: 'Explain aloud with AI' },
  { id: 'podcast-short', title: 'Podcast: quick explanation' },
  { id: 'podcast-full', title: 'Podcast: full explanation' },
];
const SPEAK = new Set(['read', 'explain', 'podcast-short', 'podcast-full']);
const LABELS = Object.fromEntries(MENU.filter(item => item.title).map(item => [item.id, item.title.replace(/…$/, '')]));

// Your own menu items (made in Syllorbit → Settings) are remembered here so the menu is right even when the app is closed.
const isCustom = kind => typeof kind === 'string' && /^custom:[a-z0-9]{6,16}$/.test(kind);
async function customItems() {
  const saved = await chrome.storage.local.get('custom');
  return (Array.isArray(saved.custom) ? saved.custom : []).filter(item => item && isCustom(item.id) && typeof item.title === 'string' && item.title.trim()).slice(0, 12).map(item => ({ id: item.id, title: item.title.slice(0, 40) }));
}
async function labelFor(kind) {
  if (Object.hasOwn(LABELS, kind)) return LABELS[kind];
  if (!isCustom(kind)) return '';
  const found = (await customItems()).find(item => item.id === kind);
  return found ? found.title : '';
}

let building = Promise.resolve();
function buildMenu() {
  building = building.then(async () => {
    const own = await customItems();
    const ignore = () => { void chrome.runtime.lastError; };
    await new Promise(resolve => chrome.contextMenus.removeAll(resolve));
    chrome.contextMenus.create({ id: 'flow', title: 'Syllorbit', contexts: ['selection'] }, ignore);
    const list = own.length ? [...MENU.slice(0, 8), { id: 'sep-own', type: 'separator' }, ...own, ...MENU.slice(8)] : MENU;
    for (const item of list) chrome.contextMenus.create({ id: item.id, parentId: 'flow', title: item.title, type: item.type || 'normal', contexts: ['selection'] }, ignore);
  }).catch(() => {});
  return building;
}

// Asks the app for your own menu items and rebuilds the menu when they changed.
async function refreshMenu() {
  if (!(await pairingCode())) return;
  const answer = await askFlow({}, '/v1/menu', 5000);
  if (!answer.ok || !Array.isArray(answer.items)) return;
  const next = answer.items.filter(item => item && isCustom(item.id) && typeof item.title === 'string').slice(0, 12).map(item => ({ id: item.id, title: item.title.slice(0, 40) }));
  if (JSON.stringify(next) === JSON.stringify(await customItems())) return;
  await chrome.storage.local.set({ custom: next });
  await buildMenu();
}

chrome.runtime.onInstalled.addListener(details => {
  void buildMenu().then(refreshMenu);
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(() => { void buildMenu().then(refreshMenu); });
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.token) void refreshMenu(); });

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

async function pairingCode() {
  const saved = await chrome.storage.local.get('token');
  return typeof saved.token === 'string' ? saved.token : '';
}

// Sends one request to the desktop app. Returns { ok, text } or { ok:false, error }.
async function askFlow(body, path = '/v1/action', timeout = 120000) {
  const token = await pairingCode();
  if (!token) return { ok: false, error: 'Not paired yet. Open the extension’s options and paste the pairing code from Syllorbit → Settings.', setup: true };
  let response;
  // A slow AI answer must not let the browser put this worker to sleep mid-request.
  const awake = setInterval(() => { void chrome.runtime.getPlatformInfo(); }, 20000);
  try {
    response = await fetch(`${BRIDGE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  } catch {
    clearInterval(awake);
    return { ok: false, error: 'Syllorbit is not running on this PC. Open the app and try again.' };
  }
  try { return await readAnswer(response); } finally { clearInterval(awake); }
}

async function readAnswer(response) {
  if (response.status === 401) return { ok: false, error: 'The pairing code is wrong or has changed. Copy the current one from Syllorbit → Settings into the extension’s options.', setup: true };
  try {
    const answer = JSON.parse((await response.text()).trim());
    if (answer && answer.ok && Array.isArray(answer.items)) return { ok: true, items: answer.items };
    if (answer && answer.ok && typeof answer.status === 'string') return { ok: true, status: answer.status, saved: typeof answer.saved === 'string' ? answer.saved : '' };
    if (answer && answer.ok && typeof answer.text === 'string') return { ok: true, text: answer.text, speaking: answer.speaking === true };
    return { ok: false, error: String((answer && answer.error) || 'That did not work.') };
  } catch {
    return { ok: false, error: 'Syllorbit gave no answer. Try again.' };
  }
}

// The menu only gives a flattened copy of the selection; read it from the page to keep line breaks.
async function selectedText(tabId, frameId, fallback) {
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId || 0] }, func: () => String(window.getSelection ? window.getSelection() : '') });
    if (result && typeof result.result === 'string' && result.result.trim()) return result.result.trim();
  } catch { /* page does not allow scripts; use what the menu gave us */ }
  return String(fallback || '').trim();
}

const tell = (tabId, message) => chrome.tabs.sendMessage(tabId, { flow: true, ...message }, { frameId: 0 }).catch(() => {});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || tab.id === undefined) return;
  const kind = String(info.menuItemId);
  const label = await labelFor(kind);
  if (!label) return;
  const text = await selectedText(tab.id, info.frameId, info.selectionText);
  if (!text) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, files: ['panel.js'] });
  } catch {
    return; // Browser pages (settings, web store) do not allow extensions to show anything.
  }
  if(text.length>20000){
    await tell(tab.id,{type:'working',kind,label});
    await tell(tab.id,{type:'result',kind,label,ok:false,error:'Select up to 20,000 characters at a time.'});
    return;
  }
  const reply = kind.startsWith('reply');
  const replace = kind === 'rewrite' || isCustom(kind);
  if (kind === 'reply-custom') { await tell(tab.id, { type: 'ask', kind, text, label }); return; }
  const speak = SPEAK.has(kind);
  await tell(tab.id, { type: 'working', kind, label, reply, speak });
  // The first use downloads the voice, so reading aloud may take a few minutes to start.
  const answer = speak ? await askFlow({ kind, text }, '/v1/speak', 900000) : await askFlow({ kind, text });
  await tell(tab.id, { type: 'result', kind, label, reply, replace, speak, source: text, text, ...(speak && answer.ok ? { script: answer.text } : answer), ok: answer.ok });
  void refreshMenu();
});

// The card asks for a run (own-words reply, or "Try again") and for the options page.
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || sender.id !== chrome.runtime.id) return false;
  if (message.type === 'flow-options') { chrome.runtime.openOptionsPage(); return false; }
  if (message.type === 'flow-speech' && ['stop', 'pause', 'resume', 'status', 'save'].includes(message.action)) { void askFlow({ action: message.action }, '/v1/speech', message.action === 'save' ? 900000 : 10000).then(respond); return true; }
  if (message.type !== 'flow-run' || (!Object.hasOwn(LABELS, message.kind) && !isCustom(message.kind)) || typeof message.text !== 'string') return false;
  if(message.text.length>20000){respond({ok:false,error:"Select up to 20,000 characters at a time."});return false;}
  if (SPEAK.has(message.kind)) { void askFlow({ kind: message.kind, text: message.text }, '/v1/speak', 900000).then(answer => respond(answer.ok ? { ok: true, script: answer.text } : answer)); return true; }
  void askFlow({ kind: message.kind, text: message.text, gist: typeof message.gist === 'string' ? message.gist.slice(0, 2000) : undefined, language: message.language === 'english' ? 'english' : 'same' }).then(respond);
  return true; // answer comes later
});

// Each time the worker wakes, check quietly whether your own menu items changed.
void refreshMenu();
