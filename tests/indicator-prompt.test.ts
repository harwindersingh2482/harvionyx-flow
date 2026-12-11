// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';

const require = createRequire(import.meta.url);
const { createRecordingIndicator } = require('../electron/recording-indicator.cjs');
const { createMeetingDetector } = require('../electron/meeting-detect.cjs');

function setup(start = { x: 696, y: 848, width: 48, height: 36 }) {
  const webContents = Object.assign(new EventEmitter(), { send: vi.fn() });
  let visible = false;
  let bounds = { ...start };
  let timeout: (() => void) | null = null;
  const handlers: Record<string, () => void> = {};
  const win = { close: vi.fn(), hide: vi.fn(() => { visible = false; }), loadFile: vi.fn(), showInactive: vi.fn(() => { visible = true; }), isVisible: () => visible,
    isDestroyed: () => false, on: vi.fn((name: string, fn: () => void) => { handlers[name] = fn; }), webContents, getBounds: () => bounds, setBounds: vi.fn((value: typeof bounds) => { bounds = value; }), setIgnoreMouseEvents: vi.fn() };
  const area = { x: 0, y: 0, width: 1440, height: 900 };
  const settings = { get: async () => null, update: vi.fn(async () => null) };
  const controller = createRecordingIndicator({
    BrowserWindow: vi.fn(function () { return win; }),
    screen: { getPrimaryDisplay: () => ({ workArea: area }), getDisplayMatching: () => ({ id: 1, workArea: area }), getDisplayNearestPoint: () => ({ id: 1, workArea: area }), getCursorScreenPoint: () => ({ x: 10, y: 10 }) },
    setIntervalFn: vi.fn(() => 1), clearIntervalFn: vi.fn(),
    setTimeoutFn: vi.fn((fn: () => void) => { timeout = fn; return 7; }), clearTimeoutFn: vi.fn(() => { timeout = null; }),
    filePath: 'overlay.html', preloadPath: 'indicator-preload.cjs', settings,
  });
  const last = () => webContents.send.mock.calls.filter(call => call[0] === 'recording:indicator-update').at(-1)?.[1];
  return { controller, win, webContents, last, settings, handlers, getBounds: () => bounds, expire: () => timeout?.(), hasTimer: () => Boolean(timeout) };
}

describe('a card on the floating bar', () => {
  it('opens above the resting bar and gives the space back when dismissed', () => {
    const { controller, win, webContents, last, getBounds } = setup();
    controller.setMode('resting');
    const onAccept = vi.fn(); const onDismiss = vi.fn();
    expect(controller.showPrompt({ title: 'Zoom meeting detected', body: 'Take notes?', accept: 'Take notes', onAccept, onDismiss })).toBe('shown');
    expect(getBounds()).toEqual({ x: 540, y: 772, width: 360, height: 112 });
    expect(last().prompt).toEqual({ title: 'Zoom meeting detected', body: 'Take notes?', accept: 'Take notes', side: 'above' });
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
    expect(controller.pollHover()).toBe(false);
    expect(controller.handleAction(webContents, 'prompt-dismiss')).toBe(true);
    expect(onDismiss).toHaveBeenCalledWith('dismissed');
    expect(onAccept).not.toHaveBeenCalled();
    expect(getBounds()).toEqual({ x: 696, y: 848, width: 48, height: 36 });
    expect(last().prompt).toBeNull();
    expect(controller.handleAction(webContents, 'prompt-accept')).toBe(false);
  });

  it('runs the action once and ignores other senders', () => {
    const { controller, webContents } = setup();
    controller.setMode('resting');
    const onAccept = vi.fn();
    controller.showPrompt({ title: 'Meeting detected', accept: 'Take notes', onAccept });
    expect(controller.handleAction({}, 'prompt-accept')).toBe(false);
    expect(controller.handleAction(webContents, 'prompt-accept')).toBe(true);
    expect(controller.handleAction(webContents, 'prompt-accept')).toBe(false);
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it('opens below a bar at the top of the screen and stays on screen at the edges', () => {
    const { controller, last, getBounds } = setup({ x: 12, y: 10, width: 48, height: 36 });
    controller.setMode('resting');
    controller.showPrompt({ title: 'Meeting detected' });
    expect(getBounds()).toEqual({ x: 4, y: 10, width: 360, height: 112 });
    expect(last().prompt).toMatchObject({ side: 'below', accept: '' });
  });

  it('waits for a dictation to finish, then appears', () => {
    const { controller, last, getBounds } = setup();
    controller.setMode('recording');
    expect(controller.showPrompt({ title: 'Teams meeting detected', accept: 'Take notes', onAccept: () => {} })).toBe('queued');
    expect(last().prompt).toBeNull();
    expect(getBounds().height).toBe(36);
    controller.setMode('processing');
    expect(controller.getPrompt()).toBeNull();
    controller.setMode('resting');
    expect(controller.getPrompt()).toMatchObject({ title: 'Teams meeting detected' });
    expect(getBounds().height).toBe(112);
  });

  it('steps aside when a dictation starts and returns afterwards', () => {
    const { controller, getBounds } = setup();
    controller.setMode('resting');
    controller.showPrompt({ title: 'Meeting detected' });
    controller.setMode('recording');
    expect(controller.getPrompt()).toBeNull();
    expect(getBounds()).toMatchObject({ width: 184, height: 36, y: 848 });
    controller.setMode('resting');
    expect(controller.getPrompt()).toMatchObject({ title: 'Meeting detected' });
  });

  it('shows while the bar is hidden at rest and hides the window again', () => {
    const { controller, win, expire } = setup();
    const onDismiss = vi.fn();
    controller.showPrompt({ title: 'Meeting detected', onDismiss }, { timeoutMs: 5000 });
    expect(win.showInactive).toHaveBeenCalled();
    expire();
    expect(onDismiss).toHaveBeenCalledWith('timeout');
    expect(controller.getPrompt()).toBeNull();
    expect(win.hide).toHaveBeenCalled();
  });

  it('does not save the enlarged window as a dragged position', () => {
    const { controller, handlers, settings } = setup();
    controller.setMode('resting');
    controller.showPrompt({ title: 'Meeting detected' });
    handlers.moved?.();
    expect(settings.update).not.toHaveBeenCalled();
    expect(controller.getCustomPosition()).toBeNull();
  });

  it('rejects a card without a title', () => {
    const { controller } = setup();
    expect(() => controller.showPrompt({ title: ' ' })).toThrow('Invalid indicator prompt');
  });

  it('a detected meeting reaches the card and accepting starts notes', async () => {
    const { controller, webContents } = setup();
    controller.setMode('resting');
    const onAccept = vi.fn();
    const detector = createMeetingDetector({
      getForeground: async () => ({ process: 'Zoom.exe', title: 'Zoom Meeting' }),
      notify: ({ title, onClick }: { title: string; onClick: () => void }) => controller.showPrompt({ title, body: 'Take notes with Harvionyx Flow?', accept: 'Take notes', onAccept: onClick }),
      onAccept,
    });
    await detector.check();
    expect(controller.getPrompt()).toMatchObject({ title: 'Zoom meeting detected', accept: 'Take notes' });
    controller.handleAction(webContents, 'prompt-accept');
    expect(onAccept).toHaveBeenCalledWith({ app: 'Zoom', title: 'Zoom Meeting' });
  });

});

describe('a card that must be answered (a ringing alarm)', () => {
  it('comes back after another card covers it and goes only when dismissed', () => {
    const { controller, webContents } = setup();
    controller.setMode('resting');
    const onDismiss = vi.fn();
    expect(controller.showPrompt({ title: 'Alarm', body: 'It is 7:00 AM.', accept: 'Dismiss', onAccept: onDismiss, onDismiss }, { timeoutMs: 0, sticky: true })).toBe('shown');
    // The spoken reply's Stop card replaces it, then is taken away when the voice ends.
    controller.showPrompt({ title: 'Syllorbit', body: 'This is your alarm.', accept: 'Stop', onAccept: () => undefined }, { timeoutMs: 0 });
    expect(controller.getPrompt()).toMatchObject({ accept: 'Stop' });
    controller.dismissPrompt();
    expect(controller.getPrompt()).toMatchObject({ title: 'Alarm', accept: 'Dismiss' });
    expect(onDismiss).not.toHaveBeenCalled();
    expect(controller.handleAction(webContents, 'prompt-accept')).toBe(true);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(controller.getPrompt()).toBeNull();
    expect(controller.hasStickyPrompt()).toBe(false);
  });

  it('waits through a dictation and returns when the bar is free', () => {
    const { controller } = setup();
    controller.setMode('resting');
    controller.showPrompt({ title: 'Alarm', body: 'It is 7:00 AM.', accept: 'Dismiss' }, { timeoutMs: 0, sticky: true });
    controller.setMode('recording');
    expect(controller.getPrompt()).toBeNull();
    controller.setMode('processing');
    controller.setMode('resting');
    expect(controller.getPrompt()).toMatchObject({ title: 'Alarm' });
    expect(controller.endSticky()).toBe(true);
    expect(controller.getPrompt()).toBeNull();
    controller.setMode('recording'); controller.setMode('resting');
    expect(controller.getPrompt()).toBeNull();
  });
});
