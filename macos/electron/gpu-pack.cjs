// Optional "GPU pack": the NVIDIA cuBLAS and cuDNN libraries that let Whisper
// run on an NVIDIA graphics card. They are about 1 GB, so they are downloaded
// on request from PyPI (NVIDIA's official wheels), checked against PyPI's
// SHA-256, and unpacked into the app's data folder.
const path = require('node:path');
const crypto = require('node:crypto');

const PACKAGES = Object.freeze([
  { name: 'nvidia-cublas-cu12', major: 12, marker: /^cublas64_12\.dll$/i },
  { name: 'nvidia-cudnn-cu12', major: 9, marker: /^cudnn64_9\.dll$/i },
]);
const ALLOWED_HOSTS = new Set(['files.pythonhosted.org']);
const MAX_WHEEL_BYTES = 2 * 1024 * 1024 * 1024;

function versionKey(version) { return version.split('.').map(part => Number.parseInt(part, 10) || 0); }
function newer(a, b) { const x = versionKey(a), y = versionKey(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }

/** Picks the newest Windows x64 wheel of the wanted major version from PyPI's JSON. */
function pickWheel(metadata, major) {
  let best = null;
  for (const [version, files] of Object.entries(metadata?.releases || {})) {
    if (!/^\d+(\.\d+)*$/.test(version) || versionKey(version)[0] !== major || !Array.isArray(files)) continue;
    const file = files.find(item => item && !item.yanked && typeof item.filename === 'string' && item.filename.endsWith('win_amd64.whl'));
    if (!file || typeof file.url !== 'string' || !/^[0-9a-f]{64}$/.test(file.digests?.sha256 || '')) continue;
    let host = '';
    try { const parsed = new URL(file.url); if (parsed.protocol === 'https:') host = parsed.hostname; } catch { /* skip */ }
    if (!ALLOWED_HOSTS.has(host) || !(file.size > 0) || file.size > MAX_WHEEL_BYTES) continue;
    if (!best || newer(version, best.version)) best = { version, url: file.url, sha256: file.digests.sha256, size: file.size, filename: path.basename(file.filename) };
  }
  return best;
}

function createGpuPack({ dir, io, fetcher = fetch, run }) {
  let busy = false;

  async function status() {
    let names = [];
    try { names = await io.readdir(dir); } catch { /* not installed */ }
    const installed = PACKAGES.every(pack => names.some(name => pack.marker.test(name)));
    return { installed, dir, busy, files: names.filter(name => /\.dll$/i.test(name)).length };
  }

  async function download(wheel, target, onProgress) {
    const response = await fetcher(wheel.url, { signal: AbortSignal.timeout(60 * 60 * 1000) });
    if (!response.ok || !response.body) throw new Error(`GPU pack download failed (HTTP ${response.status})`);
    const hash = crypto.createHash('sha256');
    const handle = await io.open(target, 'w');
    let received = 0;
    try {
      for await (const chunk of response.body) {
        received += chunk.length;
        if (received > wheel.size) throw new Error('GPU pack download was larger than expected');
        hash.update(chunk); await handle.write(chunk); onProgress(received);
      }
    } finally { await handle.close(); }
    if (received !== wheel.size || hash.digest('hex') !== wheel.sha256) throw new Error('GPU pack download did not match its checksum and was discarded');
  }

  async function collectDlls(folder, out = []) {
    for (const entry of await io.readdir(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) await collectDlls(full, out);
      else if (/\.dll$/i.test(entry.name)) out.push(full);
    }
    return out;
  }

  async function install(onProgress = () => {}) {
    if (busy) throw new Error('The GPU pack is already downloading');
    busy = true;
    const work = path.join(dir, '.download');
    try {
      await io.rm(work, { recursive: true, force: true });
      await io.mkdir(work, { recursive: true });
      const wheels = [];
      for (const pack of PACKAGES) {
        onProgress({ stage: 'lookup', message: `Finding ${pack.name}…` });
        const response = await fetcher(`https://pypi.org/pypi/${pack.name}/json`, { signal: AbortSignal.timeout(20000) });
        if (!response.ok) throw new Error(`Could not look up ${pack.name} (HTTP ${response.status})`);
        const wheel = pickWheel(await response.json(), pack.major);
        if (!wheel) throw new Error(`No Windows download was found for ${pack.name}`);
        wheels.push({ ...wheel, pack });
      }
      const total = wheels.reduce((sum, wheel) => sum + wheel.size, 0);
      let done = 0;
      for (const wheel of wheels) {
        const file = path.join(work, wheel.filename);
        await download(wheel, file, received => onProgress({ stage: 'download', received: done + received, total, message: `Downloading ${wheel.pack.name} ${wheel.version}` }));
        done += wheel.size;
        onProgress({ stage: 'unpack', received: done, total, message: `Unpacking ${wheel.pack.name}…` });
        const unpacked = path.join(work, wheel.pack.name);
        await io.mkdir(unpacked, { recursive: true });
        // A wheel is a zip file; Windows' built-in tar reads zip archives.
        await run('tar', ['-xf', file, '-C', unpacked]);
        const dlls = await collectDlls(unpacked);
        if (!dlls.some(item => wheel.pack.marker.test(path.basename(item)))) throw new Error(`${wheel.pack.name} did not contain the expected library`);
        for (const dll of dlls) await io.copyFile(dll, path.join(dir, path.basename(dll)));
        await io.rm(file, { force: true });
        await io.rm(unpacked, { recursive: true, force: true });
      }
      onProgress({ stage: 'done', received: total, total, message: 'GPU pack installed' });
      return { ...(await status()), busy: false, versions: wheels.map(wheel => `${wheel.pack.name} ${wheel.version}`) };
    } finally {
      busy = false;
      await io.rm(work, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function remove() {
    if (busy) throw new Error('The GPU pack is downloading');
    await io.rm(dir, { recursive: true, force: true });
    return status();
  }

  return Object.freeze({ status, install, remove });
}

module.exports = { PACKAGES, pickWheel, createGpuPack };
