// Benchmark helper: transcribes audio files with the cloud speech provider
// already configured in the installed app, through the app's own modules.
// The API key is decrypted in memory by Electron safeStorage and is never
// printed or written. Raw provider responses are saved for offline scoring.
//
// Usage: npx electron scripts/bench/cloud-stt.cjs <audioDir> <outDir> [model] [--ext=.webm] [--limit=N] [--vocab] [--terms=a,b] [--chunks=<root from cut-chunks.mjs>]
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const [audioDir, outDir, ...rest] = process.argv.slice(2).filter(a => !a.startsWith('--inspect'));
const flags = Object.fromEntries(rest.filter(a => a.startsWith('--')).map(a => { const [k, v = 'true'] = a.slice(2).split('='); return [k, v]; }));
const model = rest.find(a => !a.startsWith('--')) || '';
const profile = path.join(process.env.APPDATA, 'harvionyx-flow');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hvx-bench-'));
// Same Windows user, so the copied key store decrypts; the running app's
// profile is never opened or locked.
fs.copyFileSync(path.join(profile, 'Local State'), path.join(temp, 'Local State'));
fs.copyFileSync(path.join(profile, 'providers.json'), path.join(temp, 'providers.json'));
app.setPath('userData', temp);
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  let code = 0;
  try {
    const { createProviderVault } = require('../../electron/provider-vault.cjs');
    const { createCloudTranscriber } = require('../../electron/cloud-transcription.cjs');
    const settings = JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'));
    const vault = createProviderVault(path.join(temp, 'providers.json'), safeStorage, fs.promises);
    let lastRaw = null;
    const fetcher = async (url, init) => { const response = await fetch(url, init); try { lastRaw = await response.clone().json(); } catch { lastRaw = null; } return response; };
    const cloud = createCloudTranscriber({ providers: vault, readFile: fs.promises.readFile, stat: fs.promises.stat, fetcher });
    fs.mkdirSync(outDir, { recursive: true });
    const ext = flags.ext || '.webm';
    let files = fs.readdirSync(audioDir).filter(name => name.endsWith(ext)).sort();
    if (flags.limit) files = files.slice(-Number(flags.limit));
    const vocabulary = [...(flags.terms ? flags.terms.split(',') : []), ...(flags.vocab ? (settings.vocabulary || []) : [])];
    const pausesFor = name => { if (!flags.chunks) return null; try { return JSON.parse(fs.readFileSync(path.join(flags.chunks, name.replace(/.[^.]+$/, ''), 'pauses.json'), 'utf8')); } catch { return null; } };
    const piecesFor = name => { if (!flags.chunks) return null; try { const dir = path.join(flags.chunks, name.replace(/.[^.]+$/, '')); return JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).map(item => ({ start: item.start, end: item.end, bytes: fs.readFileSync(path.join(dir, item.file)) })); } catch { return null; } };
    for (const name of files) {
      const target = path.join(outDir, name.replace(/\.[^.]+$/, '.json'));
      if (fs.existsSync(target)) continue;
      const started = Date.now();
      try {
        const result = await cloud.transcribe(settings.transcriptionProviderId, path.join(audioDir, name), { language: settings.language || 'en', vocabulary, model, chunks: piecesFor(name), pauses: pausesFor(name), ...(flags.prompt ? { piecePrompt: flags.prompt } : {}) });
        fs.writeFileSync(target, JSON.stringify({ name, ms: Date.now() - started, result, raw: lastRaw }));
        console.log(name, Date.now() - started, 'ms', (result.words || []).length, 'words');
      } catch (error) {
        console.log(name, 'FAILED', error.message);
        if (/HTTP 429/.test(error.message)) await new Promise(resolve => setTimeout(resolve, 20000));
      }
    }
  } catch (error) { console.error('bench failed:', error.message); code = 1; }
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
});
