// Prints every pause decision for one synthetic fixture. Usage:
//   node scripts/bench/pause-debug.mjs <fixtureName> <rawDir> [smart|strict]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { computePauseTimeline } from '../../src/audio/pause-timeline.ts';
const require = createRequire(import.meta.url);
const { pauseLayout } = require('../../electron/speech-layout.cjs');
const [name, rawDir, mode = 'smart'] = process.argv.slice(2);
const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', `benchmarks/fixtures/${name}.webm`, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
const timeline = computePauseTimeline(new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4)), 16000);
const stt = JSON.parse(fs.readFileSync(`${rawDir}/${name}.json`, 'utf8')).result;
const text = stt.text.trim(), tokens = text.split(/\s+/);
const result = pauseLayout(text, { segments: stt.segments || [], words: stt.words, timeline, mode, threshold: 1.1 });
console.log(result.text);
for (const d of result.decisions) console.log(`${d.start}-${d.end} ${d.action}: ${d.reason} [${tokens[d.word - 1] ?? ''} | ${tokens[d.word] ?? ''}]`);
console.log((stt.words || []).map(w => `${w.word}[${w.start}-${w.end}]`).join(' '));
