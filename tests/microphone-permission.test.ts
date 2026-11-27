import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { readMicrophonePermissionStatus } = require('../electron/microphone-permission.cjs') as {
  readMicrophonePermissionStatus: (preferences: { getMediaAccessStatus: (type: string) => string }) => string;
};

describe('microphone permission status', () => {
  it('queries Electron systemPreferences for microphone status', () => {
    const getMediaAccessStatus = vi.fn(() => 'granted');
    expect(readMicrophonePermissionStatus({ getMediaAccessStatus })).toBe('granted');
    expect(getMediaAccessStatus).toHaveBeenCalledOnce();
    expect(getMediaAccessStatus).toHaveBeenCalledWith('microphone');
  });

  it('reports an explicit error if Electron lacks the permission API', () => {
    expect(() => readMicrophonePermissionStatus({} as never)).toThrow(/permission status is unavailable/i);
  });
});
