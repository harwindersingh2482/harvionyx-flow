// Opt-in, on-device record of how one dictation was processed.
//
// Off by default. When the user turns it on in Diagnostics, each dictation is
// written as one JSON file holding the measured pauses, the provider's word
// times, the text after every stage and how long each stage took. Because it
// contains the dictated words it never leaves this folder: it is not part of
// the diagnostics export and only the newest few are kept.

const path = require('node:path');

const KEEP = 30;
const ID = /^[0-9]{13}-[a-z0-9]{6}$/;

function createDictationTrace({ directory, fs, keep = KEEP, random = () => Math.random() }) {
  let queue = Promise.resolve();

  async function names() {
    try { return (await fs.readdir(directory)).filter(name => name.endsWith('.json') && ID.test(name.slice(0, -5))).sort(); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  }

  function save(trace) {
    if (!trace || typeof trace !== 'object') return Promise.resolve(null);
    const run = queue.then(async () => {
      await fs.mkdir(directory, { recursive: true });
      const id = `${String(Date.now()).padStart(13, '0')}-${random().toString(36).slice(2, 8).padEnd(6, '0')}`;
      const body = JSON.stringify({ ...trace, id });
      if (body.length > 4 * 1024 * 1024) return null;
      await fs.writeFile(path.join(directory, `${id}.json`), body, 'utf8');
      const all = await names();
      for (const name of all.slice(0, Math.max(0, all.length - keep))) { try { await fs.unlink(path.join(directory, name)); } catch {} }
      return id;
    });
    queue = run.catch(() => undefined);
    return run;
  }

  async function get(id) {
    if (typeof id !== 'string' || !ID.test(id)) throw new Error('Invalid trace id');
    return JSON.parse(await fs.readFile(path.join(directory, `${id}.json`), 'utf8'));
  }

  // Newest first. Numbers and labels only; the text stays in the trace itself.
  async function list() {
    const result = [];
    for (const name of (await names()).reverse()) {
      try {
        const trace = JSON.parse(await fs.readFile(path.join(directory, name), 'utf8'));
        result.push({
          id: name.slice(0, -5), at: trace.at, seconds: trace.recording?.seconds ?? null, engine: trace.engine || '',
          pauses: trace.pause?.heard ?? 0, breaks: trace.pause?.breaks ?? 0, source: trace.pause?.source || '',
          editor: trace.editor?.outcome || '', totalMs: trace.timings?.total ?? null,
        });
      } catch {}
    }
    return result;
  }

  async function clear() {
    await queue.catch(() => undefined);
    let count = 0;
    for (const name of await names()) { try { await fs.unlink(path.join(directory, name)); count++; } catch {} }
    return { cleared: count };
  }

  return Object.freeze({ save, get, list, clear });
}

module.exports = { createDictationTrace };
