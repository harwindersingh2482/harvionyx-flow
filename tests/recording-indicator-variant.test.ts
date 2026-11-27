import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';

const require = createRequire(import.meta.url);
const { createRecordingIndicator } = require('../electron/recording-indicator.cjs') as {
  createRecordingIndicator: (options: Record<string, unknown>) => {
    setMode: (mode: string) => string; setVariant: (variant: string) => string; getVariant: () => string;
    followCursorDisplay: () => boolean; close: () => void;
  };
};

function setup(cursorStart = { x: 700, y: 600 }) {
  const webContents = Object.assign(new EventEmitter(), { send: vi.fn() });
  let visible = false;
  let cursor = cursorStart;
  let bounds = { x: 628, y: 848, width: 184, height: 36 };
  const win = { close: vi.fn(), hide: vi.fn(() => { visible = false; }), loadFile: vi.fn(), showInactive: vi.fn(() => { visible = true; }), isVisible: () => visible,
    isDestroyed: () => false, on: vi.fn(), webContents, getBounds: () => bounds, setBounds: vi.fn((value: typeof bounds) => { bounds = value; }), setIgnoreMouseEvents: vi.fn() };
  const primary = { id: 1, workArea: { x: 0, y: 0, width: 1440, height: 900 } };
  const secondary = { id: 2, workArea: { x: 1440, y: 0, width: 1920, height: 1040 } };
  const controller = createRecordingIndicator({
    BrowserWindow: vi.fn(function () { return win; }),
    screen: {
      getPrimaryDisplay: () => primary,
      getDisplayMatching: (rect: { x: number }) => (rect.x >= 1440 ? secondary : primary),
      getDisplayNearestPoint: (point: { x: number }) => (point.x >= 1440 ? secondary : primary),
      getCursorScreenPoint: () => cursor,
    },
    setIntervalFn: () => 1, clearIntervalFn: vi.fn(),
    filePath: 'overlay.html', preloadPath: 'indicator-preload.cjs', onAction: vi.fn(),
  });
  return { controller, win, webContents, getBounds: () => bounds, setCursor: (x: number, y: number) => { cursor = { x, y }; } };
}

describe('recording indicator variant and multi-monitor placement', () => {
  it('sends the dictation or AI-command look on its own channel', () => {
    const { controller, webContents } = setup();
    controller.setMode('resting');
    expect(controller.getVariant()).toBe('dictation');
    expect(controller.setVariant('command')).toBe('command');
    expect(webContents.send).toHaveBeenCalledWith('recording:indicator-variant', { variant: 'command' });
    webContents.send.mockClear();
    controller.setVariant('command');
    expect(webContents.send).not.toHaveBeenCalled();
    expect(() => controller.setVariant('loud')).toThrow(/Invalid recording indicator variant/);
    webContents.emit('did-finish-load');
    expect(webContents.send).toHaveBeenCalledWith('recording:indicator-variant', { variant: 'command' });
    expect(webContents.send.mock.calls.every(([channel, payload]) => channel !== 'recording:indicator-update' || !('variant' in payload))).toBe(true);
    controller.close();
  });

  it('moves the bar to the bottom centre of the display under the pointer', () => {
    const { controller, getBounds, setCursor } = setup();
    controller.setMode('resting');
    expect(controller.followCursorDisplay()).toBe(false);
    setCursor(2000, 500);
    expect(controller.followCursorDisplay()).toBe(true);
    const bounds = getBounds();
    expect(bounds).toMatchObject({ x: 1440 + Math.floor((1920 - bounds.width) / 2), y: 1040 - 52 });
    expect(controller.followCursorDisplay()).toBe(false);
    controller.close();
  });

  it('follows the pointer when recording starts', () => {
    const { controller, getBounds, setCursor } = setup();
    controller.setMode('resting');
    setCursor(2500, 300);
    controller.setMode('recording');
    expect(getBounds().x).toBeGreaterThanOrEqual(1440);
    controller.close();
  });
});
