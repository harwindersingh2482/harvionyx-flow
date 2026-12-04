// Checks that the app's renderer (Chromium) can decode a finished recording
// and measure its pauses, exactly as the app does after each dictation.
// Usage: npx electron scripts/bench/renderer-decode.cjs [fixtureDir]
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const dir = process.argv.slice(2).find(a => !a.startsWith('--')) || 'benchmarks/fixtures';
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  let code = 0;
  try {
    const bundle = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../../src/audio/pause-timeline.ts')], bundle: true, format: 'iife', globalName: 'PT', write: false }).outputFiles[0].text;
    const win = new BrowserWindow({ show: false });
    await win.loadURL('about:blank');
    await win.webContents.executeJavaScript(bundle + ';window.PT=PT;0');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    let ok = 0, found = 0, wanted = 0, ms = 0;
    for (const fixture of manifest) {
      const b64 = fs.readFileSync(path.join(dir, fixture.name + '.webm')).toString('base64');
      const started = Date.now();
      const timeline = await win.webContents.executeJavaScript(`(async()=>{const s=atob(${JSON.stringify(b64)});const b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return PT.pauseTimelineFromRecording(b.buffer)})()`);
      ms += Date.now() - started;
      if (!timeline) { console.log(fixture.name, 'decode failed'); continue; }
      ok++;
      for (const part of fixture.parts.slice(0, -1).filter(p => p.gap >= 0.4)) {
        wanted++;
        if (timeline.pauses.some(p => Math.abs(p.start - part.end) < 0.25 && Math.abs(p.end - (part.end + part.gap)) < 0.25)) found++;
      }
    }
    console.log(`decoded ${ok}/${manifest.length} recordings in the renderer; found ${found}/${wanted} inserted silences; mean ${Math.round(ms / manifest.length)} ms per recording`);
    if (ok !== manifest.length) code = 1;
  } catch (error) { console.error('failed:', error.message); code = 1; }
  app.exit(code);
});
