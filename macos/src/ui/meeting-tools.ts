// Small, pure helpers for the meeting notes page, kept apart so they can be tested.

export type EnergySample = { t: number; mic: number; pc: number };
export type Segment = { start: number; end: number; text: string; speaker?: 'You' | 'Others' };

/**
 * Guesses who spoke each segment from the loudness of the two inputs while it
 * was recorded: the microphone is "You", the PC audio is everyone else. When
 * neither side clearly dominates, the previous speaker is kept.
 */
export function labelSpeakers(segments: Segment[], timeline: EnergySample[], ratio = 1.4): Segment[] {
  if (!timeline.length || !timeline.some(sample => sample.pc > 0.02)) return segments;
  let previous: Segment['speaker'];
  let cursor = 0;
  return segments.map(segment => {
    while (cursor < timeline.length && timeline[cursor].t < segment.start) cursor++;
    let mic = 0, pc = 0, count = 0;
    for (let index = cursor; index < timeline.length && timeline[index].t <= Math.max(segment.end, segment.start + 0.4); index++) { mic += timeline[index].mic; pc += timeline[index].pc; count++; }
    let speaker = previous;
    if (count) {
      mic /= count; pc /= count;
      if (mic > 0.02 && mic > pc * ratio) speaker = 'You';
      else if (pc > 0.02 && pc > mic * ratio) speaker = 'Others';
    }
    previous = speaker;
    return speaker ? { ...segment, speaker } : segment;
  });
}

/** Reads "[mm:ss]" or "[h:mm:ss]" into seconds. */
export function parseStamp(value: string): number | null {
  const match = /^\[?(?:(\d+):)?(\d{1,2}):(\d{2})\]?$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

/** Splits a transcript line into its timestamp, speaker label and text. */
export function parseTranscriptLine(line: string): { seconds: number | null; stamp: string; speaker: string; text: string } {
  const match = /^\[((?:\d+:)?\d{1,2}:\d{2})\]\s*(?:(You|Others):\s*)?(.*)$/.exec(line);
  if (!match) return { seconds: null, stamp: '', speaker: '', text: line };
  return { seconds: parseStamp(match[1]), stamp: match[1], speaker: match[2] || '', text: match[3] };
}

/** The live preview favours a small, fast model; the final pass uses the chosen one. */
export function pickLiveModel(downloaded: string[], chosen: string): string {
  for (const id of ['base', 'tiny', 'small']) if (downloaded.includes(id)) return id;
  return downloaded.includes(chosen) ? chosen : '';
}

export function stampOf(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60).toString().padStart(2, '0');
  const secs = (total % 60).toString().padStart(2, '0');
  return hours ? `${hours}:${minutes}:${secs}` : `${minutes}:${secs}`;
}

export function audioMimeFor(path: string) {
  const ext = path.toLowerCase().split('.').pop() || '';
  return ({ webm: 'audio/webm', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', mp4: 'video/mp4', mov: 'video/quicktime', mkv: 'video/webm' } as Record<string, string>)[ext] || 'audio/webm';
}

export const TEMPLATE_OPTIONS: { id: MeetingTemplate; label: string }[] = [
  { id: 'general', label: 'General meeting' },
  { id: 'one-on-one', label: '1-on-1' },
  { id: 'standup', label: 'Standup' },
  { id: 'sales', label: 'Sales / customer call' },
  { id: 'interview', label: 'Interview' },
  { id: 'lecture', label: 'Lecture / class' },
];

export const TRANSLATE_LANGUAGES = ['English', 'Hindi', 'Punjabi', 'Urdu', 'Spanish', 'French', 'German', 'Portuguese', 'Arabic', 'Chinese', 'Japanese', 'Korean', 'Italian', 'Russian', 'Bengali', 'Tamil', 'Telugu', 'Marathi', 'Gujarati'];
