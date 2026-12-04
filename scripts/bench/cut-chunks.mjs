// Cuts recordings into the same pause-aligned pieces the app sends to the
// cloud speech provider, for use with cloud-stt.cjs --chunks=<outRoot>.
// Usage: node scripts/bench/cut-chunks.mjs <audioDir> <outRoot> [--ext=.webm]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { computePauseTimeline, cutSpeechChunks } from '../../src/audio/pause-timeline.ts';
const [audioDir, outRoot, ...rest] = process.argv.slice(2);
const ext = (rest.find(a => a.startsWith('--ext=')) || '--ext=.webm').slice(6);
for (const name of fs.readdirSync(audioDir).filter(file => file.endsWith(ext)).sort()) {
  const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', path.join(audioDir, name), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4));
  const timeline = computePauseTimeline(samples, 16000);
  const chunks = cutSpeechChunks(samples, 16000, timeline);
  const dir = path.join(outRoot, name.replace(/\.[^.]+$/, ''));
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  chunks.forEach((chunk, index) => fs.writeFileSync(path.join(dir, `c${String(index).padStart(2, '0')}.wav`), chunk.bytes));
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(chunks.map((chunk, index) => ({ start: chunk.start, end: chunk.end, file: `c${String(index).padStart(2, '0')}.wav` }))));
  fs.writeFileSync(path.join(dir, 'pauses.json'), JSON.stringify(timeline));
  console.log(name, timeline.duration, 's ->', chunks.length, 'pieces', chunks.map(chunk => (chunk.end - chunk.start).toFixed(1)).join(' '));
}
