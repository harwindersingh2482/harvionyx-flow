// Renders the floating bar with a card and saves a screenshot.
// Usage: npx electron scripts/bench/overlay-shot.cjs <out.png> [above|below] [resting|hidden]
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const [out, side = 'above', mode = 'resting'] = process.argv.slice(2);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 360, height: 112, x: 40, y: 40, show: false, frame: false, transparent: false, backgroundColor: '#3a4a5a', webPreferences: { preload: path.join(__dirname, '..', '..', 'electron', 'indicator-preload.cjs'), contextIsolation: true, sandbox: true } });
  win.showInactive();
  await win.loadFile(path.join(__dirname, '..', '..', 'dist', 'overlay.html'));
  win.webContents.send('recording:indicator-update', { mode, hovered: false, level: 0, language: 'EN', prompt: { title: 'Google Meet meeting detected', body: 'Take notes with Harvionyx Flow?', accept: 'Take notes', side } });
  await new Promise(resolve => setTimeout(resolve, 1200));
  fs.writeFileSync(out, (await win.webContents.capturePage()).toPNG());
  app.quit();
});
