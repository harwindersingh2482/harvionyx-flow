// Runs the text cases through the real dictation pipeline, including the AI
// editor that is configured in the installed app (same provider and model the
// user already uses for editing; the key stays in memory). Only the benchmark's
// own synthetic text is printed.
// Usage: npx electron scripts/bench/edit-eval.cjs <outFile.json> [--no-ai] [--split=dev|test]
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const args = process.argv.slice(2).filter(a => !a.startsWith('--inspect'));
const outFile = args.find(a => !a.startsWith('--'));
const flags = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => { const [k, v = 'true'] = a.slice(2).split('='); return [k, v]; }));
const profile = path.join(process.env.APPDATA, 'harvionyx-flow');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hvx-bench-'));
fs.copyFileSync(path.join(profile, 'Local State'), path.join(temp, 'Local State'));
fs.copyFileSync(path.join(profile, 'providers.json'), path.join(temp, 'providers.json'));
app.setPath('userData', temp);
app.disableHardwareAcceleration();
const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

app.whenReady().then(async () => {
  let code = 0;
  try {
    const { createProviderVault } = require('../../electron/provider-vault.cjs');
    const { createRewriteService } = require('../../electron/rewrite-service.cjs');
    const { createDictationPipeline } = require('../../electron/dictation-pipeline.cjs');
    const saved = JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'));
    // Neutral personal data: the benchmark must not depend on the user's dictionary.
    const preferences = { ...saved, vocabulary: [], replacements: [], snippets: [], learnedWords: [], personalInstructions: '', pauseLayout: 'paragraphs', formatting: 'clean', transcriptionEngine: 'cloud', transcriptionProviderId: 'bench', contextAwareness: false, spokenEmojisEnabled: false, qualityReview: false, aiProviderId: flags['no-ai'] ? '' : saved.aiProviderId };
    const settings = { get: async () => preferences };
    const vault = createProviderVault(path.join(temp, 'providers.json'), safeStorage, fs.promises);
    const service = createRewriteService({ providers: vault, settings });
    const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, 'text-cases.json'), 'utf8'));
    const rows = [];
    for (const item of cases) {
      if (flags.split && item.split !== flags.split) continue;
      const pipeline = createDictationPipeline({ settings, localTranscribe: async () => { throw new Error('unused'); }, cloud: { transcribe: async () => ({ text: item.in, language: 'en', languageProbability: 1, segments: [], engine: 'cloud', model: 'bench' }) }, rewrite: service.rewrite, history: null });
      const started = Date.now();
      let result, error = '';
      for (let attempt = 0; attempt < 3; attempt++) {
        try { result = await pipeline.process({ id: item.id, recordingPath: 'bench.webm', language: 'en', vocabulary: [], purpose: 'dictation' }); error = ''; } catch (e) { error = e.message; }
        if (result && !result.warnings.some(w => /HTTP 429/.test(w))) break;
        await new Promise(resolve => setTimeout(resolve, 8000));
      }
      const text = result ? result.text : '';
      const low = text.toLowerCase();
      const failures = [];
      // "a|b" accepts either spelling of the same fact ("25|twenty five").
      for (const phrase of item.has || []) if (!phrase.toLowerCase().split('|').some(option => low.includes(option))) failures.push('missing "' + phrase + '"');
      for (const phrase of item.not || []) if (low.includes(phrase.toLowerCase())) failures.push('still has "' + phrase + '"');
      if (item.blocks && text.split(/\n[ \t]*\n+/).filter(s => s.trim()).length !== item.blocks) failures.push('blocks ' + text.split(/\n[ \t]*\n+/).length + ' != ' + item.blocks);
      const before = norm(item.in).split(' '), after = norm(text).split(' ');
      const beforeSet = new Set(before);
      const added = after.filter(word => !beforeSet.has(word)).length;
      rows.push({ id: item.id, cat: item.cat, split: item.split, pass: !failures.length && !error, failures, polished: Boolean(result && result.polished), warnings: result ? result.warnings : [error], ms: Date.now() - started, editMs: result && result.quality ? result.quality.editMs : undefined, addedWords: added, out: text });
      await new Promise(resolve => setTimeout(resolve, 600));
    }
    const summary = {};
    for (const row of rows) for (const key of [row.cat + '/' + row.split, 'all/' + row.split]) { const s = summary[key] ||= { pass: 0, n: 0 }; s.n++; if (row.pass) s.pass++; }
    const times = rows.map(r => r.ms).sort((a, b) => a - b);
    console.log(Object.entries(summary).map(([k, s]) => `${k} ${s.pass}/${s.n}`).join(' | '));
    const edits = rows.map(r => r.editMs).filter(Number.isFinite).sort((a, b) => a - b); console.log('editor ms median', edits[Math.floor(edits.length / 2)], 'p95', edits[Math.floor(edits.length * 0.95)]); console.log('polished', rows.filter(r => r.polished).length + '/' + rows.length, 'median ms', times[Math.floor(times.length / 2)], 'p95 ms', times[Math.floor(times.length * 0.95)]);
    for (const row of rows.filter(r => !r.pass)) console.log('FAIL', row.id, '|', row.failures.join('; '), '|', row.warnings.join(' / ').slice(0, 120), '|', JSON.stringify(row.out).slice(0, 220));
    if (outFile) { fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, JSON.stringify({ summary, rows }, null, 1)); }
  } catch (error) { console.error('bench failed:', error.stack); code = 1; }
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
});
