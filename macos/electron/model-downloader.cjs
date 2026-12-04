const { LOCAL_MODELS: ALLOWED_MODELS } = require('./local-models.cjs');

function createModelDownloader({ spawn, jobs, script, python, workerRuntime, modelDir }) {
  async function download({ sender, args }) {
    if (!args || typeof args.id !== 'string' || !args.id || args.id.length > 100 || !ALLOWED_MODELS.has(args.model)) {
      throw new Error('Invalid model download request');
    }
    if (jobs.has(args.id)) throw new Error('A job with this id is already active');
    return new Promise((resolve, reject) => {
      const runtime = workerRuntime || { command: python, prefixArgs: [script] };
      const child = spawn(runtime.command, [...runtime.prefixArgs, '--download', args.model], {
        windowsHide: true,
        env: { ...process.env, HARVIONYX_MODEL_DIR: modelDir },
      });
      jobs.set(args.id, child);
      let out = '', stderr = '', pending = '';
      function toBytes(value, unit) {
        const power = { B: 0, KB: 1, MB: 2, GB: 3, TB: 4, K: 1, M: 2, G: 3, T: 4 }[unit.toUpperCase().replace('IB', 'B')];
        const base = /iB$/i.test(unit) ? 1024 : 1000;
        return Math.round(Number(value) * Math.pow(base, power ?? 0));
      }
      const progress = (line) => {
        const clean = line.trim();
        if (!clean) return;
        try {
          const item = JSON.parse(clean);
          if (typeof item.progress === 'string') sender.send('transcription:progress', { id: args.id, message: item.progress, ...(Number.isFinite(item.percent) ? { percent: Math.max(0, Math.min(100, item.percent)) } : {}) });
        } catch {
          const percent = clean.match(/\b(\d{1,3}(?:\.\d+)?)%/);
          const size = clean.match(/([\d.]+)\s*(B|KB|KiB|MB|MiB|GB|GiB|TB|TiB|K|M|G|T)\s*\/\s*([\d.]+)\s*(B|KB|KiB|MB|MiB|GB|GiB|TB|TiB|K|M|G|T)\b/i);
          const file = clean.match(/(?:^|[\\/\s])([^\\/:\s]+):\s*\d{1,3}(?:\.\d+)?%/);
          const details = { id: args.id, message: file ? `Downloading ${file[1]}` : clean.slice(-240) };
          if (percent) details.percent = Math.max(0, Math.min(100, Number(percent[1])));
          if (size) {
            details.downloadedBytes = toBytes(size[1], size[2]);
            details.totalBytes = toBytes(size[3], size[4]);
          }
          if (file) details.fileName = file[1];
          sender.send('transcription:progress', details);
        }
      };
      child.stdout.on('data', data => { out += data.toString(); });
      child.stderr.on('data', data => {
        const chunk = data.toString();
        stderr += chunk;
        pending += chunk;
        const lines = pending.split(/\r\n|\n|\r/);
        pending = lines.pop() || '';
        lines.forEach(progress);
        if (pending.length > 1000) { progress(pending.slice(-1000)); pending = ''; }
      });
      child.on('error', error => { jobs.delete(args.id); reject(error); });
      child.on('close', code => {
        jobs.delete(args.id);
        if (pending) progress(pending);
        if (code !== 0) return reject(new Error(stderr.trim().slice(-2000) || `Model download exited ${code}`));
        try { resolve(JSON.parse(out)); }
        catch { reject(new Error('Model download returned invalid JSON')); }
      });
    });
  }
  return { download };
}

module.exports = { createModelDownloader };
