// Learns how long this speaker pauses, from numbers only.
//
// Two kinds of pause are remembered: those right after a finished sentence and
// those inside an unfinished one. No words, text or audio are stored; the file
// holds a few hundred pause lengths in seconds and can be deleted at any time.
//
// From these the app derives two personal thresholds:
//   sentence: the shortest pause after a full stop that means "next point".
//             A speaker's sentence pauses usually fall in two groups (running
//             on, and stopping to start a new point); the threshold is placed
//             in the gap between them when the gap is clear.
//   inside:   how long a pause in the middle of a sentence must be before it
//             is more than this speaker's normal thinking time.

const MAX_SAMPLES = 400;
const MIN_SAMPLES = 24;

function clamp(value, low, high) { return Math.min(high, Math.max(low, value)); }
const round = value => Math.round(value * 100) / 100;

function cleanList(list) {
  return Array.isArray(list) ? list.filter(n => Number.isFinite(n) && n >= 0.2 && n <= 10).map(round).slice(-MAX_SAMPLES) : [];
}

function percentile(sorted, fraction) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(fraction * (sorted.length - 1))))];
}

// Finds the widest relative gap between two groups of sentence pauses. Returns
// the point between the groups, or null when the pauses do not form two groups.
function splitPoint(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const edge = Math.max(4, Math.floor(sorted.length * 0.15));
  let best = null;
  for (let i = edge; i <= sorted.length - edge; i++) {
    const low = sorted[i - 1], high = sorted[i];
    const ratio = high / low;
    if (ratio >= 1.25 && (!best || ratio > best.ratio)) best = { ratio, point: Math.sqrt(low * high) };
  }
  return best ? best.point : null;
}

// Personal thresholds for a chosen pause length, or {} when too little is known.
function thresholdsFrom(profile, pauseSeconds) {
  const limit = Number.isFinite(pauseSeconds) && pauseSeconds > 0 ? pauseSeconds : 1.1;
  const sentence = cleanList(profile && profile.sentence);
  const inside = cleanList(profile && profile.inside);
  const result = {};
  if (sentence.length >= MIN_SAMPLES) {
    const point = splitPoint(sentence);
    if (point !== null) result.sentenceThreshold = round(clamp(point, 0.35, limit));
  }
  if (inside.length >= MIN_SAMPLES) {
    const usual = percentile(inside.slice().sort((a, b) => a - b), 0.9);
    result.insideThreshold = round(clamp(usual * 1.15, limit, limit * 2));
  }
  return result;
}

function createPauseProfile({ filePath, fs }) {
  let cache = null;
  let queue = Promise.resolve();

  async function load() {
    if (cache) return cache;
    try {
      const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
      cache = { version: 1, sentence: cleanList(parsed.sentence), inside: cleanList(parsed.inside) };
    } catch { cache = { version: 1, sentence: [], inside: [] }; }
    return cache;
  }

  return Object.freeze({
    async thresholds(pauseSeconds) { return thresholdsFrom(await load(), pauseSeconds); },
    async summary() { const profile = await load(); return { sentence: profile.sentence.length, inside: profile.inside.length, ready: profile.sentence.length >= MIN_SAMPLES }; },
    // decisions: the per-pause notes from pauseLayout.
    record(decisions) {
      const add = (Array.isArray(decisions) ? decisions : []).filter(note => note && (note.kind === 'sentence' || note.kind === 'inside') && Number.isFinite(note.seconds) && !note.estimated);
      if (!add.length) return Promise.resolve();
      const run = queue.then(async () => {
        const profile = await load();
        for (const note of add) profile[note.kind].push(round(note.seconds));
        profile.sentence = cleanList(profile.sentence);
        profile.inside = cleanList(profile.inside);
        await fs.mkdir(require('node:path').dirname(filePath), { recursive: true });
        await fs.writeFile(filePath, JSON.stringify(profile), 'utf8');
      });
      queue = run.catch(() => undefined);
      return run;
    },
    async clear() { cache = { version: 1, sentence: [], inside: [] }; try { await fs.unlink(filePath); } catch {} },
  });
}

module.exports = { createPauseProfile, thresholdsFrom, splitPoint, MIN_SAMPLES };
