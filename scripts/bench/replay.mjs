// Replays one saved recording through the real dictation pipeline, offline:
// the recogniser's saved answer (from cloud-stt.cjs) stands in for speech
// recognition, pauses are measured from the audio file, and the AI editor is
// off. Uses the user's own settings (read only).
// Usage: node scripts/bench/replay.mjs <audio.webm> <raw.json> [--stages] [--decisions]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { computePauseTimeline } from '../../src/audio/pause-timeline.ts';
const require = createRequire(import.meta.url);
const { createDictationPipeline } = require('../../electron/dictation-pipeline.cjs');
const [audio, rawFile, ...flags] = process.argv.slice(2);
const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', audio, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
const timeline = computePauseTimeline(new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4)), 16000);
const saved = JSON.parse(fs.readFileSync(rawFile, 'utf8'));
const stt = saved.result || saved;
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'harvionyx-flow', 'settings.json'), 'utf8'));
const preferences = { ...settings, aiProviderId: '', transcriptionEngine: 'local', dictationTrace: true, contextAwareness: false, snippets: [] };
let trace = null;
const pipeline = createDictationPipeline({ settings: { get: async () => preferences }, localTranscribe: async () => ({ ...stt, language: 'en' }), history: null, saveTrace: value => { trace = value; } });
const out = await pipeline.process({ id: 'replay', recordingPath: audio, model: 'replay', language: 'en', vocabulary: settings.vocabulary || [], pauses: timeline, durationSeconds: timeline.duration });
await new Promise(resolve => setTimeout(resolve, 20));
if (flags.includes('--stages') && trace) for (const stage of trace.stages) console.log(`\n##### ${stage.name}\n${stage.text}`);
if (flags.includes('--decisions') && trace) { const tokens = stt.text.trim().split(/\s+/); for (const d of trace.pause.decisions) console.log(`${d.start}-${d.end} ${d.action}: ${d.reason} [${tokens[d.word - 1] ?? ''} | ${tokens[d.word] ?? ''}]`); }
console.log('\n##### FINAL\n' + out.text);
if (out.warnings.length) console.log('\nwarnings:', out.warnings);
