// Saves spoken audio (read aloud or a podcast) as an MP3 file.

const path = require('node:path');

// parts: [{ samples: Float32Array, gap: seconds of silence after it }]
async function encodeMp3(parts, sampleRate = 24000, { bitrate = 64, load = () => import('@breezystack/lamejs') } = {}) {
  const { Mp3Encoder } = await load();
  const encoder = new Mp3Encoder(1, sampleRate, bitrate);
  const out = [];
  const block = 1152;
  const feed = pcm => { for (let at = 0; at < pcm.length; at += block) { const data = encoder.encodeBuffer(pcm.subarray(at, at + block)); if (data.length) out.push(Buffer.from(data)); } };
  for (const part of parts) {
    const source = part.samples;
    const pcm = new Int16Array(source.length);
    for (let index = 0; index < source.length; index += 1) { const value = Math.max(-1, Math.min(1, source[index])); pcm[index] = value < 0 ? value * 32768 : value * 32767; }
    feed(pcm);
    const silence = Math.round(Math.max(0, Number(part.gap) || 0) * sampleRate);
    if (silence) feed(new Int16Array(silence));
  }
  const tail = encoder.flush();
  if (tail.length) out.push(Buffer.from(tail));
  return Buffer.concat(out);
}

const stamp = date => { const two = value => String(value).padStart(2, '0'); return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}.${two(date.getMinutes())}.${two(date.getSeconds())}`; };

function createAudioSaver({ folder, io, now = () => new Date(), encode = encodeMp3 }) {
  return async function save(parts, sampleRate, kind) {
    if (!Array.isArray(parts) || !parts.length) throw new Error('There is nothing to save yet. Play something first.');
    const data = await encode(parts, sampleRate);
    await io.mkdir(folder, { recursive: true });
    const name = `${kind === 'read' ? 'Read aloud' : 'Podcast'} ${stamp(now())}.mp3`;
    const file = path.join(folder, name);
    await io.writeFile(file, data);
    return { file, name };
  };
}

module.exports = { encodeMp3, createAudioSaver };
