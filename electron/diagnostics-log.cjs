const ALLOWED_DETAIL_KEYS = new Set([
  'component', 'shortcut', 'mode', 'reason', 'helperAvailable', 'exitCode', 'permission', 'model',
  'result', 'code', 'durationMs', 'byteCount', 'recordingState', 'engine', 'version', 'status',
  'format', 'fileCount', 'purpose', 'polished', 'editor', 'pauseSource', 'pausesHeard', 'breaks', 'reverted', 'confidence', 'sttMs', 'editMs', 'repaired', 'points', 'electronSandbox', 'platform', 'architecture',
]);

function createDiagnosticsLog({ filePath, fs, now = () => new Date() }) {
  let queue = Promise.resolve();

  function sanitize(details = {}) {
    if (!details || typeof details !== 'object' || Array.isArray(details)) return {};
    const safe = {};
    for (const [key, value] of Object.entries(details)) {
      if (!ALLOWED_DETAIL_KEYS.has(key)) continue;
      if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) safe[key] = value;
      else if (typeof value === 'string' && value.length <= 120 && /^[A-Za-z0-9+._ -]+$/.test(value)) safe[key] = value;
    }
    return safe;
  }

  function record(event, level = 'info', details = {}) {
    if (typeof event !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(event)) return Promise.reject(new Error('Invalid diagnostic event'));
    if (!['info', 'warn', 'error'].includes(level)) return Promise.reject(new Error('Invalid diagnostic level'));
    const item = { timestamp: now().toISOString(), event, level, details: sanitize(details) };
    const action = async () => {
      await fs.mkdir(require('node:path').dirname(filePath), { recursive: true });
      if (fs.stat && fs.rename && fs.unlink) {
        try {
          const existing = await fs.stat(filePath);
          if (existing.size > 1024 * 1024) {
            try { await fs.unlink(`${filePath}.1`); } catch {}
            await fs.rename(filePath, `${filePath}.1`);
          }
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      await fs.appendFile(filePath, `${JSON.stringify(item)}\n`, 'utf8');
    };
    const result = queue.then(action);
    queue = result.catch(() => undefined);
    return result;
  }

  return Object.freeze({ record });
}

module.exports = { createDiagnosticsLog };
