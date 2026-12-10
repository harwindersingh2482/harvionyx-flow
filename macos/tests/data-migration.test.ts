import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { migrateUserData, MIGRATION_VERSION, MARKER_FILE } = require('../electron/data-migration.cjs');

let appData: string;
const legacy = () => path.join(appData, 'harvionyx-flow');
const target = () => path.join(appData, 'Syllorbit');

function seedLegacy(root = legacy()) {
  fs.mkdirSync(path.join(root, 'models', 'small'), { recursive: true });
  fs.mkdirSync(path.join(root, 'recordings'), { recursive: true });
  fs.mkdirSync(path.join(root, 'Cache', 'Cache_Data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'settings.json'), JSON.stringify({ shortcut: 'CapsLock', vocabulary: ['Harvionyx'] }));
  fs.writeFileSync(path.join(root, 'history.json'), JSON.stringify([{ id: 'a', text: 'hello' }]));
  fs.writeFileSync(path.join(root, 'providers.json'), JSON.stringify([{ id: 'p', encryptedKey: 'AAAA' }]));
  fs.writeFileSync(path.join(root, 'Local State'), '{"os_crypt":{"encrypted_key":"abc"}}');
  fs.writeFileSync(path.join(root, 'models', 'small', 'model.bin'), Buffer.alloc(4096, 7));
  fs.writeFileSync(path.join(root, 'recordings', 'recording-1.webm'), Buffer.from('audio'));
  fs.writeFileSync(path.join(root, 'Cache', 'Cache_Data', 'junk'), 'junk');
  fs.writeFileSync(path.join(root, 'lockfile'), '');
}

beforeEach(() => { appData = fs.mkdtempSync(path.join(os.tmpdir(), 'syllorbit-migrate-')); });
afterEach(() => { fs.rmSync(appData, { recursive: true, force: true }); });

describe('user data migration from Harvionyx Flow', () => {
  it('reports a fresh install when there is no earlier data and creates nothing', () => {
    const result = migrateUserData({ appDataDir: appData, targetDir: target() });
    expect(result.status).toBe('fresh');
    expect(fs.existsSync(target())).toBe(false);
  });

  it('copies data, keys and models, skips caches and leaves the original untouched', () => {
    seedLegacy();
    const before = fs.readdirSync(legacy()).sort();
    const result = migrateUserData({ appDataDir: appData, targetDir: target() });
    expect(result.status).toBe('migrated');
    expect(result.source).toBe(legacy());
    for (const name of ['settings.json', 'history.json', 'providers.json', 'Local State']) {
      expect(fs.readFileSync(path.join(target(), name), 'utf8')).toBe(fs.readFileSync(path.join(legacy(), name), 'utf8'));
    }
    expect(fs.readFileSync(path.join(target(), 'models', 'small', 'model.bin')).equals(Buffer.alloc(4096, 7))).toBe(true);
    expect(fs.readFileSync(path.join(target(), 'recordings', 'recording-1.webm'), 'utf8')).toBe('audio');
    expect(fs.existsSync(path.join(target(), 'Cache'))).toBe(false);
    expect(fs.existsSync(path.join(target(), 'lockfile'))).toBe(false);
    expect(fs.readdirSync(legacy()).sort()).toEqual(before);
    const marker = JSON.parse(fs.readFileSync(path.join(target(), MARKER_FILE), 'utf8'));
    expect(marker).toMatchObject({ version: MIGRATION_VERSION, state: 'complete', from: legacy(), existingUser: true });
    expect(marker.files).toBeGreaterThanOrEqual(6);
    expect(fs.readdirSync(appData).filter(name => name.includes('.migrating'))).toEqual([]);
  });

  it('is idempotent: a second run changes nothing, even if the old data changed', () => {
    seedLegacy();
    migrateUserData({ appDataDir: appData, targetDir: target() });
    fs.writeFileSync(path.join(target(), 'settings.json'), '{"shortcut":"F9"}');
    fs.writeFileSync(path.join(legacy(), 'settings.json'), '{"shortcut":"old"}');
    const again = migrateUserData({ appDataDir: appData, targetDir: target() });
    expect(again.status).toBe('already-migrated');
    expect(fs.readFileSync(path.join(target(), 'settings.json'), 'utf8')).toBe('{"shortcut":"F9"}');
  });

  it('never overwrites data that already exists under the new name', () => {
    seedLegacy();
    fs.mkdirSync(target(), { recursive: true });
    fs.writeFileSync(path.join(target(), 'settings.json'), '{"shortcut":"F8"}');
    const result = migrateUserData({ appDataDir: appData, targetDir: target() });
    expect(result.status).toBe('target-has-data');
    expect(fs.readFileSync(path.join(target(), 'settings.json'), 'utf8')).toBe('{"shortcut":"F8"}');
    expect(fs.existsSync(path.join(target(), 'history.json'))).toBe(false);
  });

  it('fills an empty folder that already exists under the new name', () => {
    seedLegacy();
    fs.mkdirSync(path.join(target(), 'GPUCache'), { recursive: true });
    const result = migrateUserData({ appDataDir: appData, targetDir: target() });
    expect(result.status).toBe('migrated');
    expect(fs.existsSync(path.join(target(), 'history.json'))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(target(), MARKER_FILE), 'utf8')).state).toBe('complete');
  });

  it('recovers from an interrupted copy by starting the staging copy again', () => {
    seedLegacy();
    const staging = `${target()}.migrating`;
    fs.mkdirSync(staging, { recursive: true });
    fs.writeFileSync(path.join(staging, 'settings.json'), '{"half":');
    const result = migrateUserData({ appDataDir: appData, targetDir: target() });
    expect(result.status).toBe('migrated');
    expect(JSON.parse(fs.readFileSync(path.join(target(), 'settings.json'), 'utf8')).shortcut).toBe('CapsLock');
    expect(fs.existsSync(staging)).toBe(false);
  });

  it('fails safely when a copy cannot be verified: nothing is published and the original is kept', () => {
    seedLegacy();
    const broken = { ...fs, copyFileSync(from: string, to: string) { fs.writeFileSync(to, from.endsWith('history.json') ? 'truncated' : fs.readFileSync(from)); } };
    const result = migrateUserData({ appDataDir: appData, targetDir: target(), fs: broken });
    expect(result.status).toBe('failed');
    expect(result.error).toMatch(/history\.json/);
    expect(result.source).toBe(legacy());
    expect(fs.existsSync(target())).toBe(false);
    expect(fs.existsSync(path.join(legacy(), 'history.json'))).toBe(true);
    expect(migrateUserData({ appDataDir: appData, targetDir: target() }).status).toBe('migrated');
  });

  it('also finds data saved under the display name and ignores folders without app data', () => {
    fs.mkdirSync(legacy(), { recursive: true });
    fs.writeFileSync(path.join(legacy(), 'Preferences'), '{}');
    seedLegacy(path.join(appData, 'Harvionyx Flow'));
    const result = migrateUserData({ appDataDir: appData, targetDir: target() });
    expect(result.status).toBe('migrated');
    expect(result.source).toBe(path.join(appData, 'Harvionyx Flow'));
  });

  it('accepts an explicit earlier-data folder (used by upgrade tests)', () => {
    const custom = path.join(appData, 'somewhere', 'old');
    seedLegacy(custom);
    const result = migrateUserData({ appDataDir: appData, targetDir: target(), legacyDirs: [custom] });
    expect(result.status).toBe('migrated');
    expect(result.source).toBe(custom);
  });
});
