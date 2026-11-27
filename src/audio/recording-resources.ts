export function releaseRecordingResources(
  recorder: Pick<MediaRecorder, 'state' | 'stop'> | null,
  stream: Pick<MediaStream, 'getTracks'> | null,
): void {
  if (recorder && recorder.state !== 'inactive') {
    try { recorder.stop(); } catch { /* A stopped or interrupted recorder still requires track cleanup. */ }
  }
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.onended = null;
    try { track.stop(); } catch { /* Continue releasing remaining tracks. */ }
  }
}
