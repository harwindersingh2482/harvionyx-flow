// One-time, non-destructive move of user data from "Harvionyx Flow" to
// "Syllorbit". Runs synchronously before Electron touches the profile folder.
//
// Guarantees:
//  - the earlier folder is only ever read, never changed or deleted (it is the backup);
//  - everything is copied to a staging folder, verified, and only then published,
//    so an interrupted run leaves no half-migrated profile;
//  - running it again is harmless (a marker file records the completed version);
//  - data that already exists under the new name is never overwritten.
const nodeFs = require('node:fs');
const path = require('node:path');
const { BRAND } = require('./brand.cjs');

const MIGRATION_VERSION = 1;
const MARKER_FILE = 'migration.json';

// Files that prove a folder holds real app data (not just Chromium leftovers).
const DATA_FILES = Object.freeze(['settings.json', 'history.json', 'providers.json', 'meeting-notes.json', 'speech.json',
  'scratchpad.json', 'custom-actions.json', 'quick-menu.json', 'pause-profile.json', 'browser-extension.json']);
// Rebuildable caches, crash dumps and single-instance locks: never copied.
const SKIP = new Set(['cache', 'code cache', 'gpucache', 'dawncache', 'dawngraphitecache', 'dawnwebgpucache', 'graphitedawncache', 'grshadercache',
  'shadercache', 'crashpad', 'blob_storage', 'logs', 'lockfile', 'singletonlock', 'singletoncookie', 'singletonsocket', 'launch.log', MARKER_FILE]);
// Large, immutable downloads: hard-linked when possible so a migration does not
// need gigabytes of free space. A hard link is an independent name for the same
// bytes, so the earlier folder can later be deleted without affecting Syllorbit.
const LINKABLE = new Set(['models', 'voices', 'gpu-pack']);

function hasAppData(fs, dir) {
  return DATA_FILES.some(name => { try { return fs.statSync(path.join(dir, name)).isFile(); } catch { return false; } });
}

function readMarker(fs, dir) {
  try { const marker = JSON.parse(fs.readFileSync(path.join(dir, MARKER_FILE), 'utf8')); return marker && typeof marker === 'object' ? marker : null; }
  catch { return null; }
}

function copyTree(fs, from, to, stats, { link = false, top = false } = {}) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const lower = entry.name.toLowerCase();
    if (top && SKIP.has(lower)) continue;
    if (lower.endsWith('.tmp')) continue;
    const source = path.join(from, entry.name), target = path.join(to, entry.name);
    if (entry.isSymbolicLink()) continue; // never follow links out of the profile
    if (entry.isDirectory()) { copyTree(fs, source, target, stats, { link: link || (top && LINKABLE.has(lower)) }); continue; }
    if (!entry.isFile()) continue;
    let linked = false;
    if (link) { try { fs.linkSync(source, target); linked = true; } catch { linked = false; } }
    if (!linked) fs.copyFileSync(source, target);
    const expected = fs.statSync(source).size, actual = fs.statSync(target).size;
    if (expected !== actual) throw new Error(`Copy of ${path.relative(stats.root, source)} could not be verified (${actual} of ${expected} bytes)`);
    // Small files (settings, history, keys) are compared byte for byte.
    if (!linked && expected <= 8 * 1024 * 1024 && !fs.readFileSync(source).equals(fs.readFileSync(target))) {
      throw new Error(`Copy of ${path.relative(stats.root, source)} does not match the original`);
    }
    stats.files += 1; stats.bytes += expected; if (linked) stats.linked += 1;
  }
}

function publish(fs, staging, targetDir) {
  let targetExists = false;
  try { targetExists = fs.statSync(targetDir).isDirectory(); } catch { targetExists = false; }
  if (!targetExists) { fs.renameSync(staging, targetDir); return; }
  // The new folder exists but holds no app data: move entries in one by one,
  // marker last, never replacing anything that is already there.
  const names = fs.readdirSync(staging).filter(name => name !== MARKER_FILE);
  for (const name of names) {
    const destination = path.join(targetDir, name);
    if (fs.existsSync(destination)) continue;
    fs.renameSync(path.join(staging, name), destination);
  }
  fs.renameSync(path.join(staging, MARKER_FILE), path.join(targetDir, MARKER_FILE));
  fs.rmSync(staging, { recursive: true, force: true });
}

function migrateUserData({ appDataDir, targetDir, legacyDirs, fs = nodeFs, now = () => new Date() } = {}) {
  if (!appDataDir || !targetDir) throw new Error('Migration needs the application data folder and the new data folder');
  const staging = `${targetDir}.migrating`;
  const marker = readMarker(fs, targetDir);
  if (marker && marker.state === 'complete') return { status: 'already-migrated', target: targetDir, source: marker.from || '', marker };
  if (hasAppData(fs, targetDir)) return { status: 'target-has-data', target: targetDir, source: '' };

  const candidates = legacyDirs && legacyDirs.length ? legacyDirs : BRAND.legacyDataFolders.map(name => path.join(appDataDir, name));
  const source = candidates.find(dir => path.resolve(dir) !== path.resolve(targetDir) && hasAppData(fs, dir));
  if (!source) return { status: 'fresh', target: targetDir, source: '' };

  const stats = { root: source, files: 0, bytes: 0, linked: 0 };
  try {
    fs.rmSync(staging, { recursive: true, force: true }); // leftovers of an interrupted run
    copyTree(fs, source, staging, stats, { top: true });
    const record = { version: MIGRATION_VERSION, state: 'complete', from: source, fromProduct: BRAND.legacyProductName, existingUser: true,
      migratedAt: now().toISOString(), files: stats.files, bytes: stats.bytes, linkedFiles: stats.linked, originalKept: true };
    fs.writeFileSync(path.join(staging, MARKER_FILE), JSON.stringify(record, null, 2), 'utf8');
    publish(fs, staging, targetDir);
    return { status: 'migrated', target: targetDir, source, files: stats.files, bytes: stats.bytes, linkedFiles: stats.linked, marker: record };
  } catch (error) {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* retried on next launch */ }
    return { status: 'failed', target: targetDir, source, error: String(error && error.message || error).slice(0, 300) };
  }
}

module.exports = { migrateUserData, hasAppData, readMarker, MIGRATION_VERSION, MARKER_FILE, DATA_FILES };
