// Runs text cases for self-correction, restarts, duplicates, lists and
// built-in terms through the real dictation pipeline with the AI editor off.
// Text-level only: speech recognition is replaced by the case text, there are
// no word timings, and no provider is called. Reports accuracy per category
// and the false-correction rate (unchanged-text cases that were changed).
// Usage: node scripts/bench/repair-eval.cjs [outFile.json] [--set=dev|heldout] [--show]
const fs = require('node:fs');
const path = require('node:path');
const { createDictationPipeline } = require('../../electron/dictation-pipeline.cjs');
const args = process.argv.slice(2);
const outFile = args.find(a => !a.startsWith('--'));
const only = (args.find(a => a.startsWith('--set=')) || '').slice(6);
const show = args.includes('--show');
const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, 'repair-cases.json'), 'utf8'));
const tidy = text => text.replace(/[ \t]+/g, ' ').trim();

(async () => {
  const preferences = { formatting: 'clean', pauseLayout: 'paragraphs', pauseMode: 'smart', pauseSeconds: 1.1, removeFillers: true, voiceCommands: true, backtrack: true, autoCorrectTerms: true, knownTerms: true, autoLists: true, termRepair: false, vocabulary: [], pronunciations: [], replacements: [], snippets: [], dictationTrace: false, contextAwareness: false };
  const rows = [];
  for (const item of cases) {
    if (only && item.set !== only) continue;
    const pipeline = createDictationPipeline({ settings: { get: async () => preferences }, localTranscribe: async () => ({ text: item.in, language: 'en', languageProbability: 1, segments: [] }), history: null });
    const started = process.hrtime.bigint();
    let out = '';
    try { out = (await pipeline.process({ id: 'bench', recordingPath: 'bench.webm', model: 'bench', language: 'en', vocabulary: [], durationSeconds: 5 })).text; }
    catch (error) { out = 'ERROR: ' + error.message; }
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const wanted = item.same ? [item.in] : item.expect;
    rows.push({ set: item.set, cat: item.cat, in: item.in, out, pass: wanted.some(text => tidy(text) === tidy(out)), same: Boolean(item.same), ms });
  }
  const summary = {};
  for (const row of rows) {
    const key = row.set + ' / ' + row.cat;
    summary[key] ||= { pass: 0, total: 0 };
    summary[key].total += 1; if (row.pass) summary[key].pass += 1;
  }
  for (const set of [...new Set(rows.map(row => row.set))]) {
    const mine = rows.filter(row => row.set === set);
    const positives = mine.filter(row => !row.same), negatives = mine.filter(row => row.same);
    console.log(`\n${set}: ${mine.filter(r => r.pass).length}/${mine.length} correct; expected changes made ${positives.filter(r => r.pass).length}/${positives.length}; false corrections ${negatives.filter(r => !r.pass).length}/${negatives.length}`);
    for (const [key, value] of Object.entries(summary)) if (key.startsWith(set + ' / ')) console.log(`  ${key.slice(set.length + 3).padEnd(20)} ${value.pass}/${value.total}`);
  }
  const times = rows.map(row => row.ms).sort((a, b) => a - b);
  console.log(`\nprocessing time per case: median ${times[Math.floor(times.length / 2)].toFixed(1)} ms, slowest ${times[times.length - 1].toFixed(1)} ms`);
  if (show) for (const row of rows.filter(row => !row.pass)) console.log(`\nFAIL [${row.set}/${row.cat}]\n  in : ${row.in}\n  out: ${JSON.stringify(row.out)}`);
  if (outFile) fs.writeFileSync(outFile, JSON.stringify({ evidence: 'text cases, no audio, no AI provider', summary, rows }, null, 2));
})();
