const ALTERNATIVE_SHORTCUT = 'Control+Shift+Space';

// Mouse buttons that can be the dictation shortcut, and the name the native
// helper knows each by. Left and right click are never offered: taking those
// over would make the computer unusable.
const MOUSE_BUTTONS = Object.freeze({ MouseMiddle: 'middle', MouseBack: 'back', MouseForward: 'forward' });
const mouseButton = shortcut => (typeof shortcut === 'string' && Object.hasOwn(MOUSE_BUTTONS, shortcut) ? MOUSE_BUTTONS[shortcut] : null);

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

  function readAudioWarnings(child, chunk) {
    child.audioOutput = (child.audioOutput || '') + String(chunk);
    const lines = child.audioOutput.split(/\r?\n/);
    child.audioOutput = lines.pop() || '';
    for (const line of lines) {
      try { const event = JSON.parse(line); if (event.type === 'audio-warning') emit({ type: 'warning', message: event.message || 'System audio could not be muted' }); } catch { }
    }
  }

  function ensureAudioProcess() {
    if (activeMode !== 'toggle' || audioProcess || hookProcess) return audioProcess;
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
    // The helper that watches the key or button also controls the sound.
    const child = hookProcess || (activeMode === 'toggle' ? ensureAudioProcess() : null);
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
    lastToggleAt = -Infinity;
    const mouse = mouseButton(shortcut);
    if (mouse && !['hold', 'toggle'].includes(behavior)) throw new Error('Unsupported shortcut mode or accelerator');
    if (mouse || (shortcut === 'CapsLock' && behavior === 'hold')) {
      const name = mouse ? 'Mouse button' : 'Caps Lock';
      const child = spawn(helperPath, mouse ? ['--mouse', mouse] : [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      hookProcess = child;
      activeShortcut = shortcut;
      activeMode = behavior;
      lastHeartbeat = now();
      // In hold mode a release that is never reported must not leave the microphone open.
      if (behavior === 'hold') watchdog = setInterval(() => {
        if (held && now() - lastHeartbeat > 1250) releaseHeld('key-up-not-observed');
      }, 500);
      child.stdout.on('data', chunk => {
        output += String(chunk);
        const lines = output.split(/\r?\n/);
        output = lines.pop() || '';
        for (const line of lines) {
          try {
            const event = JSON.parse(line);
            if (behavior === 'toggle') {
              // A mouse button in toggle mode: each press starts or stops; the release means nothing.
              if (event.type === 'down' || event.type === 'command-toggle') {
                const at = now();
                if (at - lastToggleAt >= toggleDebounceMs) { lastToggleAt = at; emit({ type: 'toggle' }); }
              } else if (event.type === 'audio-warning') emit({ type: 'warning', message: event.message || 'System audio could not be muted' });
              continue;
            }
            if (event.type === 'down') {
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
      child.stderr?.on('data', chunk => emit({ type: 'error', message: String(chunk).trim().slice(-240) }));
      child.on('error', error => {
        if (hookProcess !== child) return;
        releaseHeld('hook-error');
        emit({ type: 'error', message: `${name} hook unavailable: ${error.message}` });
        hookProcess = null;
        if (watchdog !== null) clearInterval(watchdog);
        watchdog = null;
      });
      child.on('close', code => {
        if (hookProcess !== child) return;
        releaseHeld('hook-exited');
        emit({ type: 'error', message: `${name} hook stopped (${code ?? 'unknown'})` });
        hookProcess = null;
        if (watchdog !== null) clearInterval(watchdog);
        watchdog = null;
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
    return { shortcut: activeShortcut, mode: activeMode, helperRunning: !!hookProcess && hookProcess.exitCode === null, registered: activeMode === 'hold' || mouseButton(activeShortcut) ? !!hookProcess : registered, held };
  }

  function setOutputMuted(muted) { return writeAudioCommand(muted ? 'audio-mute' : 'audio-restore'); }

  return Object.freeze({ start, stop, status, setOutputMuted });
}

module.exports = { ALTERNATIVE_SHORTCUT, MOUSE_BUTTONS, mouseButton, createShortcutController };
