const MODES = new Set(['hidden', 'resting', 'recording', 'processing']);

function createRecordingIndicator({ BrowserWindow, screen, filePath, preloadPath, onAction = () => {}, setIntervalFn = setInterval, clearIntervalFn = clearInterval, hoverPollMs = 33, settings = null }) {
  let indicator = null;
  let mode = 'hidden';
  let hovered = false;
  let aiCommandEnabled = false;
  let language = '';
  let pointerInteractive = false;
  let hoverTimer = null;
  let elapsed = 0;
  let level = 0;
  let theme = 'dark';
  let variant = 'dictation';
  let customPosition = null; // Set when user drags the bar to a custom position

  // Load saved position asynchronously at startup
  if (settings) {
    settings.get().then(prefs => {
      if (prefs && prefs.floatingBarPosition && Number.isFinite(prefs.floatingBarPosition.x) && Number.isFinite(prefs.floatingBarPosition.y)) {
        customPosition = prefs.floatingBarPosition;
      }
    }).catch(() => {});
  }

  function payload() { return { mode, elapsed, level, theme: 'dark', hovered, aiCommandEnabled, language }; }
  function sendUpdate() {
    if (indicator && !indicator.isDestroyed()) indicator.webContents?.send('recording:indicator-update', payload());
  }
  // The dictation/AI-command look travels on its own channel so the update
  // payload stays stable for existing consumers.
  function sendVariant() {
    if (indicator && !indicator.isDestroyed()) indicator.webContents?.send('recording:indicator-variant', { variant });
  }

  // Keeps the bar on the monitor the user is working on: when the pointer is
  // on another display, re-centre the bar at the bottom of that display.
  function followCursorDisplay() {
    // If user has set a custom position, don't auto-reposition to cursor display
    if (customPosition !== null) return false;
    if (!indicator || indicator.isDestroyed() || typeof screen.getDisplayNearestPoint !== 'function' || typeof screen.getCursorScreenPoint !== 'function') return false;
    let point;
    try { point = screen.getCursorScreenPoint(); } catch { return false; }
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const target = screen.getDisplayNearestPoint(point);
    const bounds = indicator.getBounds();
    const current = screen.getDisplayMatching ? screen.getDisplayMatching(bounds) : null;
    if (!target || !target.workArea || (current && current.id !== undefined && current.id === target.id)) return false;
    const area = target.workArea;
    indicator.setBounds({ x: area.x + Math.floor((area.width - bounds.width) / 2), y: area.y + area.height - 52, width: bounds.width, height: bounds.height });
    return true;
  }

  function createWindow() {
    if (indicator && !indicator.isDestroyed()) return indicator;
    const display = screen.getPrimaryDisplay();
    const area = display.workArea;
    const initialX = customPosition && Number.isFinite(customPosition.x) ? customPosition.x : (area.x + Math.floor((area.width - 184) / 2));
    const initialY = customPosition && Number.isFinite(customPosition.y) ? customPosition.y : (area.y + area.height - 52);
    indicator = new BrowserWindow({
      title: 'Harvionyx Flow', width: 184, height: 36,
      x: initialX, y: initialY,
      show: false, frame: false, transparent: true, alwaysOnTop: true,
      skipTaskbar: true, resizable: false, movable: true, focusable: false,
      hasShadow: false, backgroundColor: '#00000000',
      webPreferences: { preload: preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    setMouseInteractive(false);
    indicator.on('closed', () => { indicator = null; });
    indicator.webContents?.on('did-finish-load', () => { sendVariant(); sendUpdate(); });
    indicator.loadFile(filePath);
    indicator.on('moved', () => {
      if (!indicator || indicator.isDestroyed()) return;
      const bounds = indicator.getBounds();
      customPosition = { x: bounds.x, y: bounds.y };
      if (settings && typeof settings.update === 'function') {
        settings.update({ floatingBarPosition: customPosition }).catch(() => {});
      }
    });
    return indicator;
  }

  function setMouseInteractive(interactive) {
    if (!indicator || indicator.isDestroyed()) return;
    const keepInteractive = mode === 'recording' || (mode === 'resting' && hovered && interactive);
    pointerInteractive = keepInteractive;
    if (typeof indicator.setIgnoreMouseEvents === 'function') {
      if (keepInteractive) indicator.setIgnoreMouseEvents(false);
      else indicator.setIgnoreMouseEvents(true);
    }
  }

  function setWidthCentered(width) {
    if (!indicator || indicator.isDestroyed()) return;
    const bounds = indicator.getBounds();
    if (bounds.width === width) return;
    const center = bounds.x + bounds.width / 2;
    indicator.setBounds({ x: Math.round(center - width / 2), y: bounds.y, width, height: bounds.height });
  }

  function pointInsideExpandedBar(point) {
    if (!indicator || indicator.isDestroyed() || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const bounds = indicator.getBounds();
    const margin = 5;
    return point.x >= bounds.x - margin && point.x <= bounds.x + bounds.width + margin && point.y >= bounds.y - margin && point.y <= bounds.y + bounds.height + margin;
  }

  function pollHover() {
    if (mode !== 'resting' || !indicator || indicator.isDestroyed() || typeof screen.getCursorScreenPoint !== 'function') return false;
    let point;
    try { point = screen.getCursorScreenPoint(); } catch { return false; }
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const bounds = indicator.getBounds();
    let inside = false;
    if (hovered) inside = pointInsideExpandedBar(point);
    else {
      const centerX = bounds.x + bounds.width / 2;
      const centerY = bounds.y + bounds.height / 2;
      inside = Math.abs(point.x - centerX) <= 20 && Math.abs(point.y - centerY) <= 20;
    }
    if (inside === hovered) return false;
    hovered = inside;
    setWidthCentered(hovered ? 150 : 48);
    setMouseInteractive(hovered);
    sendUpdate();
    return true;
  }

  function startHoverPolling() {
    if (hoverTimer !== null || typeof setIntervalFn !== 'function') return;
    hoverTimer = setIntervalFn(pollHover, hoverPollMs);
    hoverTimer?.unref?.();
  }

  function stopHoverPolling() {
    if (hoverTimer === null) return;
    clearIntervalFn(hoverTimer);
    hoverTimer = null;
  }

  function setMode(next) {
    if (!MODES.has(next)) throw new Error('Invalid recording indicator state');
    const previousMode = mode;
    mode = next;
    if (mode === 'hidden') {
      hovered = false;
      stopHoverPolling();
      pointerInteractive = false;
      if (indicator && !indicator.isDestroyed()) { setMouseInteractive(false); indicator.hide(); }
      return mode;
    }
    const win = createWindow();
    if (previousMode !== next && (previousMode === 'hidden' || mode === 'recording')) followCursorDisplay();
    if (mode === 'resting') {
      hovered = (previousMode === 'recording' || previousMode === 'processing') && pointInsideExpandedBar(screen.getCursorScreenPoint?.());
      setWidthCentered(hovered ? 150 : 48);
      setMouseInteractive(hovered);
      startHoverPolling();
    } else if (mode === 'processing') {
      stopHoverPolling();
      hovered = false;
      setWidthCentered(48);
      setMouseInteractive(false);
    } else {
      stopHoverPolling();
      hovered = false;
      setWidthCentered(184);
      setMouseInteractive(mode === 'recording');
    }
    sendUpdate();
    if (!win.isVisible?.()) win.showInactive();
    return mode;
  }

  function setElapsed(value) {
    if (!Number.isFinite(value) || value < 0) return;
    elapsed = Math.floor(value);
    sendUpdate();
  }

  function setLevel(value) {
    if (!Number.isFinite(value)) return;
    level = Math.max(0, Math.min(1, value));
    sendUpdate();
  }

  function setTheme(value) {
    if (value !== 'light' && value !== 'dark') return;
    theme = 'dark';
    sendUpdate();
  }

  function setAICommandEnabled(value) {
    if (typeof value !== 'boolean') throw new Error('Invalid AI command indicator preference');
    aiCommandEnabled = value;
    sendUpdate();
  }

  // Short label for the language chip ("AUTO", "EN", "HI"); empty hides it.
  function setLanguage(value) {
    const next = typeof value === 'string' ? value.slice(0, 5).toUpperCase() : '';
    if (next === language) return language;
    language = next;
    sendUpdate();
    return language;
  }

  function setVariant(value) {
    if (value !== 'dictation' && value !== 'command') throw new Error('Invalid recording indicator variant');
    if (variant === value) return variant;
    variant = value;
    sendVariant();
    return variant;
  }

  function snapToNearestEdge() {
    if (!indicator || indicator.isDestroyed()) return false;
    const bounds = indicator.getBounds();
    const display = screen.getDisplayMatching ? screen.getDisplayMatching(bounds) : screen.getPrimaryDisplay();
    const area = display.workArea;
    const width = bounds.width;
    const height = bounds.height;
    const minX = area.x + 12;
    const maxX = area.x + area.width - width - 12;
    const minY = area.y + 10;
    const maxY = area.y + area.height - height - 10;
    const x = Math.max(minX, Math.min(maxX, bounds.x));
    const y = Math.max(minY, Math.min(maxY, bounds.y));
    const choices = [
      { distance: Math.abs(x - minX), x: minX, y },
      { distance: Math.abs(x - maxX), x: maxX, y },
      { distance: Math.abs(y - minY), x, y: minY },
      { distance: Math.abs(y - maxY), x, y: maxY },
    ].sort((a, b) => a.distance - b.distance);
    indicator.setBounds({ x: choices[0].x, y: choices[0].y, width, height });
    return true;
  }

  function acceptsSender(sender) { return !!indicator && !indicator.isDestroyed() && indicator.webContents === sender; }
  function handleAction(sender, action) {
    if (!acceptsSender(sender) || !['start', 'ask-ai', 'notes', 'stop', 'cancel', 'snap', 'language'].includes(action)) return false;
    if (action === 'snap') return snapToNearestEdge();
    if ((action === 'start' || action === 'ask-ai' || action === 'notes' || action === 'language') && mode !== 'resting') return false;
    if ((action === 'stop' || action === 'cancel') && mode !== 'recording') return false;
    onAction(action);
    return true;
  }

  function loadPosition(pos) {
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      customPosition = { x: pos.x, y: pos.y };
      if (indicator && !indicator.isDestroyed()) {
        const bounds = indicator.getBounds();
        indicator.setBounds({ x: customPosition.x, y: customPosition.y, width: bounds.width, height: bounds.height });
      }
    }
  }

  function close() {
    mode = 'hidden';
    hovered = false;
    stopHoverPolling();
    if (indicator && !indicator.isDestroyed()) indicator.close();
    indicator = null;
  }

  return Object.freeze({ setMode, setElapsed, setLevel, setTheme, setAICommandEnabled, setLanguage, setVariant, getVariant: () => variant, followCursorDisplay, snapToNearestEdge, acceptsSender, handleAction, pollHover, close, loadPosition, getCustomPosition: () => customPosition, getMode: () => mode, getHovered: () => hovered, isPointerInteractive: () => pointerInteractive });
}

module.exports = { MODES, createRecordingIndicator };
