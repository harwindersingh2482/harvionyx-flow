export function createSilenceDetector(silenceMs: number, threshold = 0.012) {
  if (!Number.isFinite(silenceMs) || silenceMs <= 0) throw new Error('Silence duration must be positive');
  if (!Number.isFinite(threshold) || threshold < 0) throw new Error('Audio threshold must be non-negative');
  let lastSpeechAt: number | null = null;

  return Object.freeze({
    push(rms: number, now: number) {
      if (!Number.isFinite(rms) || rms < 0 || !Number.isFinite(now)) return false;
      if (rms >= threshold) {
        lastSpeechAt = now;
        return false;
      }
      return lastSpeechAt !== null && now - lastSpeechAt >= silenceMs;
    },
  });
}
