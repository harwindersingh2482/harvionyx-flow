function createTranscriptionWorker({ spawn, runtime, modelDir, extraEnv = () => ({}), idleTimeoutMs = 120000, setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout }) {
  let child = null;
  let stdoutBuffer = '';
  let stderrBuffer = '';
  let idleTimer = null;
  let lastFailure = '';
  let lastDevice = '';
  const pending = new Map();

  function clearIdleTimer() {
    if (idleTimer !== null) clearTimeoutFn(idleTimer);
    idleTimer = null;
  }

  function settleError(id, error) {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    request.reject(error);
  }

  function failPending(error) {
    for (const id of pending.keys()) settleError(id, error);
  }

  function scheduleIdleStop(processRef) {
    clearIdleTimer();
    if (!idleTimeoutMs || pending.size) return;
    idleTimer = setTimeoutFn(() => {
      idleTimer = null;
      if (child === processRef && pending.size === 0) processRef.kill();
    }, idleTimeoutMs);
    idleTimer?.unref?.();
  }

  function handleStdoutLine(line) {
    if (!line.trim()) return;
    let message;
    try { message = JSON.parse(line); }
    catch { failPending(new Error('Transcription worker returned invalid JSON')); return; }
    if (typeof message.id !== 'string') return;
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.ok === true && message.result && typeof message.result === 'object') {
      if (message.result.device === 'cuda' || message.result.device === 'cpu') lastDevice = message.result.device;
      request.resolve(message.result);
    }
    else request.reject(new Error(typeof message.error === 'string' ? message.error : 'Local transcription failed'));
    scheduleIdleStop(child);
  }

  function handleStderrLine(line) {
    if (!line.trim()) return;
    try {
      const message = JSON.parse(line);
      if (typeof message.id === 'string' && typeof message.progress === 'string') pending.get(message.id)?.onProgress?.(message.progress);
    } catch {
      for (const request of pending.values()) request.onProgress?.(line.slice(-240));
    }
  }

  function attach(processRef) {
    processRef.stdout.on('data', chunk => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r\n|\n|\r/);
      stdoutBuffer = lines.pop() || '';
      lines.forEach(handleStdoutLine);
    });
    processRef.stderr.on('data', chunk => {
      stderrBuffer += chunk.toString();
      const lines = stderrBuffer.split(/\r\n|\n|\r/);
      stderrBuffer = lines.pop() || '';
      lines.forEach(handleStderrLine);
    });
    processRef.on('error', error => {
      if (child !== processRef) return;
      child = null;
      clearIdleTimer();
      failPending(error);
    });
    processRef.on('close', code => {
      if (child !== processRef) return;
      child = null;
      clearIdleTimer();
      const error = new Error(lastFailure || `Transcription worker exited before completing the request (code ${code})`);
      lastFailure = '';
      failPending(error);
      stdoutBuffer = '';
      stderrBuffer = '';
    });
  }

  function ensureWorker() {
    if (child) return child;
    const processRef = spawn(runtime.command, [...runtime.prefixArgs, '--serve'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...extraEnv(), HARVIONYX_MODEL_DIR: modelDir },
    });
    child = processRef;
    attach(processRef);
    return processRef;
  }

  function cancel(id) {
    if (!pending.has(id)) return false;
    lastFailure = 'Transcription cancelled';
    child?.kill();
    return true;
  }

  function transcribe(args) {
    if (!args || typeof args.id !== 'string' || !args.id || typeof args.recordingPath !== 'string' || !args.recordingPath || typeof args.model !== 'string') {
      return Promise.reject(new Error('Invalid transcription worker request'));
    }
    if (pending.size) return Promise.reject(new Error('A local transcription is already running'));
    clearIdleTimer();
    return new Promise((resolve, reject) => {
      let processRef;
      try { processRef = ensureWorker(); }
      catch (error) { reject(error); return; }
      pending.set(args.id, { resolve, reject, onProgress: args.onProgress });
      const payload = {
        id: args.id,
        recordingPath: args.recordingPath,
        model: args.model,
        language: args.language || 'auto',
        vocabulary: Array.isArray(args.vocabulary) ? args.vocabulary : [],
        preferredLanguages: Array.isArray(args.preferredLanguages) ? args.preferredLanguages.filter(code => typeof code === 'string').slice(0, 5) : [],
      };
      try {
        processRef.stdin.write(`${JSON.stringify(payload)}\n`, error => {
          if (error) {
            settleError(args.id, error);
            processRef.kill();
          }
        });
      } catch (error) {
        settleError(args.id, error);
        processRef.kill();
      }
    });
  }

  function stop() {
    clearIdleTimer();
    if (!child) return;
    lastFailure = 'Transcription worker stopped';
    child.kill();
  }

  return Object.freeze({ transcribe, cancel, stop, lastDevice: () => lastDevice });
}

module.exports = { createTranscriptionWorker };
