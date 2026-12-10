// Downloads a newer Syllorbit installer from this project's GitHub release and
// runs it. The file is only accepted when it comes from this project's release
// download address, has the size GitHub lists, and (when GitHub lists one)
// matches the SHA-256 digest of the release asset.
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { REPO, parseVersion } = require('./update-check.cjs');

const MAX_BYTES = 800 * 1024 * 1024;

/** The installer asset of a GitHub release record, or null when it has none we trust. */
function pickInstaller(release, repo = REPO) {
  const version = typeof release?.tag_name === 'string' && parseVersion(release.tag_name) ? release.tag_name.replace(/^v/, '') : '';
  if (!version || !Array.isArray(release.assets)) return null;
  const name = `Syllorbit-${version}-Setup.exe`;
  const prefix = `https://github.com/${repo}/releases/download/`;
  const asset = release.assets.find(item => item && item.name === name);
  if (!asset || typeof asset.browser_download_url !== 'string' || !asset.browser_download_url.startsWith(prefix)) return null;
  if (!Number.isSafeInteger(asset.size) || asset.size < 1024 * 1024 || asset.size > MAX_BYTES) return null;
  const digest = typeof asset.digest === 'string' && /^sha256:[0-9a-f]{64}$/i.test(asset.digest) ? asset.digest.slice(7).toLowerCase() : '';
  return { name, version, url: asset.browser_download_url, size: asset.size, sha256: digest };
}

function createUpdateInstaller({ folder, fetcher = fetch, onReady = () => {} }) {
  let ready = null, busy = null;
  async function download(asset) {
    if (!asset || !/^Syllorbit-\d+\.\d+\.\d+-Setup\.exe$/.test(asset.name)) throw new Error('No installer to download');
    if (ready?.version === asset.version) return ready;
    if (busy) return busy;
    busy = (async () => {
      await fsp.mkdir(folder, { recursive: true });
      for (const old of await fsp.readdir(folder)) if (old !== asset.name) await fsp.rm(path.join(folder, old), { force: true, recursive: true });
      const target = path.join(folder, asset.name), partial = `${target}.part`;
      const response = await fetcher(asset.url, { headers: { 'User-Agent': 'Syllorbit' }, signal: AbortSignal.timeout(30 * 60 * 1000) });
      if (!response.ok || !response.body) throw new Error(`Update download failed (HTTP ${response.status})`);
      const hash = crypto.createHash('sha256'); let bytes = 0;
      const out = fs.createWriteStream(partial);
      try {
        for await (const chunk of response.body) {
          bytes += chunk.length;
          if (bytes > asset.size) throw new Error('Update download is larger than expected');
          hash.update(chunk);
          if (!out.write(chunk)) await new Promise(resolve => out.once('drain', resolve));
        }
      } finally { await new Promise(resolve => out.end(resolve)); }
      const sha256 = hash.digest('hex');
      if (bytes !== asset.size || (asset.sha256 && sha256 !== asset.sha256)) { await fsp.rm(partial, { force: true }); throw new Error('Update download did not match the published file'); }
      await fsp.rename(partial, target);
      ready = { version: asset.version, path: target };
      onReady(ready.version);
      return ready;
    })().finally(() => { busy = null; });
    return busy;
  }
  return Object.freeze({ download, ready: () => ready });
}

module.exports = { pickInstaller, createUpdateInstaller };
