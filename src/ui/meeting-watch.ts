// Watches a meeting recording for things worth telling the user: a microphone
// that sends nothing, a long silence (the meeting has probably ended), and
// the maximum length. Time is recorded seconds, so pauses do not count.

export type MeetingNotice = 'mic-silent' | 'quiet' | 'limit-soon' | 'limit';

export const MEETING_LIMIT_SECONDS = 4 * 60 * 60;

export type MeetingWatchInput = { seconds: number; mic: number; pc: number; rawMic: number; paused?: boolean };

export function createMeetingWatch(options: { limitSeconds?: number; warnBeforeSeconds?: number; quietSeconds?: number; micCheckSeconds?: number } = {}) {
  const limit = options.limitSeconds ?? MEETING_LIMIT_SECONDS;
  const warnBefore = options.warnBeforeSeconds ?? 10 * 60;
  const quietAfter = options.quietSeconds ?? 5 * 60;
  const micCheck = options.micCheckSeconds ?? 15;
  let micPeak = 0;
  let micChecked = false;
  let micSilent = false;
  let lastHeard: number | null = null;
  let quietTold = false;
  let soonTold = false;
  let limitTold = false;

  function tick(input: MeetingWatchInput): MeetingNotice[] {
    const out: MeetingNotice[] = [];
    if (input.paused || !Number.isFinite(input.seconds)) return out;
    const seconds = input.seconds;
    micPeak = Math.max(micPeak, input.rawMic || 0);
    // A muted or unplugged microphone sends exact silence; a live one in a
    // quiet room still carries a little noise.
    if (!micChecked && seconds >= micCheck) {
      micChecked = true;
      if (micPeak < 0.0002) { micSilent = true; out.push('mic-silent'); }
    }
    if (micSilent && (input.rawMic || 0) >= 0.002) micSilent = false;
    const heard = input.mic > 0.03 || input.pc > 0.03;
    if (lastHeard === null || heard) { lastHeard = seconds; if (heard) quietTold = false; }
    else if (!quietTold && seconds - lastHeard >= quietAfter) { quietTold = true; out.push('quiet'); }
    if (!limitTold && seconds >= limit) { limitTold = true; out.push('limit'); }
    else if (!soonTold && !limitTold && seconds >= limit - warnBefore) { soonTold = true; out.push('limit-soon'); }
    return out;
  }

  return { tick, isMicSilent: () => micSilent };
}
