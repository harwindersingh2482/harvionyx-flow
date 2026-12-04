// Independent pause timeline: finds where the speaker was actually silent by
// measuring the recorded audio itself, so pause formatting does not depend on
// the timestamps of whichever speech provider transcribes it.
//
// Pure and deterministic: PCM samples in, silent stretches out. Nothing here
// stores or transmits audio.

export type Pause = { start: number; end: number };
export type PauseTimeline = {
  version: 1;
  duration: number;
  /** Silent stretches between speech, in seconds from the start of the recording. */
  pauses: Pause[];
  /** First and last moment of speech; null when no speech was found. */
  speech: Pause | null;
  noiseDb: number;
  speechDb: number;
  /** Coarse loudness envelope for the diagnostics timeline (numbers only, no audio). */
  levels?: { step: number; db: number[] };
};

const FRAME_SECONDS = 0.02;
/** Shortest silence worth reporting; shorter gaps are normal articulation. */
export const MIN_PAUSE_SECONDS = 0.25;
/** A burst shorter than this inside a silence is a click or breath, not a word. */
const MIN_SPEECH_SECONDS = 0.08;
const MAX_PAUSES = 400;

function percentile(sorted: Float32Array, fraction: number) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(fraction * (sorted.length - 1))))];
}

export function computePauseTimeline(samples: Float32Array, sampleRate: number): PauseTimeline {
  const frame = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  const count = Math.floor(samples.length / frame);
  const duration = samples.length / sampleRate;
  const empty: PauseTimeline = { version: 1, duration: round(duration), pauses: [], speech: null, noiseDb: -100, speechDb: -100 };
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || count < 5) return empty;
  const db = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (let j = i * frame, end = j + frame; j < end; j++) sum += samples[j] * samples[j];
    db[i] = 10 * Math.log10(sum / frame + 1e-10);
  }
  const sorted = Float32Array.from(db).sort();
  const noiseDb = percentile(sorted, 0.1);
  const speechDb = percentile(sorted, 0.95);
  // No usable contrast between loud and quiet frames: all noise or all silence.
  if (speechDb - noiseDb < 12 || speechDb < -60) return { ...empty, noiseDb: round(noiseDb), speechDb: round(speechDb) };
  // Speech must stand clear of the room noise, and quiet syllables up to
  // 30 dB below the loud ones still count as speech.
  const threshold = Math.max(noiseDb + 8, speechDb - 30);
  const active = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    // Light smoothing so a single quiet frame inside a word does not split it.
    const level = Math.max(db[i], ((db[i - 1] ?? db[i]) + db[i] + (db[i + 1] ?? db[i])) / 3);
    active[i] = level >= threshold ? 1 : 0;
  }
  const minSpeech = Math.round(MIN_SPEECH_SECONDS / FRAME_SECONDS);
  for (let i = 0; i < count;) {
    if (!active[i]) { i++; continue; }
    let end = i;
    while (end < count && active[end]) end++;
    if (end - i < minSpeech) {
      // Keep a short burst only when it is clearly as loud as speech.
      let peak = -200;
      for (let j = i; j < end; j++) peak = Math.max(peak, db[j]);
      if (peak < speechDb - 12) active.fill(0, i, end);
    }
    i = end;
  }
  let first = -1, last = -1;
  for (let i = 0; i < count; i++) if (active[i]) { if (first < 0) first = i; last = i; }
  if (first < 0) return { ...empty, noiseDb: round(noiseDb), speechDb: round(speechDb) };
  const pauses: Pause[] = [];
  const minPause = Math.round(MIN_PAUSE_SECONDS / FRAME_SECONDS);
  for (let i = first; i <= last;) {
    if (active[i]) { i++; continue; }
    let end = i;
    while (end <= last && !active[end]) end++;
    if (end - i >= minPause) pauses.push({ start: round(i * FRAME_SECONDS), end: round(end * FRAME_SECONDS) });
    i = end;
  }
  return {
    version: 1,
    duration: round(duration),
    pauses: pauses.length > MAX_PAUSES ? pauses.sort((a, b) => (b.end - b.start) - (a.end - a.start)).slice(0, MAX_PAUSES).sort((a, b) => a.start - b.start) : pauses,
    speech: { start: round(first * FRAME_SECONDS), end: round((last + 1) * FRAME_SECONDS) },
    noiseDb: round(noiseDb),
    speechDb: round(speechDb),
    levels: envelope(db),
  };
}

const MAX_LEVELS = 1200;
/** Loudest frame in each slice of the recording, at most MAX_LEVELS points. */
function envelope(db: Float32Array) {
  const per = Math.max(1, Math.ceil(db.length / MAX_LEVELS));
  const out: number[] = [];
  for (let i = 0; i < db.length; i += per) {
    let peak = -200;
    for (let j = i, end = Math.min(db.length, i + per); j < end; j++) peak = Math.max(peak, db[j]);
    out.push(Math.round(Math.max(-120, Math.min(0, peak))));
  }
  return { step: Math.round(per * FRAME_SECONDS * 1000) / 1000, db: out };
}

function round(value: number) { return Math.round(value * 100) / 100; }

export type SpeechChunk = { start: number; end: number; bytes: Uint8Array };
/** Longest piece sent to the speech provider; its recogniser reads 30 s at a time. */
export const MAX_CHUNK_SECONDS = 28;
const MIN_CHUNK_SECONDS = 12;

/** Where to cut a long recording: at the speaker's own pauses, so that no
 * piece is longer than the recogniser's window and no word is split. */
export function planChunkCuts(timeline: PauseTimeline, maxSeconds = MAX_CHUNK_SECONDS): number[] {
  const cuts: number[] = [];
  if (!timeline.speech || timeline.duration <= maxSeconds + 2) return cuts;
  let from = 0;
  while (timeline.duration - from > maxSeconds) {
    let best = -1, bestScore = -1;
    for (const pause of timeline.pauses) {
      const middle = (pause.start + pause.end) / 2;
      if (middle < from + MIN_CHUNK_SECONDS || middle > from + maxSeconds) continue;
      // A longer pause is a safer place to cut; between similar pauses the later one wins.
      const score = Math.min(pause.end - pause.start, 2) * (0.7 + 0.3 * (middle - from) / maxSeconds);
      if (score > bestScore) { bestScore = score; best = middle; }
    }
    from = best > 0 ? best : from + maxSeconds;
    cuts.push(round(from));
  }
  // A very short last piece is recognised badly; join it to the one before when that fits.
  if (cuts.length && timeline.duration - cuts[cuts.length - 1] < 3 && timeline.duration - (cuts[cuts.length - 2] ?? 0) <= maxSeconds + 2) cuts.pop();
  return cuts;
}

/** 16-bit mono WAV for one stretch of samples. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(out.buffer);
  const tag = (offset: number, text: string) => { for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) { const value = Math.max(-1, Math.min(1, samples[i])); view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true); }
  return out;
}

/** Cuts decoded audio into pieces at the planned pauses. Empty for a short recording. */
export function cutSpeechChunks(samples: Float32Array, sampleRate: number, timeline: PauseTimeline, maxSeconds = MAX_CHUNK_SECONDS): SpeechChunk[] {
  const cuts = planChunkCuts(timeline, maxSeconds);
  if (!cuts.length) return [];
  const edges = [0, ...cuts, samples.length / sampleRate];
  const chunks: SpeechChunk[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const a = Math.round(edges[i] * sampleRate), b = Math.min(samples.length, Math.round(edges[i + 1] * sampleRate));
    if (b - a < sampleRate * 0.2) continue;
    chunks.push({ start: round(a / sampleRate), end: round(b / sampleRate), bytes: encodeWav(samples.subarray(a, b), sampleRate) });
  }
  return chunks.length >= 2 ? chunks : [];
}

/** Decodes a finished recording, measures its pauses and, for a long one,
 * prepares pause-aligned pieces for cloud speech recognition. */
export async function analyseRecording(bytes: ArrayBuffer, options: { chunks?: boolean; maxSeconds?: number } = {}): Promise<{ timeline: PauseTimeline | null; chunks: SpeechChunk[] }> {
  try {
    const Offline = (globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
    if (!Offline || !bytes.byteLength) return { timeline: null, chunks: [] };
    const context = new Offline(1, 1, 16000);
    const audio = await context.decodeAudioData(bytes.slice(0));
    if (!audio.length || audio.duration > (options.maxSeconds ?? 1800)) return { timeline: null, chunks: [] };
    let samples = audio.getChannelData(0);
    if (audio.numberOfChannels > 1) {
      samples = Float32Array.from(samples);
      for (let channel = 1; channel < audio.numberOfChannels; channel++) {
        const data = audio.getChannelData(channel);
        for (let i = 0; i < samples.length; i++) samples[i] += data[i];
      }
      for (let i = 0; i < samples.length; i++) samples[i] /= audio.numberOfChannels;
    }
    const timeline = computePauseTimeline(samples, audio.sampleRate);
    let chunks: SpeechChunk[] = [];
    // Pieces are only worth their upload size at the usual 16 kHz decode rate.
    if (options.chunks && audio.sampleRate <= 24000) { try { chunks = cutSpeechChunks(samples, audio.sampleRate, timeline); } catch { chunks = []; } }
    return { timeline, chunks };
  } catch { return { timeline: null, chunks: [] }; }
}

/** Decodes a finished recording and measures its pauses. Returns null when the
 * audio cannot be decoded; dictation then falls back to provider timestamps. */
export async function pauseTimelineFromRecording(bytes: ArrayBuffer, maxSeconds = 1800): Promise<PauseTimeline | null> {
  try {
    const Offline = (globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
    if (!Offline || !bytes.byteLength) return null;
    const context = new Offline(1, 1, 16000);
    // decodeAudioData detaches its input, so decode a copy.
    const audio = await context.decodeAudioData(bytes.slice(0));
    if (!audio.length || audio.duration > maxSeconds) return null;
    let samples = audio.getChannelData(0);
    if (audio.numberOfChannels > 1) {
      samples = Float32Array.from(samples);
      for (let channel = 1; channel < audio.numberOfChannels; channel++) {
        const data = audio.getChannelData(channel);
        for (let i = 0; i < samples.length; i++) samples[i] += data[i];
      }
      for (let i = 0; i < samples.length; i++) samples[i] /= audio.numberOfChannels;
    }
    return computePauseTimeline(samples, audio.sampleRate);
  } catch { return null; }
}
