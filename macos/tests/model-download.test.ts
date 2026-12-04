import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { createModelDownloader } from '../electron/model-downloader.cjs';

function fakeChild() {
  const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; kill: ReturnType<typeof vi.fn> };
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.kill = vi.fn();
  return child;
}

describe('model download IPC worker', () => {
  it('validates model and job id before starting a process', async () => {
    const spawn = vi.fn();
    const downloader = createModelDownloader({ spawn, jobs: new Map(), script: 'worker.py', python: 'python', modelDir: 'models' });
    await expect(downloader.download({ sender: { send: vi.fn() }, args: { id: 'x', model: '../../bad' } })).rejects.toThrow('Invalid model download request');
    expect(spawn).not.toHaveBeenCalled();
  });

  it('sends progress and resolves a structured success response', async () => {
    const child = fakeChild(), sender = { send: vi.fn() }, jobs = new Map();
    const downloader = createModelDownloader({ spawn: vi.fn(() => child), jobs, script: 'worker.py', python: 'python', modelDir: 'models' });
    const result = downloader.download({ sender, args: { id: 'job-1', model: 'base' } });
    expect(jobs.get('job-1')).toBe(child);
    child.stderr.emit('data', Buffer.from('{"progress":"Downloading weights"}\n'));
    expect(sender.send).toHaveBeenCalledWith('transcription:progress', { id: 'job-1', message: 'Downloading weights' });
    child.stdout.emit('data', Buffer.from('{"downloaded":true,"model":"base","alreadyPresent":false}'));
    child.emit('close', 0);
    await expect(result).resolves.toEqual({ downloaded: true, model: 'base', alreadyPresent: false });
    expect(jobs.has('job-1')).toBe(false);
  });

  it('rejects failed worker and cleans job registration', async () => {
    const child = fakeChild(), jobs = new Map();
    const downloader = createModelDownloader({ spawn: vi.fn(() => child), jobs, script: 'worker.py', python: 'python', modelDir: 'models' });
    const result = downloader.download({ sender: { send: vi.fn() }, args: { id: 'job-2', model: 'tiny' } });
    child.stderr.emit('data', Buffer.from('network unavailable'));
    child.emit('close', 1);
    await expect(result).rejects.toThrow('network unavailable');
    expect(jobs.has('job-2')).toBe(false);
  });
});
