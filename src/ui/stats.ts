// Usage statistics for the Dictate home screen, computed from local history.

export type StatsEntry = { createdAt: string; text: string; durationSeconds?: number; wordCount?: number; purpose?: 'dictation' | 'command' | 'transform' };

export type DictationStats = { words: number; dictations: number; wordsPerMinute: number | null; streakDays: number; minutesSaved: number };

// Average adult typing speed used to estimate time saved versus typing.
const TYPING_WPM = 40;

function wordsIn(entry: StatsEntry) {
  if (typeof entry.wordCount === 'number' && Number.isFinite(entry.wordCount) && entry.wordCount >= 0) return entry.wordCount;
  return entry.text.trim() ? entry.text.trim().split(/\s+/).length : 0;
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function computeStats(entries: StatsEntry[], now = new Date()): DictationStats {
  let words = 0;
  let timedWords = 0;
  let timedSeconds = 0;
  const days = new Set<string>();
  for (const entry of entries) {
    const count = wordsIn(entry);
    words += count;
    const duration = entry.durationSeconds;
    if (typeof duration === 'number' && Number.isFinite(duration) && duration >= 1) { timedWords += count; timedSeconds += duration; }
    const created = new Date(entry.createdAt);
    if (Number.isFinite(created.getTime())) days.add(dayKey(created));
  }
  // A streak counts consecutive days ending today, or yesterday when the
  // user has not dictated yet today.
  let streakDays = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(dayKey(cursor))) { streakDays++; cursor.setDate(cursor.getDate() - 1); }
  const wordsPerMinute = timedSeconds >= 5 ? Math.round(timedWords / (timedSeconds / 60)) : null;
  const minutesSaved = Math.max(0, Math.round(timedWords / TYPING_WPM - timedSeconds / 60));
  return { words, dictations: entries.length, wordsPerMinute, streakDays, minutesSaved };
}
