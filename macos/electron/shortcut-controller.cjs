const ALTERNATIVE_SHORTCUT = 'Control+Shift+Space';
// On the Mac these always work, even before the hold key is allowed:
// press once to start dictating (or an AI command), press again to stop.
const MAC_BACKUP_DICTATE = 'Control+Alt+Space';
const MAC_BACKUP_COMMAND = 'Control+Alt+Return';

function createShortcutController({ globalShortcut, spawn, helperPath, emit, setInterval = global.setInterval, clearInterval = global.clearInterval, setTimeoutFn = global.setTimeout, clearTimeoutFn = global.clearTimeout, now = Date.now, toggleDebounceMs = 450 }) {
  let hookProcess = null;
  let audioProcess = null;
  let accelerator = null;
  let output = '';
  let held = false;
  let lastHeartbeat = 0;
  let watchdog = null;
  let activeShortcut = null;
  let activeMode = null;
  let lastToggleAt = -Infinity;
  let backups = [];
  let retryTimer = null;
  let permissionWarned = false;
  const isMac = process.platform === 'darwin';

  function registerBackups() {
    if (!isMac) return;
    for (const [keys, type] of [[MAC_BACKUP_DICTATE, 'toggle'], [MAC_BACKUP_COMMAND, 'command-toggle']]) {
      try {
        const ok = globalShortcut.register(keys, () => {
          const at = now();
          if (at - lastToggleAt < toggleDebounceMs) return;
          lastToggleAt = at;
          emit({ type });
        });
        if (ok) backups.push(keys);
      } catch { /* taken by another app */ }
    }
  }

  function readAudioWarnings(child, chunk) {
    child.audioOutput = (child.audioOutput || '') + String(chunk);
    const lines = child.audioOutput.split(/\r?\n/);
    child.audioOutput = lines.pop() || '';
    for (const line of lines) {
      try { const event = JSON.parse(line); if (event.type === 'audio-warning') emit({ type: 'warning', message: event.message || 'System audio could not be muted' }); } catch { }
    }
  }

  function ensureAudioProcess() {
    if (activeMode !== 'toggle' || audioProcess) return audioProcess;
    try {
      const child = spawn(helperPath, ['--audio-only'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      audioProcess = child;
      child.stdout?.on('data', chunk => readAudioWarnings(child, chunk));
      child.stderr?.on('data', chunk => emit({ type: 'warning', message: String(chunk).trim().slice(-240) }));
      child.on('error', error => { if (audioProcess === child) { audioProcess = null; emit({ type: 'warning', message: `System audio control unavailable: ${error.message}` }); } });
      child.on('close', () => { if (audioProcess === child) audioProcess = null; });
      return child;
    } catch (error) {
      emit({ type: 'warning', message: `System audio control unavailable: ${error.message}` });
      return null;
    }
  }

  function writeAudioCommand(command) {
    const child = activeMode === 'hold' ? hookProcess : ensureAudioProcess();
    if (!child || !child.stdin?.writable) return false;
    try { child.stdin.write(`${command}\n`); return true; } catch { return false; }
  }

  function stopAudioProcess() {
    if (!audioProcess) return;
    const oldProcess = audioProcess;
    audioProcess = null;
    oldProcess.removeAllListeners('error');
    oldProcess.stdout?.removeAllListeners('data');
    oldProcess.stderr?.removeAllListeners('data');
    if (oldProcess.stdin?.writable) {
      oldProcess.stdin.write('audio-restore\nstop\n');
      oldProcess.stdin.end();
      const fallbackKill = setTimeoutFn(() => oldProcess.kill(), 1000);
      fallbackKill.unref?.();
      oldProcess.once('close', () => clearTimeoutFn(fallbackKill));
    } else oldProcess.kill();
  }

  function releaseHeld(reason) {
    if (!held) return;
    held = false;
    emit({ type: 'up', reason });
  }

  function stop() {
    if (watchdog !== null) clearInterval(watchdog);
    watchdog = null;
    if (retryTimer !== null) clearTimeoutFn(retryTimer);
    retryTimer = null;
    for (const keys of backups) { try { globalShortcut.unregister(keys); } catch { /* already gone */ } }
    backups = [];
    releaseHeld('shortcut-stopped');
    if (accelerator) {
      globalShortcut.unregister(accelerator);
      accelerator = null;
    }
    if (hookProcess) {
      const oldProcess = hookProcess;
      oldProcess.removeAllListeners('error');
      oldProcess.stdout?.removeAllListeners('data');
      oldProcess.stderr?.removeAllListeners('data');
      if (oldProcess.stdin?.writable) {
        oldProcess.stdin.write('audio-restore\nstop\n');
        oldProcess.stdin.end();
        const fallbackKill = setTimeoutFn(() => oldProcess.kill(), 1000);
        fallbackKill.unref?.();
        oldProcess.once('close', () => clearTimeoutFn(fallbackKill));
      } else oldProcess.kill();
      hookProcess = null;
      output = '';
    }
    stopAudioProcess();
    activeShortcut = null;
    activeMode = null;
  }

  function start(shortcut, behavior = shortcut === 'CapsLock' ? 'hold' : 'toggle') {
    stop();
    permissionWarned = false;
    lastToggleAt = -Infinity;
    if (shortcut === 'CapsLock' && behavior === 'hold') {
      const child = spawn(helperPath, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      hookProcess = child;
      activeShortcut = shortcut;
      activeMode = behavior;
      lastHeartbeat = now();
      registerBackups();
      watchdog = setInterval(() => {
        if (held && now() - lastHeartbeat > 1250) releaseHeld('key-up-not-observed');
      }, 500);
      child.stdout.on('data', chunk => {
        output += String(chunk);
        const lines = output.split(/\r?\n/);
        output = lines.pop() || '';
        for (const line of lines) {
          try {
            const event = JSON.parse(line);
            if (event.type === 'ready') {
              if (permissionWarned) emit({ type: 'warning', message: 'The hold-to-talk key is ready. Hold Right Option and speak.' });
              permissionWarned = false;
            } else if (event.type === 'down') {
              lastHeartbeat = now();
              if (!held) {
                held = true;
                emit({ type: 'down', ...(typeof event.capsLockEnabled === 'boolean' ? { capsLockEnabled: event.capsLockEnabled } : {}) });
              }
            } else if (event.type === 'held') {
              if (held) lastHeartbeat = now();
            } else if (event.type === 'up') {
              lastHeartbeat = now();
              releaseHeld('physical-key-up');
            } else if (event.type === 'command-toggle') {
              emit({ type: 'command-toggle' });
            } else if (event.type === 'audio-warning') {
              emit({ type: 'warning', message: event.message || 'System audio could not be muted' });
            }
          } catch { /* Ignore incomplete or malformed native helper output. */ }
        }
      });
      child.stderr?.on('data', chunk => { if (!(isMac && permissionWarned)) emit({ type: 'error', message: String(chunk).trim().slice(-240) }); });
      child.on('error', error => {
        if (hookProcess !== child) return;
        releaseHeld('hook-error');
        emit({ type: 'error', message: `Hold-to-talk key unavailable: ${error.message}` });
        hookProcess = null;
        if (watchdog !== null) clearInterval(watchdog);
        watchdog = null;
      });
      child.on('close', code => {
        if (hookProcess !== child) return;
        releaseHeld('hook-exited');
        hookProcess = null;
        if (watchdog !== null) clearInterval(watchdog);
        watchdog = null;
        if (isMac && code === 2) {
          // Not allowed yet. Say so once, then keep trying quietly until it is.
          if (!permissionWarned) emit({ type: 'error', message: 'Allow Harvionyx Flow in System Settings > Privacy & Security > Accessibility to use the Right Option key. Until then, press Control+Option+Space to start and stop dictation.' });
          permissionWarned = true;
          retryTimer = setTimeoutFn(() => {
            retryTimer = null;
            if (activeShortcut !== shortcut || activeMode !== behavior || hookProcess) return;
            const warned = permissionWarned;
            try { start(shortcut, behavior); } catch { /* try again on the next change */ }
            permissionWarned = warned;
          }, 3000);
          retryTimer.unref?.();
          return;
        }
        emit({ type: 'error', message: `Hold-to-talk key stopped (${code ?? 'unknown'})` });
      });
      return true;
    }
    if (behavior === 'toggle' && typeof shortcut === 'string' && /^[A-Za-z0-9+]+$/.test(shortcut) && shortcut.length <= 80 && !shortcut.startsWith('+') && !shortcut.endsWith('+')) {
      let registered = false;
      try {
        registered = globalShortcut.register(shortcut, () => {
          const at = now();
          if (at - lastToggleAt < toggleDebounceMs) return;
          lastToggleAt = at;
          emit({ type: 'toggle' });
        });
      }
      catch { registered = false; }
      if (!registered) throw new Error(`Shortcut “${shortcut}” could not be registered. It may conflict with another app or use an unsupported accelerator.`);
      accelerator = shortcut;
      activeShortcut = shortcut;
      activeMode = behavior;
      ensureAudioProcess();
      return true;
    }
    throw new Error('Unsupported shortcut mode or accelerator');
  }

  function status() {
    let registered = false;
    if (accelerator && typeof globalShortcut.isRegistered === 'function') {
      try { registered = globalShortcut.isRegistered(accelerator); } catch {}
    }
    return { shortcut: activeShortcut, mode: activeMode, helperRunning: !!hookProcess && hookProcess.exitCode === null, registered: activeMode === 'hold' ? !!hookProcess : registered, held };
  }

  function setOutputMuted(muted) { return writeAudioCommand(muted ? 'audio-mute' : 'audio-restore'); }

  return Object.freeze({ start, stop, status, setOutputMuted });
}

module.exports = { ALTERNATIVE_SHORTCUT, createShortcutController };
