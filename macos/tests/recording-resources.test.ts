import { describe, expect, it, vi } from 'vitest';
import { releaseRecordingResources } from '../src/audio/recording-resources';

describe('recording resource cleanup', () => {
  it('stops an active recorder and every media track', () => {
    const recorder = { state: 'recording', stop: vi.fn() };
    const tracks = [{ stop: vi.fn(), onended: vi.fn() }, { stop: vi.fn(), onended: vi.fn() }];
    releaseRecordingResources(recorder as never, { getTracks: () => tracks } as never);
    expect(recorder.stop).toHaveBeenCalledOnce();
    for (const track of tracks) { expect(track.stop).toHaveBeenCalledOnce(); expect(track.onended).toBeNull(); }
  });

  it('does not stop an already stopped recorder and still releases tracks if recorder shutdown errors', () => {
    const recorder = { state: 'inactive', stop: vi.fn(() => { throw new Error('already stopped'); }) };
    const track = { stop: vi.fn(), onended: vi.fn() };
    releaseRecordingResources(recorder as never, { getTracks: () => [track] } as never);
    expect(recorder.stop).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledOnce();
  });
});
