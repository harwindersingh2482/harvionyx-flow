import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { createHistoryStore } = require('../electron/history-store.cjs');
const { pruneRecordings, applyRetention } = require('../electron/retention.cjs');

let dir: string;
const DAY = 86400000;
const now = new Date('2026-12-09T12:00:00Z').getTime();
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'syllorbit-retention-')); fs.mkdirSync(path.join(dir, 'recordings')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

function recording(name: string, ageDays: number) {
  const file = path.join(dir, 'recordings', name);
  fs.writeFileSync(file, 'audio');
  const when = new Date(now - ageDays * DAY);
  fs.utimesSync(file, when, when);
  return file;
}

describe('automatic deletion', () => {
  it('removes history older than the chosen period and keeps newer entries', async () => {
    const file = path.join(dir, 'history.json');
    fs.writeFileSync(file, JSON.stringify([
      { id: 'old', text: 'old', createdAt: new Date(now - 40 * DAY).toISOString() },
      { id: 'new', text: 'new', createdAt: new Date(now - 2 * DAY).toISOString() },
      { id: 'undated', text: 'undated' }]));
    const store = createHistoryStore(file, fs.promises);
    expect(await store.pruneOlderThan(new Date(now - 30 * DAY))).toBe(1);
    expect((await store.list()).map((row: { id: string }) => row.id).sort()).toEqual(['new', 'undated']);
    expect(await store.pruneOlderThan(new Date(now - 30 * DAY))).toBe(0);
    await expect(store.pruneOlderThan('yesterday')).rejects.toThrow(/date/i);
  });

  it('removes old recordings but never meeting audio, other files or anything outside the folder', async () => {
    recording('recording-old.webm', 40);
    recording('recording-new.webm', 1);
    const meeting = recording('meeting-old.webm', 40);
    recording('notes.txt', 40);
    fs.mkdirSync(path.join(dir, 'recordings', 'sub'));
    const removed = await pruneRecordings({ dir: path.join(dir, 'recordings'), olderThan: new Date(now - 30 * DAY), keep: [meeting], io: fs.promises });
    expect(removed).toBe(1);
    expect(fs.readdirSync(path.join(dir, 'recordings')).sort()).toEqual(['meeting-old.webm', 'notes.txt', 'recording-new.webm', 'sub']);
  });

  it('does nothing when the period is "keep forever" and reports what it removed otherwise', async () => {
    recording('recording-old.ogg', 10);
    const file = path.join(dir, 'history.json');
    fs.writeFileSync(file, JSON.stringify([{ id: 'old', text: 'old', createdAt: new Date(now - 10 * DAY).toISOString() }]));
    const deps = { history: createHistoryStore(file, fs.promises), recordingsDir: path.join(dir, 'recordings'), keepRecordings: async () => [], io: fs.promises, now: () => now };
    expect(await applyRetention({ ...deps, retentionDays: 0 })).toEqual({ history: 0, recordings: 0 });
    expect(await applyRetention({ ...deps, retentionDays: 7 })).toEqual({ history: 1, recordings: 1 });
  });
});
