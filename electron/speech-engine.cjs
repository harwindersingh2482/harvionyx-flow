// Main-process side of the voice worker: starts it when first needed, sends
// it text and gets audio back.

function createSpeechEngine({ spawn, exists, cacheDir, modelFile, onProgress = () => {} }) {
  let child = null;
  let nextId = 1;
  let loading = null;
  let loaded = false;
  let percent = 0;
  const pending = new Map();

  function start() {
    if (child) return child;
    const mine = spawn();
    child = mine;
    mine.onMessage(message => {
      if (!message || typeof message !== 'object' || child !== mine) return;
      if (message.type === 'progress') { percent = Math.max(0, Math.min(100, Number(message.percent) || 0)); try { onProgress(percent); } catch { /* listener only */ } return; }
      const waiting = pending.get(message.id);
      if (!waiting) return;
      pending.delete(message.id);
      if (message.type === 'done') waiting.resolve(message);
      else waiting.reject(new Error(typeof message.message === 'string' ? message.message : 'The voice engine failed.'));
    });
    mine.onExit(() => {
      if (child !== mine) return;
      child = null; loaded = false; loading = null;
      for (const waiting of pending.values()) waiting.reject(new Error('The voice engine stopped. Try again.'));
      pending.clear();
    });
    return mine;
  }

  function call(type, payload) {
    const target = start();
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      try { target.post({ type, id, cacheDir, ...payload }); } catch { pending.delete(id); reject(new Error('The voice engine could not start.')); }
    });
  }

  function load() {
    if (loaded) return Promise.resolve(true);
    if (!loading) loading = call('load', {}).then(() => { loaded = true; percent = 100; return true; }, error => { loading = null; throw error; });
    return loading;
  }

  return Object.freeze({
    load,
    async synthesize(text, voice, speed, language = 'en') {
      await load();
      const result = await call('speak', { text, voice, speed, language });
      const samples = result.samples instanceof Float32Array ? result.samples : new Float32Array(result.samples || []);
      if (!samples.length) throw new Error('That text could not be spoken.');
      return { samples, sampleRate: Number(result.sampleRate) || 24000 };
    },
    status: () => ({ downloaded: Boolean(exists(modelFile)), loading: Boolean(loading) && !loaded, loaded, percent }),
    dispose() { const old = child; child = null; loaded = false; loading = null; for (const waiting of pending.values()) waiting.reject(new Error('The voice engine stopped.')); pending.clear(); try { old?.kill(); } catch { /* already gone */ } },
  });
}

module.exports = { createSpeechEngine };
