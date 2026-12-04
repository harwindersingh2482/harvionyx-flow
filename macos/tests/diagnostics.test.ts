import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createDiagnosticsLog } = require('../electron/diagnostics-log.cjs') as {
  createDiagnosticsLog: (options: Record<string, unknown>) => { record: (event: string, level: string, details?: Record<string, unknown>) => Promise<void> };
};

describe('structured diagnostics log', () => {
  it('persists only allow-listed metadata and never transcript, key, or arbitrary message fields', async () => {
    const appendFile = vi.fn(async (..._args: [string,string,string]) => undefined), mkdir = vi.fn(async (..._args: [string,{recursive:boolean}]) => undefined);
    const logger = createDiagnosticsLog({ filePath: 'diagnostics/events.jsonl', fs: { appendFile, mkdir }, now: () => new Date('2026-11-19T10:00:00Z') });
    await logger.record('transcription.complete', 'info', { model: 'base', result: 'success', transcript: 'private words', apiKey: 'secret', message: 'raw error', recordingPath: 'C:/private/audio.wav', personalInstructions: 'private prompt', audio: Buffer.from('private') });
    const record = JSON.parse(appendFile.mock.calls[0]![1]);
    expect(record).toEqual({ timestamp: '2026-11-19T10:00:00.000Z', event: 'transcription.complete', level: 'info', details: { model: 'base', result: 'success' } });
  });

  it('rejects invalid event names and levels', async () => {
    const logger = createDiagnosticsLog({ filePath: 'x', fs: { appendFile: vi.fn(), mkdir: vi.fn() } });
    await expect(logger.record('../private', 'info')).rejects.toThrow(/event/i);
    await expect(logger.record('helper.failed', 'verbose')).rejects.toThrow(/level/i);
  });
});
