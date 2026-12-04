// Personal voice test recorder. Shows each reading prompt and saves what you
// say to benchmarks/voice/recordings/<id>.webm on this computer. Nothing is
// uploaded by this window. Recording starts only after you agree on the first
// screen, and "Delete all recordings" removes everything it saved.
// Usage: npx electron scripts/bench/voice-record.cjs
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '../..');
const voiceDir = path.join(root, 'benchmarks/voice');
const recordings = path.join(voiceDir, 'recordings');
const manifestPath = path.join(voiceDir, 'manifest.json');
const { prompts } = JSON.parse(fs.readFileSync(path.join(__dirname, 'voice-prompts.json'), 'utf8'));
const ids = new Set(prompts.map(prompt => prompt.id));
const selfTest = process.argv.includes('--self-test');
// Own profile folder: the installed app's profile is never opened or locked.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hvx-voice-'));
app.setPath('userData', temp);
if (selfTest) { app.commandLine.appendSwitch('use-fake-device-for-media-stream'); app.commandLine.appendSwitch('use-fake-ui-for-media-stream'); }

const readManifest = () => { try { return JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { return { consent: null, items: {} }; } };
const writeManifest = manifest => { fs.mkdirSync(voiceDir, { recursive: true }); fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1)); };
let noiseSuppression = false;
try { noiseSuppression = Boolean(JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'harvionyx-flow', 'settings.json'), 'utf8')).micNoiseSuppression); } catch { /* app default */ }

ipcMain.handle('voice:state', () => ({ prompts, manifest: readManifest(), noiseSuppression, folder: recordings, selfTest }));
ipcMain.handle('voice:consent', () => { const manifest = readManifest(); manifest.consent = new Date().toISOString(); writeManifest(manifest); return manifest; });
ipcMain.handle('voice:save', (_event, id, bytes, seconds) => {
  if (!ids.has(id) || !(bytes instanceof Uint8Array) || bytes.length < 200 || bytes.length > 20e6) throw new Error('Recording was not saved');
  const manifest = readManifest();
  if (!manifest.consent) throw new Error('Consent is required first');
  fs.mkdirSync(recordings, { recursive: true });
  fs.writeFileSync(path.join(recordings, id + '.webm'), bytes);
  manifest.items[id] = { seconds: Math.round(seconds * 10) / 10, savedAt: new Date().toISOString() };
  writeManifest(manifest);
  return manifest;
});
ipcMain.handle('voice:delete-all', () => { fs.rmSync(voiceDir, { recursive: true, force: true }); return readManifest(); });
ipcMain.handle('voice:self-test-done', (_event, ok) => { console.log(ok ? 'self-test ok' : 'self-test FAILED'); app.exit(ok ? 0 : 1); });

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 860, height: 720, title: 'Harvionyx Flow voice test', autoHideMenuBar: true, show: !selfTest, webPreferences: { nodeIntegration: true, contextIsolation: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  await win.loadFile(path.join(__dirname, 'voice-record.html'));
});
app.on('window-all-closed', () => app.quit());
app.on('quit', () => fs.rmSync(temp, { recursive: true, force: true }));
