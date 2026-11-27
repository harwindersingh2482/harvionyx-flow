const path = require('node:path');

const PROVIDERS = new Set(['groq', 'nvidia', 'openai-compatible']);
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function validateEndpoint(value) {
  let url;
  try { url = new URL(value); }
  catch { throw new Error('Provider endpoint must be a valid HTTPS URL'); }
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password || url.search || url.hash) throw new Error('Provider endpoint must use HTTPS (HTTP is allowed only for localhost)');
  return url.toString().replace(/\/$/, '');
}

function createProviderVault(filePath, safeStorage, io) {
  let queue = Promise.resolve();

  async function read() {
    let raw;
    try { raw = await io.readFile(filePath, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    let rows;
    try { rows = JSON.parse(raw); }
    catch { throw new Error('Provider vault is corrupt; it was left unchanged'); }
    if (!Array.isArray(rows)) throw new Error('Provider vault has an invalid format');
    return rows.filter(row => row && ID.test(row.id) && typeof row.encryptedKey === 'string');
  }

  async function write(rows) {
    await io.mkdir(path.dirname(filePath), { recursive: true });
    const temp = `${filePath}.${process.pid}.tmp`;
    await io.writeFile(temp, JSON.stringify(rows), { encoding: 'utf8' });
    await io.rename(temp, filePath);
  }

  function mutate(action) {
    const result = queue.then(action);
    queue = result.catch(() => undefined);
    return result;
  }

  function metadata(row) {
    return { id: row.id, name: row.name, provider: row.provider, baseUrl: row.baseUrl, model: row.model };
  }

  return Object.freeze({
    async list() { return (await read()).map(metadata); },
    async getSecret(id) {
      if (typeof id !== 'string' || !ID.test(id)) throw new Error('Invalid provider id');
      const row = (await read()).find(item => item.id === id);
      if (!row) throw new Error('Provider was not found');
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable');
      return safeStorage.decryptString(Buffer.from(row.encryptedKey, 'base64'));
    },
    save(input) {
      return mutate(async () => {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable');
        if (!input || typeof input !== 'object' || typeof input.id !== 'string' || !ID.test(input.id)) throw new Error('Invalid provider id');
        if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 80) throw new Error('Invalid provider name');
        if (!PROVIDERS.has(input.provider)) throw new Error('Unsupported provider');
        if (typeof input.model !== 'string' || !input.model.trim() || input.model.trim().length > 128) throw new Error('Invalid provider model');
        if (typeof input.apiKey !== 'string' || !input.apiKey.trim() || input.apiKey.length > 4096) throw new Error('Invalid API key');
        const row = {
          id: input.id,
          name: input.name.trim(),
          provider: input.provider,
          baseUrl: validateEndpoint(input.baseUrl),
          model: input.model.trim(),
          encryptedKey: safeStorage.encryptString(input.apiKey.trim()).toString('base64'),
        };
        const rows = await read();
        await write([...rows.filter(item => item.id !== row.id), row]);
        return metadata(row);
      });
    },
    setModel(id, model) {
      if (typeof id !== 'string' || !ID.test(id) || typeof model !== 'string' || !model.trim() || model.trim().length > 128) return Promise.reject(new Error('Invalid provider model selection'));
      return mutate(async () => {
        const rows = await read();
        const index = rows.findIndex(item => item.id === id);
        if (index < 0) throw new Error('Provider was not found');
        rows[index] = { ...rows[index], model: model.trim() };
        await write(rows);
        return metadata(rows[index]);
      });
    },
    remove(id) {
      if (typeof id !== 'string' || !ID.test(id)) return Promise.resolve(false);
      return mutate(async () => {
        const rows = await read();
        const filtered = rows.filter(item => item.id !== id);
        if (filtered.length === rows.length) return false;
        await write(filtered);
        return true;
      });
    },
  });
}

module.exports = { createProviderVault, validateEndpoint };
