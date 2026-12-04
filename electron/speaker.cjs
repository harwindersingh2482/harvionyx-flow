// Hidden window that plays the generated speech. It has no page content and
// no network access; it only receives audio from the main process.
const path = require('node:path');

function createSpeaker({ BrowserWindow, ipcMain, dir = __dirname }) {
  let win = null;
  let ready = null;
  let handler = () => {};

  ipcMain.on('speaker:event', (event, data) => {
    if (!win || win.isDestroyed() || event.sender !== win.webContents || !data || typeof data !== 'object') return;
    if (data.type !== 'chunk-ended' && data.type !== 'drained') return;
    handler({ type: data.type, token: Number(data.token) });
  });

  function open() {
    if (win && !win.isDestroyed()) return ready;
    win = new BrowserWindow({ show: false, width: 240, height: 120, skipTaskbar: true, focusable: false, webPreferences: { preload: path.join(dir, 'speaker-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false } });
    const mine = win;
    mine.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mine.webContents.on('will-navigate', event => event.preventDefault());
    mine.on('closed', () => { if (win === mine) { win = null; ready = null; } });
    ready = mine.loadFile(path.join(dir, 'speaker.html'));
    return ready;
  }

  let chain = Promise.resolve();
  const send = command => {
    chain = chain.then(() => open()).then(() => { if (win && !win.isDestroyed()) win.webContents.send('speaker:command', command); }).catch(() => {});
  };

  return Object.freeze({
    onEvent(next) { handler = typeof next === 'function' ? next : () => {}; },
    enqueue(token, samples, sampleRate, gap = 0) { send({ type: 'enqueue', token, samples, sampleRate, gap }); },
    end(token) { send({ type: 'end', token }); },
    stop() { if (win && !win.isDestroyed()) send({ type: 'stop' }); },
    pause() { send({ type: 'pause' }); },
    resume() { send({ type: 'resume' }); },
    close() { const old = win; win = null; ready = null; try { if (old && !old.isDestroyed()) old.destroy(); } catch { /* already closed */ } },
  });
}

module.exports = { createSpeaker };
