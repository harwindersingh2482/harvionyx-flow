// Quick menu: press a shortcut with text selected in any app and a small menu
// opens at the pointer with the same actions as the browser right-click menu
// (replies, summarise, translate, rewrite, your own items, read aloud, podcast).
const path = require('node:path');

const SHORTCUTS = Object.freeze(['Ctrl+Alt+Space', 'Ctrl+Shift+Space', 'Alt+Q', 'Ctrl+Alt+M', 'Ctrl+Shift+Y']);
// `direct`: the direct shortcuts (modifier keys + 1 to 9) that run an action on the selection without opening the menu.
const DEFAULTS = Object.freeze({ enabled: true, shortcut: SHORTCUTS[0], direct: true });
const WIDTH = 348;
const SPEAK_ITEMS = Object.freeze([
  { id: 'read', title: 'Read aloud', speak: true },
  { id: 'explain', title: 'Explain aloud with AI', speak: true },
  { id: 'podcast-short', title: 'Podcast: quick explanation', speak: true },
  { id: 'podcast-full', title: 'Podcast: full explanation', speak: true },
]);

function normalisePreferences(input) {
  const source = input && typeof input === 'object' ? input : {};
  return { enabled: source.enabled !== false, shortcut: SHORTCUTS.includes(source.shortcut) ? source.shortcut : DEFAULTS.shortcut, direct: source.direct !== false };
}

function createQuickMenuPreferences({ file, io }) {
  let cached = null;
  async function get() {
    if (cached) return cached;
    try { cached = normalisePreferences(JSON.parse(await io.readFile(file, 'utf8'))); } catch { cached = normalisePreferences(null); }
    return cached;
  }
  async function update(patch) {
    cached = normalisePreferences({ ...(await get()), ...(patch && typeof patch === 'object' ? patch : {}) });
    await io.writeFile(file, JSON.stringify(cached), 'utf8');
    return cached;
  }
  return Object.freeze({ get, update });
}

function createQuickMenu({ BrowserWindow, screen, ipcMain, dir = __dirname, actions, capture, destination = async () => undefined, insert, copy, speak = null, notify = () => {}, log = () => {}, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), settleMs = 300 }) {
  let win = null;
  let ready = null;
  let text = '';
  let state = 'closed';
  let opening = false;

  const mine = event => Boolean(win && !win.isDestroyed() && event.sender === win.webContents);
  const hide = () => { state = 'closed'; if (win && !win.isDestroyed() && win.isVisible()) win.hide(); };

  function ensure() {
    if (win && !win.isDestroyed()) return ready;
    win = new BrowserWindow({ ...(process.platform === 'darwin' ? { type: 'panel' } : {}), show: false, width: WIDTH, height: 420, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, backgroundColor: '#1f1f27', title: 'Syllorbit', webPreferences: { preload: path.join(dir, 'quick-menu-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
    const created = win;
    created.setAlwaysOnTop(true, 'pop-up-menu');
    // On the Mac the menu must also open over full-screen apps and on any desktop.
    if (process.platform === 'darwin') {
      try { created.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }); created.setAlwaysOnTop(true, 'screen-saver', 2); } catch { /* older macOS */ }
    }
    created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    created.webContents.on('will-navigate', event => event.preventDefault());
    // Clicking elsewhere closes the menu, but not a draft you may still want to insert.
    created.on('blur', () => { if (state === 'menu') hide(); });
    created.on('closed', () => { if (win === created) { win = null; ready = null; state = 'closed'; } });
    ready = created.loadFile(path.join(dir, 'quick-menu.html'));
    return ready;
  }

  function place(height, above = false) {
    const point = screen.getCursorScreenPoint();
    const area = screen.getDisplayNearestPoint(point).workArea;
    const tall = Math.max(120, Math.min(Math.round(height), area.height - 16));
    const x = Math.max(area.x + 8, Math.min(point.x + 8, area.x + area.width - WIDTH - 8));
    // From the floating bar the menu opens above the pointer so it does not cover the bar.
    const y = Math.max(area.y + 8, Math.min(above ? point.y - tall - 26 : point.y + 12, area.y + area.height - tall - 8));
    win.setBounds({ x: Math.round(x), y: Math.round(y), width: WIDTH, height: tall });
  }

  let target,replaceSelection=false;
  async function open({ from = 'shortcut' } = {}) {
    if (opening) return false;
    opening = true;
    try {
      if (state !== 'closed') hide();
      await wait(settleMs); // let the shortcut's own keys come up before copying the selection
      replaceSelection=false;
      target=await destination();
      let selected = '';
      try { selected = String(await capture() || '').trim(); } catch { selected = ''; }
      if (!selected) { notify({ title: 'Select some text first', body: from === 'bar' ? 'Select text in any app, then click the text button on the floating bar.' : 'Select text in any app, then press the quick menu shortcut.' }); log('quickmenu.open', 'info', { hasSelection: false }); return false; }
      if(selected.length>20000){notify({title:'Selection too long',body:'Select up to 20,000 characters at a time.'});return false;}
      text = selected;
      const items = [...(await actions.menu()), ...(speak ? SPEAK_ITEMS : [])];
      await ensure();
      if (!win || win.isDestroyed()) return false;
      place(Math.min(560, 96 + items.length * 34), from === 'bar');
      state = 'menu';
      win.webContents.send('quick:show', { items, preview: text.replace(/\s+/g, ' ').slice(0, 160), long: selected.length > 20000 });
      win.show(); win.focus();
      log('quickmenu.open', 'info', { hasSelection: true });
      return true;
    } finally { opening = false; }
  }

  ipcMain.handle('quick:run', async (event, request) => {
    if (!mine(event) || !request || typeof request !== 'object' || typeof request.kind !== 'string') throw new Error('Invalid request');
    const kind = request.kind;
    if (SPEAK_ITEMS.some(item => item.id === kind)) {
      if (!speak) return { ok: false, error: 'Read aloud is not available' };
      hide();
      void Promise.resolve(speak(kind, text)).catch(error => notify({ title: 'Could not read that aloud', body: String(error && error.message || 'Try again.') }));
      return { ok: true, closed: true };
    }
    state = 'working';
    try {
      replaceSelection=Boolean((await actions.menu()).find(item=>item.id===kind)?.replace);
      const result = await actions.run({ kind, text, gist: typeof request.gist === 'string' ? request.gist : undefined, language: request.language === 'english' ? 'english' : 'same' });
      log('quickmenu.action', 'info', { kind: kind.startsWith('custom:') ? 'custom' : kind });
      if (state !== 'closed') state = 'result';
      return { ok: true, text: result };
    } catch (error) {
      log('quickmenu.action', 'warn', { kind: kind.startsWith('custom:') ? 'custom' : kind, failed: true });
      if (state !== 'closed') state = 'result';
      return { ok: false, error: String(error && error.message || 'That did not work').slice(0, 300) };
    }
  });
  ipcMain.handle('quick:insert', async (event, value) => {
    if (!mine(event) || typeof value !== 'string' || !value.trim() || value.length > 100000) throw new Error('Invalid request');
    const original=target,expected=replaceSelection?text:null;
    hide();
    await wait(220); // focus goes back to the app you were in
    try { if(original===undefined)await insert(value);else if(expected!==null)await insert(value,original,expected);else await insert(value,undefined,''); return { ok: true }; }
    catch { try { await copy(value); } catch { notify({title:"Could not insert or copy",body:"Check the destination and clipboard."});return {ok:false}; } notify({ title: 'Copied instead', body: `It could not be typed in for you. Press ${process.platform === 'darwin' ? 'Command+V' : 'Ctrl+V'} where it should go.` }); return { ok: false }; }
  });
  ipcMain.handle('quick:copy', (event, value) => { if (!mine(event) || typeof value !== 'string' || value.length > 100000) throw new Error('Invalid request'); copy(value); return { ok: true }; });
  ipcMain.on('quick:close', event => { if (mine(event)) hide(); });
  ipcMain.on('quick:state', (event, next) => { if (mine(event) && state !== 'closed' && ['menu', 'ask', 'working', 'result'].includes(next)) state = next; });
  ipcMain.on('quick:resize', (event, height) => {
    if (!mine(event) || state === 'closed' || !Number.isFinite(height)) return;
    const bounds = win.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const tall = Math.max(120, Math.min(Math.round(height), area.height - 16));
    win.setBounds({ x: bounds.x, y: Math.max(area.y + 8, Math.min(bounds.y, area.y + area.height - tall - 8)), width: WIDTH, height: tall });
  });

  return Object.freeze({ open, hide, isOpen: () => state !== 'closed', close() { const old = win; win = null; ready = null; state = 'closed'; try { if (old && !old.isDestroyed()) old.destroy(); } catch { /* already closed */ } } });
}

module.exports = { createQuickMenu, createQuickMenuPreferences, normalisePreferences, SHORTCUTS, SPEAK_ITEMS };
