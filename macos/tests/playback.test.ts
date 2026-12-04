import { describe, expect, it, vi } from 'vitest';
import { releasePlayback } from '../src/audio/playback';

describe('releasePlayback', () => {
  it('pauses and detaches the audio source before revoking its object URL', () => {
    const events: string[] = [];
    const audio = {
      pause: vi.fn(() => events.push('pause')),
      removeAttribute: vi.fn((name: string) => events.push(`remove:${name}`)),
      load: vi.fn(() => events.push('load')),
    };
    releasePlayback(audio, 'blob:test', url => events.push(`revoke:${url}`));
    expect(events).toEqual(['pause', 'remove:src', 'load', 'revoke:blob:test']);
  });

  it('handles absent playback resources', () => {
    expect(() => releasePlayback(null, '', vi.fn())).not.toThrow();
  });
});
