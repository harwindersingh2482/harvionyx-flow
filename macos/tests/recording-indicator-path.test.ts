import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { resolveRecordingIndicatorPath } = require('../electron/recording-indicator-path.cjs') as {
  resolveRecordingIndicatorPath(moduleDir: string): string;
};

describe('recording indicator packaged asset path', () => {
  it('resolves the built overlay beside the Electron source in dev and app.asar layouts', () => {
    expect(resolveRecordingIndicatorPath(path.join('C:', 'flow', 'electron'))).toBe(path.resolve('C:/flow/dist/overlay.html'));
  });
});
