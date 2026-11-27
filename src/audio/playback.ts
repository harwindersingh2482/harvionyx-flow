export function releasePlayback(audio: Pick<HTMLAudioElement, 'pause' | 'removeAttribute' | 'load'> | null, url: string, revoke: (url: string) => void = URL.revokeObjectURL): void {
  if (audio) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  if (url) revoke(url);
}
