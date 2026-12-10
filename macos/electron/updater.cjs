'use strict';
// Finds, downloads and verifies Syllorbit updates. Nothing is ever handed to the
// installer unless its name, size and SHA-256 were signed with the release key
// whose public half ships inside the app (electron/update-public.pem).
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { REPO, compareVersions } = require('./update-check.cjs');

const STABLE = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const PACKAGE = /^Syllorbit-\d+\.\d+\.\d+-(x64-Setup\.exe|mac-(arm64|x64)\.dmg)(\.part)?$/;
const MAX_PACKAGE = 4 * 1024 ** 3;
const IDLE_TIMEOUT = 60000;

function filename(version, platform, arch) {
  if (typeof version !== 'string' || !STABLE.test(version)) throw new Error('Invalid release version');
  if (platform === 'win32' && arch === 'x64') return `Syllorbit-${version}-x64-Setup.exe`;
  if (platform === 'darwin' && ['arm64', 'x64'].includes(arch)) return `Syllorbit-${version}-mac-${arch}.dmg`;
  throw new Error('Unsupported platform');
}

const payload = ({ name, size, sha256 }) => Buffer.from(JSON.stringify(['syllorbit-v1', name, size, sha256]));

/** Signs a package record. Only the release script calls this, with the private key. */
function proof(name, size, sha256, key) {
  const fields = { name, size, sha256 };
  return { ...fields, signature: crypto.sign(null, payload(fields), key).toString('base64') };
}

/** Throws unless `record` describes exactly `name` and was signed by `key`. */
function validate(record, name, key) {
  const trusted = record && typeof record === 'object' && key && key.asymmetricKeyType === 'ed25519'
    && record.name === name
    && Number.isSafeInteger(record.size) && record.size > 0 && record.size <= MAX_PACKAGE
    && typeof record.sha256 === 'string' && /^[a-f0-9]{64}$/.test(record.sha256)
    && typeof record.signature === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(record.signature)
    && crypto.verify(null, payload(record), key, Buffer.from(record.signature, 'base64'));
  if (!trusted) throw new Error('Untrusted update');
  return { name: record.name, size: record.size, sha256: record.sha256, signature: record.signature };
}

async function digest(file, hash = crypto.createHash('sha256')) {
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash;
}

async function verifyFile(file, record) {
  const stat = await fsp.lstat(file);
  if (!stat.isFile() || stat.size !== record.size || (await digest(file)).digest('hex') !== record.sha256) throw new Error('File verification failed');
}

/**
 * Downloads `url` to `file`, continuing a previous attempt when one was cut
 * short. The bytes only take the final name once they match the signed record.
 */
async function download({ file, url, record, fetcher = fetch, progress = () => {} }) {
  const part = `${file}.part`;
  let start = 0;
  try {
    const stat = await fsp.lstat(part);
    if (stat.isFile() && stat.size > 0 && stat.size < record.size) start = stat.size;
    else await fsp.rm(part, { recursive: true, force: true });
  } catch { /* Nothing to resume. */ }

  const abort = new AbortController();
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => abort.abort(new Error('Download stalled')), IDLE_TIMEOUT); };
  let discard = false;
  try {
    alive();
    const headers = { 'User-Agent': 'Syllorbit', ...(start ? { Range: `bytes=${start}-` } : {}) };
    const response = await fetcher(url, { signal: abort.signal, headers });
    const resumed = start > 0 && response.status === 206
      && response.headers.get('content-range') === `bytes ${start}-${record.size - 1}/${record.size}`;
    if (start && !resumed) {
      // The server sent something other than the rest of this file: start again.
      if (response.status === 206 || response.status === 416) { discard = true; throw new Error('Download unavailable'); }
      start = 0;
    }
    if (!response.ok || !response.body) throw new Error('Download unavailable');

    const hash = crypto.createHash('sha256');
    if (start) await digest(part, hash);
    let bytes = start, last = -1;
    const out = await fsp.open(part, start ? 'a' : 'w', 0o600);
    try {
      for await (const chunk of response.body) {
        alive();
        bytes += chunk.length;
        if (bytes > record.size) { discard = true; throw new Error('Oversized download'); }
        hash.update(chunk);
        await out.write(chunk);
        const percent = Math.floor(bytes * 100 / record.size);
        if (percent !== last) progress(last = percent);
      }
      await out.sync().catch(() => {});
    } finally { await out.close(); }
    if (bytes !== record.size) throw new Error('Download interrupted');
    if (hash.digest('hex') !== record.sha256) { discard = true; throw new Error('File verification failed'); }
    await fsp.rename(part, file);
  } catch (error) {
    if (discard) await fsp.rm(part, { force: true }).catch(() => {});
    throw error;
  } finally { clearTimeout(timer); }
}

async function json(fetcher, url, limit) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(30000), headers: { Accept: 'application/json', 'User-Agent': 'Syllorbit' } });
  if (!response.ok || !response.body) throw new Error('Release unavailable');
  let size = 0;
  const parts = [];
  for await (const chunk of response.body) {
    if ((size += chunk.length) > limit) throw new Error('Oversized metadata');
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

function createService({ folder, current, platform, arch, key, enabled, busy, settings, autoInstall = true, fetcher = fetch, changed = () => {}, log = () => {} }) {
  let state = { current, latest: current, available: false, notes: '', url: '', size: 0, stage: 'idle', error: '', mac: platform === 'darwin', autoInstall, ready: false };
  let pending = null;
  let ready = null;
  const cache = path.join(folder, 'pending.json');
  const emit = patch => { state = { ...state, ...patch }; changed(state); return state; };
  const releasePage = version => `https://github.com/${REPO}/releases/tag/v${version}`;

  /** Removes Syllorbit packages other than `keep`; anything else in the folder is left alone. */
  async function tidy(keep) {
    let names = [];
    try { names = await fsp.readdir(folder); } catch { return; }
    for (const name of names) {
      const stale = PACKAGE.test(name) ? name !== keep && name !== `${keep}.part` : name === 'pending.json' && !keep;
      if (stale) await fsp.rm(path.join(folder, name), { force: true }).catch(() => {});
    }
  }

  async function restore() {
    if (!enabled || !key || ready) return;
    try {
      const { latest, record, notes } = JSON.parse(await fsp.readFile(cache, 'utf8'));
      const name = filename(latest, platform, arch);
      if (compareVersions(latest, current) <= 0) return;
      const trusted = validate(record, name, key);
      const file = path.join(folder, name);
      await verifyFile(file, trusted);
      ready = { file, record: trusted, latest };
      emit({ latest, available: true, ready: true, stage: 'ready', progress: 100, size: trusted.size, url: releasePage(latest), notes: typeof notes === 'string' ? notes.slice(0, 4000) : '' });
    } catch { /* A missing or untrusted cache is never installed. */ }
  }

  async function run(manual) {
    emit({ stage: 'checking', error: '', progress: undefined });
    let error = 'Could not check for updates. Check your connection and try again.';
    try {
      const release = await json(fetcher, `https://api.github.com/repos/${REPO}/releases/latest`, 2 * 1024 * 1024);
      const tag = release?.tag_name;
      const latest = typeof tag === 'string' && tag.startsWith('v') ? tag.slice(1) : '';
      if (!STABLE.test(latest) || release.draft || release.prerelease) throw new Error('Invalid release');
      const available = compareVersions(latest, current) > 0;
      const notes = typeof release.body === 'string' ? release.body.slice(0, 4000) : '';
      if (ready && ready.latest !== latest) ready = null;
      emit({ latest, available, checked: Date.now(), ready: !!ready, notes, url: releasePage(latest) });
      if (!available) { ready = null; await tidy(null); return emit({ stage: 'current', ready: false }); }
      if (ready) return emit({ stage: 'ready', ready: true, progress: 100 });
      if (!enabled || !key) {
        error = 'This copy of Syllorbit cannot verify updates. Install the latest version from harvionyx.com/syllorbit/download.';
        throw new Error(error);
      }
      const name = filename(latest, platform, arch);
      const file = path.join(folder, name);
      const url = `https://github.com/${REPO}/releases/download/v${latest}/${name}`;
      error = 'This update is not available for your device yet. Try again later.';
      const record = validate(await json(fetcher, `${url}.json`, 4096), name, key);
      emit({ size: record.size });
      await fsp.mkdir(folder, { recursive: true, mode: 0o700 });
      await tidy(name);
      try { await verifyFile(file, record); } catch {
        await fsp.rm(file, { force: true }).catch(() => {});
        if (!manual && settings().autoDownload === false) return emit({ stage: 'available' });
        error = 'The download did not finish. Check your connection and free disk space, then retry. It continues from where it stopped.';
        emit({ stage: 'downloading', progress: 0 });
        await download({ file, url, record, fetcher, progress: progress => emit({ progress }) });
      }
      await fsp.writeFile(cache, JSON.stringify({ latest, record, notes }), { mode: 0o600 });
      ready = { file, record, latest };
      log('update.ready', 'info', { version: latest });
      return emit({ stage: 'ready', ready: true, progress: 100 });
    } catch (failure) {
      log('update.check_failed', 'warn', { message: String(failure?.message || failure).slice(0, 200) });
      return emit({ stage: 'error', error, ready: !!ready });
    }
  }

  return {
    status: () => state,
    restore() {
      if (!pending) pending = restore().finally(() => { pending = null; });
      return pending.then(() => state);
    },
    check(manual = false) {
      if (!pending) pending = run(manual).finally(() => { pending = null; });
      return pending.then(() => state);
    },
    /** Re-verifies the downloaded package and returns it, or throws when it must not be installed now. */
    async prepare() {
      const item = ready;
      if (!item || pending) throw new Error('Wait for the update to finish downloading.');
      if (busy()) throw new Error('Finish recording or processing before updating.');
      try { await verifyFile(item.file, item.record); } catch {
        ready = null;
        await fsp.rm(item.file, { force: true }).catch(() => {});
        emit({ ready: false, stage: 'error', error: 'The downloaded update changed on disk and was removed. Download it again.' });
        throw new Error('The downloaded update failed verification.');
      }
      if (item !== ready || pending) throw new Error('Wait for the update to finish downloading.');
      if (busy()) throw new Error('Finish recording or processing before updating.');
      return item;
    },
  };
}

module.exports = { filename, proof, validate, download, verifyFile, digest, createService, PACKAGE };
