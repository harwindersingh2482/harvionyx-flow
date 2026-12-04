import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { resolveTranscriptionRuntime } = require('../electron/transcription-runtime.cjs') as {
  resolveTranscriptionRuntime: (options: Record<string, unknown>) => { command: string; prefixArgs: string[]; bundled: boolean };
};

describe('transcription worker runtime selection', () => {
  it('uses the bundled worker and no external Python command when packaged', () => {
    expect(resolveTranscriptionRuntime({ packaged: true, resourcesPath: 'C:/Program Files/Harvionyx/resources', projectRoot: 'project', python: 'python' })).toEqual({ command: path.join('C:/Program Files/Harvionyx/resources', 'whisper', 'HarvionyxWhisperWorker.exe'), prefixArgs: [], bundled: true });
  });

  it('uses the existing source worker and development Python only in development', () => {
    expect(resolveTranscriptionRuntime({ packaged: false, resourcesPath: 'resources', projectRoot: 'C:/flow', python: 'py -3' })).toEqual({ command: 'py -3', prefixArgs: [path.join('C:/flow', 'python', 'transcribe.py')], bundled: false });
  });
});
