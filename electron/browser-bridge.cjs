// Local bridge for the Harvionyx Flow browser extension (right-click
// "Reply with Harvionyx Flow" and friends).
//
// The extension cannot hold the user's AI provider key, so it sends the
// selected text here and the desktop app writes the result. The server:
//   - listens on 127.0.0.1 only, never on the network;
//   - answers only requests that come from a browser extension (Origin
//     chrome-extension://...), so an ordinary web page cannot use it;
//   - requires the pairing code shown in Settings;
//   - only performs the fixed text actions listed below, plus read aloud.

const crypto = require('node:crypto');

const { createActionRunner, instructionFor, resolveProvider, SPEAK_KINDS } = require('./text-actions.cjs');

const BRIDGE_PORT = 47821;
const MAX_BODY_BYTES = 256 * 1024;
const KEEP_ALIVE_MS = 10000;

// The pairing code, kept in its own file in the app's data folder.
function createPairingStore({ file, io, randomBytes = crypto.randomBytes }) {
  let token = '';
  const fresh = () => randomBytes(18).toString('base64url');
  async function load() {
    if (token) return token;
    try {
      const saved = JSON.parse(await io.readFile(file, 'utf8'));
      if (saved && typeof saved.token === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(saved.token)) token = saved.token;
    } catch { token = ''; }
    if (!token) await renew();
    return token;
  }
  async function renew() {
    token = fresh();
    await io.writeFile(file, JSON.stringify({ token }), { encoding: 'utf8', mode: 0o600 });
    return token;
  }
  return Object.freeze({ get: load, renew });
}

function sameToken(given, expected) {
  const a = Buffer.from(String(given || '')), b = Buffer.from(String(expected || ''));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function createBrowserBridge({ http, pairing, settings, providers, rewrite, actions = null, speech = null, version = '', port = BRIDGE_PORT, host = '127.0.0.1', log = () => {}, keepAliveMs = KEEP_ALIVE_MS }) {
  let server = null;
  let listening = false;
  const runner = actions || createActionRunner({ settings, providers, rewrite });

  const fromExtension = request => /^(?:chrome|moz|safari-web)-extension:\/\/[a-z0-9-]+$/i.test(String(request.headers.origin || ''));
  const localHost = request => { const name = String(request.headers.host || '').toLowerCase(); return name === `127.0.0.1:${address().port}` || name === `localhost:${address().port}`; };
  const address = () => (server && server.address()) || { port };

  function send(response, status, body) {
    const data = JSON.stringify(body);
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(data), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(data);
  }

  function readBody(request) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      request.on('data', chunk => { size += chunk.length; if (size > MAX_BODY_BYTES) { reject(new Error('too-large')); request.destroy(); } else chunks.push(chunk); });
      request.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new Error('bad-json')); } });
      request.on('error', reject);
    });
  }

  async function handle(request, response) {
    // No CORS headers are ever sent, and only extension origins are served:
    // a web page can neither read answers nor get a request accepted.
    if (!localHost(request) || !fromExtension(request)) return send(response, 403, { ok: false, error: 'Not allowed' });
    const given = /^Bearer (.+)$/.exec(String(request.headers.authorization || ''));
    if (!given || !sameToken(given[1], await pairing.get())) return send(response, 401, { ok: false, error: 'The pairing code is missing or wrong' });
    const route = `${request.method} ${String(request.url || '').split('?')[0]}`;
    if (route === 'POST /v1/ping') return send(response, 200, { ok: true, app: 'Harvionyx Flow', version });
    const speaking = route === 'POST /v1/speak';
    if (route === 'POST /v1/menu') return send(response, 200, { ok: true, items: await runner.customItems() });
    if (route !== 'POST /v1/action' && route !== 'POST /v1/speech' && !speaking) return send(response, 404, { ok: false, error: 'Not found' });
    if ((speaking || route === 'POST /v1/speech') && !speech) return send(response, 404, { ok: false, error: 'Read aloud is not available' });
    let body;
    try { body = await readBody(request); } catch (error) { return send(response, error.message === 'too-large' ? 413 : 400, { ok: false, error: 'Invalid request' }); }
    if (route === 'POST /v1/speech') {
      // Player controls for what is being read aloud.
      if (!body || typeof body !== 'object' || !['stop', 'pause', 'resume', 'status', 'save'].includes(body.action)) return send(response, 400, { ok: false, error: 'Unknown action' });
      if (body.action === 'save') {
        try { const saved = await speech.save(); return send(response, 200, { ok: true, status: speech.status().status, saved: String(saved && saved.name || '') }); }
        catch (error) { return send(response, 200, { ok: false, error: String(error && error.message || 'Could not save the audio').slice(0, 300) }); }
      }
      if (body.action !== 'status') speech[body.action]();
      return send(response, 200, { ok: true, status: speech.status().status });
    }
    if (!body || typeof body !== 'object' || typeof body.kind !== 'string' || !(speaking ? SPEAK_KINDS.includes(body.kind) : await runner.known(body.kind))) return send(response, 400, { ok: false, error: 'Unknown action' });
    // The AI may take a while. Headers go out at once and a space is written
    // now and then, so the browser keeps the request (and the extension) alive.
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.write(' ');
    const beat = setInterval(() => { try { response.write(' '); } catch { /* closed */ } }, keepAliveMs);
    let answer;
    try {
      if (speaking) { const started = await speech.speak({ kind: body.kind, text: body.text, language: body.language }); answer = started && started.ok ? { ok: true, speaking: true, text: String(started.script || '') } : { ok: false, error: 'Stopped' }; }
      else answer = { ok: true, text: await runner.run({ kind: body.kind, text: body.text, gist: body.gist, language: body.language }) };
      log('bridge.action', 'info', { kind: body.kind });
    }
    catch (error) { answer = { ok: false, error: String(error && error.message || 'That did not work').slice(0, 300) }; log('bridge.action', 'warn', { kind: body.kind, failed: true }); }
    clearInterval(beat);
    response.end(JSON.stringify(answer));
  }

  return Object.freeze({
    start() {
      if (server) return Promise.resolve(listening);
      return new Promise(resolve => {
        server = http.createServer((request, response) => { void handle(request, response).catch(() => { try { send(response, 500, { ok: false, error: 'Internal error' }); } catch { response.destroy(); } }); });
        server.once('error', error => { log('bridge.start', 'warn', { code: String(error && error.code || 'error') }); listening = false; server = null; resolve(false); });
        server.listen(port, host, () => { listening = true; log('bridge.start', 'info', { port: address().port }); resolve(true); });
      });
    },
    stop() { if (server) { try { server.close(); } catch { /* already closed */ } } server = null; listening = false; },
    status: () => ({ listening, port: address().port }),
  });
}

module.exports = { createBrowserBridge, createPairingStore, instructionFor, resolveProvider, BRIDGE_PORT };
