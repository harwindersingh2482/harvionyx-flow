// Runs misheard-name text cases through the real dictation pipeline with the
// AI provider configured in the installed app (key stays in memory). Reports,
// per group, how many were corrected and by which stage. Text-level only: this
// measures the correction stage, not speech recognition.
// Usage: npx electron scripts/bench/name-eval.cjs [outFile.json] [--no-ai]
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const args = process.argv.slice(2).filter(a => !a.startsWith('--inspect'));
const outFile = args.find(a => !a.startsWith('--'));
const noAI = args.includes('--no-ai');
const profile = path.join(process.env.APPDATA, 'harvionyx-flow');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hvx-bench-'));
fs.copyFileSync(path.join(profile, 'Local State'), path.join(temp, 'Local State'));
fs.copyFileSync(path.join(profile, 'providers.json'), path.join(temp, 'providers.json'));
app.setPath('userData', temp);
app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  let code = 0;
  try {
    const { createProviderVault } = require('../../electron/provider-vault.cjs');
    const { createRewriteService } = require('../../electron/rewrite-service.cjs');
    const { createDictationPipeline } = require('../../electron/dictation-pipeline.cjs');
    const saved = JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'));
    const vault = createProviderVault(path.join(temp, 'providers.json'), safeStorage, fs.promises);
    const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, 'name-cases.json'), 'utf8'));
    const rows = [];
    for (const item of cases) {
      // Neutral personal data: only the case's own dictionary is used.
      const preferences = { ...saved, vocabulary: item.vocabulary, pronunciations: [], replacements: [], snippets: [], learnedWords: [], personalInstructions: '', pauseLayout: 'paragraphs', formatting: noAI ? 'raw' : 'clean', autoCorrectTerms: true, termRepair: true, dictationTrace: false, contextAwareness: false, qualityReview: false };
      const settings = { get: async () => preferences };
      const service = createRewriteService({ providers: vault, settings });
      let trace = null;
      const pipeline = createDictationPipeline({ settings, localTranscribe: async () => { throw new Error('unused'); }, cloud: { transcribe: async () => ({ text: item.in, language: 'en', languageProbability: 1, segments: [], engine: 'cloud', model: 'bench' }) }, rewrite: service.rewrite, repair: (id, text, options) => service.repairTerms(id, text, options), history: null, saveTrace: value => { trace = value; } });
      preferences.dictationTrace = true;
      const started = Date.now();
      let result = null, error = '';
      for (let attempt = 0; attempt < 3; attempt++) {
        try { result = await pipeline.process({ id: item.id, recordingPath: 'bench.webm', language: 'en', vocabulary: item.vocabulary, purpose: 'dictation' }); error = ''; } catch (e) { error = e.message; }
        if (result && !result.warnings.some(w => /HTTP 429/.test(w))) break;
        await new Promise(resolve => setTimeout(resolve, 8000));
      }
      await new Promise(resolve => setTimeout(resolve, 50));
      const text = result ? result.text : '';
      const low = text.toLowerCase();
      const failures = [];
      for (const phrase of item.has || []) if (!low.includes(phrase.toLowerCase())) failures.push('missing "' + phrase + '"');
      for (const phrase of item.not || []) if (low.includes(phrase.toLowerCase())) failures.push('still has "' + phrase + '"');
      const dictionaryStage = trace ? (trace.stages.find(s => s.name === 'Dictionary terms')?.text ?? trace.stages.find(s => s.name === 'Before AI editing')?.text ?? '') : '';
      const local = (item.has || []).every(p => dictionaryStage.toLowerCase().includes(p.toLowerCase())) && (item.not || []).every(p => !dictionaryStage.toLowerCase().includes(p.toLowerCase()));
      rows.push({ id: item.id, group: item.group, dictionary: item.vocabulary.length > 0, pass: !failures.length && !error, by: !failures.length ? (local ? 'on-device' : 'ai') : '', failures, nameCheck: trace ? trace.nameCheck : null, warnings: result ? result.warnings : [error], ms: Date.now() - started, out: text });
      await new Promise(resolve => setTimeout(resolve, noAI ? 0 : 900));
    }
    const summary = {};
    for (const row of rows) { const s = summary[row.group] ||= { pass: 0, n: 0, onDevice: 0, ai: 0 }; s.n++; if (row.pass) { s.pass++; if (row.group !== 'negative') s[row.by === 'ai' ? 'ai' : 'onDevice']++; } }
    console.log(Object.entries(summary).map(([k, s]) => `${k} ${s.pass}/${s.n}` + (k === 'negative' ? '' : ` (on-device ${s.onDevice}, ai ${s.ai})`)).join(' | '));
    for (const row of rows.filter(r => !r.pass)) console.log('FAIL', row.id, '|', row.failures.join('; '), '|', JSON.stringify(row.nameCheck && { p: row.nameCheck.proposed, a: row.nameCheck.accepted, t: row.nameCheck.timedOut }), '|', JSON.stringify(row.out).slice(0, 160));
    if (outFile) { fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, JSON.stringify({ note: 'Text-level correction cases; not a speech recognition benchmark.', ai: !noAI, summary, rows }, null, 1)); }
  } catch (error) { console.error('bench failed:', error.stack); code = 1; }
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
});
