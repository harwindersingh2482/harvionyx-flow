import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';

const require = createRequire(import.meta.url);
const { createRecordingIndicator } = require('../electron/recording-indicator.cjs') as {
  createRecordingIndicator: (options: Record<string, unknown>) => {
    setMode: (mode: string) => string;
    setElapsed: (seconds: number) => void; setLevel: (level: number) => void;
    setTheme: (theme: string) => void; acceptsSender: (sender: unknown) => boolean;
    handleAction: (sender: unknown, action: string) => boolean; snapToNearestEdge: () => boolean;
    setAICommandEnabled: (enabled: boolean) => void;
    pollHover: () => boolean; getHovered: () => boolean;
    close: () => void; getMode: () => string;
    loadPosition?: (pos: { x: number; y: number }) => void;
    getCustomPosition?: () => { x: number; y: number } | null;
  };
};

describe('floating recording indicator', () => {
  function setup() {
    const webContents = Object.assign(new EventEmitter(), { send: vi.fn() });
    let visible = false;
    let cursor = { x: 700, y: 600 };
    let tick: (() => void) | null = null;
    let bounds = { x: 1200, y: 100, width: 184, height: 36 };
    const showInactive = vi.fn(() => { visible = true; });
    const win = { close: vi.fn(), hide: vi.fn(() => { visible = false; }), loadFile: vi.fn(), showInactive, isVisible: () => visible,
      isDestroyed: () => false, on: vi.fn(), webContents, getBounds: () => bounds, setBounds: vi.fn((value: typeof bounds) => { bounds = value; }), setIgnoreMouseEvents: vi.fn() };
    const BrowserWindow = vi.fn(function (_options: Record<string, unknown>) { return win; });
    const onAction = vi.fn();
    const controller = createRecordingIndicator({
      BrowserWindow,
      screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }), getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }), getCursorScreenPoint: () => cursor },
      setIntervalFn: (callback: () => void) => { tick = callback; return 1; }, clearIntervalFn: vi.fn(),
      filePath: 'overlay.html', preloadPath: 'indicator-preload.cjs', onAction,
    });
    return { controller, BrowserWindow, win, webContents, onAction, setCursor: (x: number, y: number) => { cursor = { x, y }; }, tick: () => tick?.() };
  }

  it('creates a compact non-focusable always-on-top window and reuses it for recording updates', () => {
    const { controller, BrowserWindow, win } = setup();
    controller.setMode('recording');
    controller.setMode('recording');
    expect(BrowserWindow).toHaveBeenCalledOnce();
    expect(BrowserWindow.mock.calls[0][0]).toMatchObject({ width: 184, height: 36, alwaysOnTop: true, focusable: false, skipTaskbar: true, frame: false });
    expect(BrowserWindow.mock.calls[0][0]).toMatchObject({ x: 628, y: 848 });
    expect(win.loadFile).toHaveBeenCalledWith('overlay.html');
    expect(win.showInactive).toHaveBeenCalledOnce();
    controller.setMode('hidden');
    expect(win.hide).toHaveBeenCalledOnce();
    controller.close();
    expect(win.close).toHaveBeenCalledOnce();
  });

  it('pulls a saved position that sits under the taskbar or off the screen back into view', () => {
    const { controller, BrowserWindow, win } = setup();
    // Work area is 1440 x 900; this spot is below it, where the taskbar is.
    controller.loadPosition?.({ x: 101, y: 905 });
    controller.setMode('resting');
    const created = BrowserWindow.mock.calls[0][0] as { x: number; y: number };
    expect(created.x).toBe(101);
    expect(created.y).toBe(900 - 36 - 4);
    // The same rule applies when a position arrives after the window exists.
    win.setBounds.mockClear();
    controller.loadPosition?.({ x: 5000, y: -300 });
    const moved = win.setBounds.mock.calls.at(-1)?.[0] as { x: number; y: number; width: number };
    expect(moved.x).toBe(1440 - moved.width - 4);
    expect(moved.y).toBe(4);
  });

  it('keeps a compact resting launcher visible and enforces the dark overlay theme', () => {
    const { controller, BrowserWindow, webContents } = setup();
    controller.setMode('resting');
    expect(BrowserWindow).toHaveBeenCalledOnce();
    expect(webContents.send).toHaveBeenLastCalledWith('recording:indicator-update', expect.objectContaining({ mode: 'resting', hovered: false }));
    controller.setTheme('light');
    controller.setElapsed(42);
    controller.setLevel(0.6);
    expect(webContents.send).toHaveBeenLastCalledWith('recording:indicator-update', { mode: 'resting', elapsed: 42, level: 0.6, theme: 'dark', hovered: false, aiCommandEnabled: false, language: '', prompt: null });
    controller.setLevel(10);
    expect(webContents.send).toHaveBeenLastCalledWith('recording:indicator-update', { mode: 'resting', elapsed: 42, level: 1, theme: 'dark', hovered: false, aiCommandEnabled: false, language: '', prompt: null });
    expect(controller.getMode()).toBe('resting');
  });

  it('collapses to a quiet status line during transcription instead of showing an empty dark pill', () => {
    const { controller, win } = setup();
    controller.setMode('recording');
    controller.setMode('processing');
    expect(win.getBounds()).toMatchObject({ width: 48, height: 36 });
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    expect(controller.getMode()).toBe('processing');
  });

  it('accepts start, stop, cancel and snap actions only from the indicator window', () => {
    const { controller, webContents, onAction, win } = setup();
    controller.setMode('recording');
    expect(controller.acceptsSender(webContents)).toBe(true);
    expect(controller.handleAction({}, 'stop')).toBe(false);
    expect(controller.handleAction(webContents, 'unknown')).toBe(false);
    expect(controller.handleAction(webContents, 'stop')).toBe(true);
    expect(controller.handleAction(webContents, 'cancel')).toBe(true);
    expect(controller.handleAction(webContents, 'snap')).toBe(true);
    expect(win.setBounds).toHaveBeenCalledOnce();
    expect(onAction.mock.calls).toEqual([['stop'], ['cancel']]);
  });

  it('routes Ask AI from the resting bubble through the existing command action', () => {
    const { controller, webContents, onAction } = setup();
    controller.setMode('resting');
    controller.setAICommandEnabled(true);
    expect(controller.handleAction(webContents, 'ask-ai')).toBe(true);
    expect(onAction).toHaveBeenCalledWith('ask-ai');
    controller.setMode('recording');
    expect(controller.handleAction(webContents, 'ask-ai')).toBe(false);
  });

  it('expands only over the collapsed dot and collapses smoothly when the global pointer leaves', () => {
    const { controller, win, webContents, setCursor } = setup();
    controller.setMode('resting');
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    expect(win.getBounds()).toMatchObject({ width: 48 });
    setCursor(1292, 118);
    expect(controller.pollHover()).toBe(true);
    expect(controller.getHovered()).toBe(true);
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
    expect(win.getBounds()).toMatchObject({ width: 176, x: 1204 });
    expect(webContents.send).toHaveBeenLastCalledWith('recording:indicator-update', expect.objectContaining({ hovered: true }));
    setCursor(1335, 118);
    expect(controller.pollHover()).toBe(false);
    expect(controller.getHovered()).toBe(true);
    setCursor(1395, 118);
    expect(controller.pollHover()).toBe(true);
    expect(controller.getHovered()).toBe(false);
    expect(win.getBounds()).toMatchObject({ width: 48, x: 1268 });
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    expect(webContents.send).toHaveBeenLastCalledWith('recording:indicator-update', expect.objectContaining({ hovered: false }));
    controller.setMode('recording');
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
  });

  it('loads and restores custom floating widget position without overriding by followCursorDisplay', () => {
    const { controller } = setup();
    controller.loadPosition?.({ x: 250, y: 150 });
    expect(controller.getCustomPosition?.()).toEqual({ x: 250, y: 150 });
  });
});
