const path = require('node:path');

const PROVIDERS = new Set(['groq', 'nvidia', 'openai-compatible', 'ollama']);
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function validateEndpoint(value) {
  let url;
  try { url = new URL(value); }
  catch { throw new Error('Provider endpoint must be a valid HTTPS URL'); }
  const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password || url.search || url.hash) throw new Error('Provider endpoint must use HTTPS (HTTP is allowed only for localhost)');
  return url.toString().replace(/\/$/, '');
}

/** True for an AI server running on this PC (for example Ollama). */
function isLocalEndpoint(value) {
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(value).hostname); }
  catch { return false; }
}

/** How long to wait for a reply: models running on this PC are much slower to start. */
function providerTimeout(baseUrl, cloudMs, localMs) { return isLocalEndpoint(baseUrl) ? localMs : cloudMs; }

/** Turns a failed request into a message the user can act on. */
function describeProviderFailure(error, baseUrl) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return new Error(isLocalEndpoint(baseUrl) ? 'The local AI took too long to answer. Try a smaller model.' : 'The AI provider took too long to answer. Try again.');
  if (isLocalEndpoint(baseUrl)) return new Error('Could not reach the local AI on this PC. Start Ollama and try again.');
  return new Error('Could not reach the AI provider. Check your internet connection.');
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
        const baseUrl = validateEndpoint(input.baseUrl);
        // A model running on this PC needs no key; a placeholder keeps the stored format the same.
        const keyOptional = isLocalEndpoint(baseUrl);
        if (typeof input.apiKey !== 'string' || input.apiKey.length > 4096 || (!input.apiKey.trim() && !keyOptional)) throw new Error('Invalid API key');
        const row = {
          id: input.id,
          name: input.name.trim(),
          provider: input.provider,
          baseUrl,
          model: input.model.trim(),
          encryptedKey: safeStorage.encryptString(input.apiKey.trim() || 'local').toString('base64'),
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

module.exports = { createProviderVault, validateEndpoint, isLocalEndpoint, providerTimeout, describeProviderFailure };
