// Scores pause handling. Usage:
//   node scripts/bench/pause-eval.mjs synthetic <rawDir> [--legacy]
//   node scripts/bench/pause-eval.mjs real <audioDir> <rawDir>
// "synthetic": fixtures with known pause positions (benchmarks/fixtures).
// "real": the user's own recordings; only aggregate counts are printed, never
// any transcript text.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { computePauseTimeline } from '../../src/audio/pause-timeline.ts';

const require = createRequire(import.meta.url);
const layout = require('../../electron/speech-layout.cjs');
const [mode, ...args] = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith('--')));
const positional = args.filter(a => !a.startsWith('--'));
const THRESHOLD = 1.1;

function decode(file) {
  const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  return new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4));
}
const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Number of words in `text` before each paragraph break.
function breakWordIndexes(text) {
  const blocks = text.split(/\n+/).map(norm).filter(Boolean);
  return blocks.slice(1).map(block => block.split(' ')[0]);
}

function run(text, stt, timeline, pauseMode) {
  if (flags.has('--legacy') || !layout.pauseLayout) return layout.timedLayout(text, stt.segments || [], stt.words, 'paragraphs', THRESHOLD);
  return layout.pauseLayout(text, { segments: flags.has('--text-only') ? [] : stt.segments || [], words: flags.has('--text-only') || flags.has('--segments-only') ? [] : stt.words, timeline: flags.has('--no-audio') ? null : timeline, mode: pauseMode, threshold: THRESHOLD }).text;
}

if (mode === 'synthetic') {
  const [rawDir] = positional;
  const manifest = JSON.parse(fs.readFileSync('benchmarks/fixtures/manifest.json', 'utf8'));
  const totals = {};
  let detected = 0, wanted = 0, startError = 0, falsePauses = 0;
  for (const fixture of manifest) {
    const rawFile = path.join(rawDir, fixture.name + '.json');
    if (!fs.existsSync(rawFile)) continue;
    const stt = JSON.parse(fs.readFileSync(rawFile, 'utf8')).result;
    const timeline = computePauseTimeline(decode(path.join('benchmarks/fixtures', fixture.name + (flags.has('--wav') ? '.wav' : '.webm'))), 16000);
    // Detector accuracy against the exact silences that were inserted.
    const truth = fixture.parts.slice(0, -1).filter(p => p.gap >= 0.4).map(p => ({ start: p.end, end: p.end + p.gap }));
    for (const gap of truth) {
      wanted++;
      const hit = timeline.pauses.find(p => Math.abs(p.start - gap.start) < 0.25 && Math.abs(p.end - gap.end) < 0.25);
      if (hit) { detected++; startError += Math.abs(hit.start - gap.start) + Math.abs(hit.end - gap.end); }
    }
    falsePauses += timeline.pauses.filter(p => p.end - p.start >= 0.4 && !truth.some(g => Math.abs(p.start - g.start) < 0.3)).length;
    // Expected breaks as word counts in the reference text.
    for (const pauseMode of ['smart', 'strict']) {
      const expected = [];
      fixture.parts.forEach((part, i) => {
        if (i === fixture.parts.length - 1) return;
        const words = norm(fixture.parts[i + 1].text).split(' ')[0];
        const correction = /^(actually|sorry|i mean|no wait)/i.test(fixture.parts[i + 1].text);
        const wants = pauseMode === 'strict' ? (part.gap >= THRESHOLD && !correction) : part.brk;
        if (wants) expected.push(words);
      });
      const got = breakWordIndexes(run(stt.text.trim(), stt, timeline, pauseMode));
      // The recogniser may write numbers differently, so allow one word of slack.
      const tp = expected.filter(e => got.includes(e)).length;
      const key = `${pauseMode}/${fixture.split}`;
      const t = totals[key] ||= { expected: 0, got: 0, tp: 0, perfect: 0, files: 0, failed: [] };
      t.expected += expected.length; t.got += got.length; t.tp += tp; t.files++;
      if (tp === expected.length && got.length === expected.length) t.perfect++; else t.failed.push(`${fixture.name}(${got.length}/${expected.length})`);
      if (flags.has('--legacy')) break;
    }
  }
  console.log(`detector: found ${detected}/${wanted} inserted silences, mean edge error ${(startError / Math.max(1, detected * 2)).toFixed(3)} s, false pauses >=0.4s: ${falsePauses}`);
  for (const [key, t] of Object.entries(totals)) {
    console.log(`${key}: precision ${(t.tp / Math.max(1, t.got)).toFixed(2)} recall ${(t.tp / Math.max(1, t.expected)).toFixed(2)} perfect files ${t.perfect}/${t.files}${t.failed.length ? ' failed: ' + t.failed.join(', ') : ''}`);
  }
} else if (mode === 'real') {
  const [audioDir, rawDir] = positional;
  let files = 0, acoustic = 0, providerSeen = 0, legacyBreaks = 0, newSmart = 0, newStrict = 0, mismatch = 0, stretched = 0;
  const durations = [];
  for (const name of fs.readdirSync(rawDir).filter(n => n.endsWith('.json'))) {
    const stt = JSON.parse(fs.readFileSync(path.join(rawDir, name), 'utf8')).result;
    const audio = fs.readdirSync(audioDir).find(n => n.startsWith(name.replace(/\.json$/, '.')));
    if (!audio || !stt.text) continue;
    const timeline = computePauseTimeline(decode(path.join(audioDir, audio)), 16000);
    const words = stt.words || [];
    files++;
    const key = s => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    if (words.map(w => key(w.word)).join('') !== key(stt.text)) mismatch++;
    const long = timeline.pauses.filter(p => p.end - p.start >= THRESHOLD);
    acoustic += long.length;
    for (const pause of long) {
      durations.push(pause.end - pause.start);
      // Does any pair of consecutive provider words show this gap?
      const seen = words.some((w, i) => i && w.start - words[i - 1].end >= THRESHOLD - 0.001 && words[i - 1].end < pause.end && w.start > pause.start);
      if (seen) providerSeen++;
      else if (words.some(w => w.start <= pause.start + 0.2 && w.end >= pause.end - 0.2)) stretched++;
    }
    legacyBreaks += breakWordIndexes(layout.timedLayout(stt.text.trim(), stt.segments || [], stt.words, 'paragraphs', THRESHOLD)).length;
    if (layout.pauseLayout) {
      newSmart += breakWordIndexes(layout.pauseLayout(stt.text.trim(), { segments: stt.segments || [], words: stt.words, timeline, mode: 'smart', threshold: THRESHOLD }).text).length;
      newStrict += breakWordIndexes(layout.pauseLayout(stt.text.trim(), { segments: stt.segments || [], words: stt.words, timeline, mode: 'strict', threshold: THRESHOLD }).text).length;
    }
  }
  console.log(JSON.stringify({ files, acousticPausesOverThreshold: acoustic, visibleInProviderWordGaps: providerSeen, hiddenInsideAStretchedWord: stretched, timingLabelsDifferFromText: mismatch, legacyBreaks, newSmart, newStrict, medianPause: durations.sort((a, b) => a - b)[Math.floor(durations.length / 2)] }, null, 1));
}
