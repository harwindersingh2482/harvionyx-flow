// Scores the personal voice test (recordings made with voice-record.cjs)
// through the app's real pipeline: pause timeline measured in Chromium, the
// speech provider and AI editor configured in the installed app, and your own
// dictionary. Each recording is sent once to that speech provider, as a normal
// dictation would be. Keys stay in memory and are never printed.
//
// Usage: npx electron scripts/bench/voice-eval.cjs [out.json] [--split=dev|test]
//          [--no-vocab] [--no-ai] [--model=<speech model>] [--strict] [--details]
// Prints totals only unless --details is given; full text goes to the out file,
// which stays in benchmarks/voice/ (ignored by source control).
const { app, BrowserWindow, safeStorage } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');

const args = process.argv.slice(2).filter(a => !a.startsWith('--inspect'));
const flags = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => { const [k, v = 'true'] = a.slice(2).split('='); return [k, v]; }));
const root = path.join(__dirname, '../..');
// HVX_VOICE_DIR is for checking this script with synthetic audio.
const voiceDir = process.env.HVX_VOICE_DIR || path.join(root, 'benchmarks/voice');
const outFile = args.find(a => !a.startsWith('--')) || path.join(voiceDir, 'results', `voice-${flags.model || 'default'}${flags['no-vocab'] ? '-novocab' : ''}${flags['no-ai'] ? '-noai' : ''}${flags.strict ? '-strict' : ''}.json`);
const profile = path.join(process.env.APPDATA, 'harvionyx-flow');
// Folders left by an interrupted run hold a copy of the encrypted key store; remove them first.
for (const name of fs.readdirSync(os.tmpdir())) if (name.startsWith('hvx-voice-eval-')) { try { fs.rmSync(path.join(os.tmpdir(), name), { recursive: true, force: true }); } catch { /* still in use */ } }
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hvx-voice-eval-'));
fs.copyFileSync(path.join(profile, 'Local State'), path.join(temp, 'Local State'));
fs.copyFileSync(path.join(profile, 'providers.json'), path.join(temp, 'providers.json'));
app.setPath('userData', temp);
app.disableHardwareAcceleration();

// Spelling variants that are the same word ("finalise" / "finalize").
const sameWord = word => word.replace(/is(e|ed|es|ing|ation|ations)$/, 'iz$1').replace(/ll(ed|ing)$/, 'l$1').replace(/our$/, 'or');
const norm = text => text.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean).map(sameWord);
function wordErrors(reference, heard) {
  const row = Array.from({ length: heard.length + 1 }, (_v, i) => i);
  for (let i = 1; i <= reference.length; i++) {
    let previous = row[0]; row[0] = i;
    for (let j = 1; j <= heard.length; j++) { const saved = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (reference[i - 1] === heard[j - 1] ? 0 : 1)); previous = saved; }
  }
  return row[heard.length];
}
const blocksOf = text => text.split(/\n[ \t]*\n+/).filter(part => part.trim()).length;

app.whenReady().then(async () => {
  let code = 0;
  try {
    const { prompts } = JSON.parse(fs.readFileSync(path.join(__dirname, 'voice-prompts.json'), 'utf8'));
    const todo = prompts.filter(p => (!flags.split || p.split === flags.split) && fs.existsSync(path.join(voiceDir, 'recordings', p.id + '.webm')));
    if (!todo.length) throw new Error('No recordings found. Run: npx electron scripts/bench/voice-record.cjs');

    const { createProviderVault } = require('../../electron/provider-vault.cjs');
    const { createCloudTranscriber } = require('../../electron/cloud-transcription.cjs');
    const { createRewriteService } = require('../../electron/rewrite-service.cjs');
    const { createDictationPipeline } = require('../../electron/dictation-pipeline.cjs');
    const saved = JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'));
    if (saved.transcriptionEngine !== 'cloud' || !saved.transcriptionProviderId) throw new Error('This script scores the cloud speech provider; none is selected in Flow.');
    const personal = flags['no-vocab'] ? { vocabulary: [], replacements: [], learnedWords: [], personalInstructions: '' } : {};
    const preferences = { ...saved, ...personal, snippets: [], pauseLayout: 'paragraphs', formatting: 'clean', pauseMode: flags.strict ? 'strict' : 'smart', ...(flags.model ? { cloudTranscriptionModel: flags.model } : {}), ...(flags['no-ai'] ? { aiProviderId: '' } : {}) };
    const settings = { get: async () => preferences };
    const vault = createProviderVault(path.join(temp, 'providers.json'), safeStorage, fs.promises);
    const service = createRewriteService({ providers: vault, settings });
    const transcriber = createCloudTranscriber({ providers: vault, readFile: fs.promises.readFile, stat: fs.promises.stat });
    let raw = null;
    const cloud = { transcribe: async (...input) => { raw = await transcriber.transcribe(...input); return raw; } };
    const pipeline = createDictationPipeline({ settings, localTranscribe: async () => { throw new Error('unused'); }, cloud, rewrite: service.rewrite, history: null });

    const bundle = esbuild.buildSync({ entryPoints: [path.join(root, 'src/audio/pause-timeline.ts')], bundle: true, format: 'iife', globalName: 'PT', write: false }).outputFiles[0].text;
    const win = new BrowserWindow({ show: false });
    await win.loadURL('about:blank');
    await win.webContents.executeJavaScript(bundle + ';window.PT=PT;0');

    const rows = [];
    for (const prompt of todo) {
      const file = path.join(voiceDir, 'recordings', prompt.id + '.webm');
      const b64 = fs.readFileSync(file).toString('base64');
      const pauses = await win.webContents.executeJavaScript(`(async()=>{const s=atob(${JSON.stringify(b64)});const b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return PT.pauseTimelineFromRecording(b.buffer)})()`);
      const started = Date.now();
      let result = null, error = '';
      for (let attempt = 0; attempt < 3; attempt++) {
        raw = null;
        try { result = await pipeline.process({ id: prompt.id, recordingPath: file, language: preferences.language || 'en', vocabulary: preferences.vocabulary || [], purpose: 'dictation', pauses }); error = ''; } catch (e) { error = e.message; result = null; }
        if (result ? !result.warnings.some(w => /HTTP 429/.test(w)) : !/HTTP 429/.test(error)) break;
        await new Promise(resolve => setTimeout(resolve, 15000));
      }
      const ms = Date.now() - started;
      const text = result ? result.text : '';
      const low = text.toLowerCase();
      const failures = [];
      if (error) failures.push('error: ' + error);
      const reference = norm(prompt.lines.join(' '));
      const heard = norm(raw ? raw.text || '' : '');
      const errors = prompt.wer ? wordErrors(reference, heard) : null;
      const terms = (prompt.terms || []).map(term => ({ term, exact: text.includes(term), anyCase: low.includes(term.toLowerCase()) }));
      for (const term of terms) if (!term.exact) failures.push('name "' + term.term + '"');
      for (const phrase of prompt.has || []) if (!phrase.toLowerCase().split('|').some(option => low.includes(option))) failures.push('missing "' + phrase + '"');
      for (const phrase of prompt.not || []) if (low.includes(phrase.toLowerCase())) failures.push('still has "' + phrase + '"');
      const blocks = blocksOf(text);
      if (prompt.blocks && blocks !== prompt.blocks) failures.push(`breaks: ${blocks} parts, expected ${prompt.blocks}`);
      if (prompt.maxWords && norm(text).length > prompt.maxWords) failures.push('text is longer than what was said');
      // The final text must keep the words that were heard (corrections and number formatting excepted).
      const lostWords = prompt.wer && result ? wordErrors(heard, norm(text)) : null;
      rows.push({ id: prompt.id, kind: prompt.kind, split: prompt.split, pass: !failures.length, failures, words: prompt.wer ? reference.length : 0, errors, lostWords, terms, blocks, wantedBlocks: prompt.blocks || null, pausesHeard: pauses ? pauses.pauses.filter(p => p.end - p.start >= (preferences.pauseSeconds || 1.1)).length : null, ms, quality: result ? result.quality : null, heard: raw ? raw.text : '', out: text });
      console.log(prompt.id, rows.at(-1).pass ? 'ok' : 'check', flags.details ? '| ' + failures.join('; ') + ' | ' + JSON.stringify(text) : '');
      await new Promise(resolve => setTimeout(resolve, 700));
    }

    const summary = {};
    const add = (key, row) => { const s = summary[key] ||= { prompts: 0, pass: 0, words: 0, errors: 0, names: 0, namesRight: 0, namesRightAnyCase: 0, breakPrompts: 0, breaksRight: 0 }; s.prompts++; if (row.pass) s.pass++; if (row.errors !== null) { s.words += row.words; s.errors += row.errors; } for (const t of row.terms) { s.names++; if (t.exact) s.namesRight++; if (t.anyCase) s.namesRightAnyCase++; } if (row.wantedBlocks) { s.breakPrompts++; if (row.blocks === row.wantedBlocks) s.breaksRight++; } };
    for (const row of rows) { add('all', row); add('split:' + row.split, row); add('kind:' + row.kind, row); }
    const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : 'n/a');
    const times = rows.map(r => r.ms).sort((a, b) => a - b);
    const config = { speechModel: preferences.cloudTranscriptionModel || '(provider default)', aiEditor: Boolean(preferences.aiProviderId), dictionary: !flags['no-vocab'], pauseMode: preferences.pauseMode, recordings: rows.length };
    console.log('\nsetup:', JSON.stringify(config));
    for (const [key, s] of Object.entries(summary)) console.log(`${key.padEnd(18)} passed ${s.pass}/${s.prompts}` + (s.words ? ` | word errors ${s.errors}/${s.words} (${pct(s.errors, s.words)})` : '') + (s.names ? ` | names right ${s.namesRight}/${s.names} (ignoring capitals ${s.namesRightAnyCase})` : '') + (s.breakPrompts ? ` | breaks right ${s.breaksRight}/${s.breakPrompts}` : ''));
    console.log(`time per dictation: median ${times[Math.floor(times.length / 2)]} ms, slowest ${times.at(-1)} ms`);
    console.log('needs a look:', rows.filter(r => !r.pass).map(r => r.id).join(', ') || 'none');
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify({ config, summary, rows }, null, 1));
    console.log('details saved to', path.relative(root, outFile));
  } catch (error) { console.error('voice-eval failed:', error.message); code = 1; }
  // The copied key store is removed once Chromium has released the folder.
  app.once('quit', () => { try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* removed on the next run or by Windows temp cleanup */ } });
  app.quit();
  process.exitCode = code;
});
