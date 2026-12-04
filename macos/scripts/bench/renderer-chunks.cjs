// Runs the app's own recording analysis (decode, pauses, pause-aligned pieces)
// inside Chromium on real recordings.
// Usage: npx electron scripts/bench/renderer-chunks.cjs <audioDir>
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const esbuild = require('esbuild');
const repo = path.join(__dirname, '../..'); const dir = process.argv[2];
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  let code = 0;
  try {
    const bundle = esbuild.buildSync({ entryPoints: [path.join(repo, 'src/audio/pause-timeline.ts')], bundle: true, format: 'iife', globalName: 'PT', write: false }).outputFiles[0].text;
    const win = new BrowserWindow({ show: false });
    await win.loadURL('about:blank');
    await win.webContents.executeJavaScript(bundle + ';window.PT=PT;0');
    for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.webm'))) {
      const b64 = fs.readFileSync(path.join(dir, name)).toString('base64');
      const started = Date.now();
      const out = await win.webContents.executeJavaScript(`(async()=>{const s=atob(${JSON.stringify(b64)});const b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);const r=await PT.analyseRecording(b.buffer,{chunks:true});return {duration:r.timeline&&r.timeline.duration,pieces:(r.chunks||[]).map(c=>({start:c.start,end:c.end,size:c.bytes.byteLength,head:String.fromCharCode(...c.bytes.subarray(0,4))+String.fromCharCode(...c.bytes.subarray(8,12))}))}})()`);
      const p = out.pieces; const longest = Math.max(0, ...p.map(c => c.end - c.start));
      const contiguous = p.every((c, i) => i === 0 || Math.abs(c.start - p[i - 1].end) < 0.01);
      const ok = p.length === 0 || (contiguous && longest <= 28.01 && p.every(c => c.head === 'RIFFWAVE' && c.size <= 2 * 1024 * 1024) && Math.abs(p.at(-1).end - out.duration) < 0.05);
      if (!ok) code = 1;
      console.log(name.slice(21, 29), 'duration', out.duration.toFixed(1), 'pieces', p.length, 'longest', longest.toFixed(1), 'max bytes', Math.max(0, ...p.map(c => c.size)), 'ms', Date.now() - started, ok ? 'OK' : 'FAIL');
    }
  } catch (error) { console.log('error', error.message); code = 1; }
  app.exit(code);
});
