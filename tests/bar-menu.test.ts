// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { createMeetingWatch } from '../src/ui/meeting-watch';

const require = createRequire(import.meta.url);
const { buildBarMenu, cleanMicrophones, languageName } = require('../electron/bar-menu.cjs');
const { createRecordingIndicator } = require('../electron/recording-indicator.cjs');
const { createMeetingDetector } = require('../electron/meeting-detect.cjs');
const { DEFAULTS } = require('../electron/settings-store.cjs');

type Item = { label?: string; type?: string; checked?: boolean; click?: () => void; submenu?: Item[] };

function setup() {
  const webContents = Object.assign(new EventEmitter(), { send: vi.fn() });
  let visible = false;
  let bounds = { x: 696, y: 848, width: 48, height: 36 };
  const timers = new Map<number, () => void>(); let nextTimer = 1;
  const handlers: Record<string, (event?: { preventDefault: () => void }) => void> = {};
  const win = { close: vi.fn(), hide: vi.fn(() => { visible = false; }), loadFile: vi.fn(), showInactive: vi.fn(() => { visible = true; }), isVisible: () => visible,
    isDestroyed: () => false, on: vi.fn((name: string, fn: () => void) => { handlers[name] = fn; }), webContents, getBounds: () => bounds, setBounds: vi.fn((value: typeof bounds) => { bounds = value; }), setIgnoreMouseEvents: vi.fn() };
  const area = { x: 0, y: 0, width: 1440, height: 900 };
  const onAction = vi.fn();
  const controller = createRecordingIndicator({
    BrowserWindow: vi.fn(function () { return win; }),
    screen: { getPrimaryDisplay: () => ({ workArea: area }), getDisplayMatching: () => ({ id: 1, workArea: area }), getDisplayNearestPoint: () => ({ id: 1, workArea: area }), getCursorScreenPoint: () => ({ x: 10, y: 10 }) },
    setIntervalFn: vi.fn(() => 1), clearIntervalFn: vi.fn(),
    setTimeoutFn: vi.fn((fn: () => void) => { timers.set(nextTimer, fn); return nextTimer++; }), clearTimeoutFn: vi.fn((id: number) => { timers.delete(id); }),
    filePath: 'overlay.html', preloadPath: 'indicator-preload.cjs', settings: { get: async () => null, update: vi.fn(async () => null) }, onAction,
  });
  return { controller, win, webContents, handlers, onAction, expire: () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } }, isVisible: () => visible };
}

describe('the floating bar menu', () => {
  it('lists dictation, notes, microphones, languages and hide', () => {
    const handlers = { start: vi.fn(), askAI: vi.fn(), notes: vi.fn(), microphone: vi.fn(), language: vi.fn(), hide: vi.fn(), open: vi.fn() };
    const menu: Item[] = buildBarMenu({ language: 'hi', languages: ['auto', 'en', 'hi'], microphones: [{ deviceId: 'a', label: 'Headset' }, { deviceId: 'b', label: 'Webcam' }], microphoneId: 'b', handlers });
    expect(menu.map(item => item.label || item.type)).toEqual(['Start dictation', 'Ask AI', 'Take meeting notes', 'separator', 'Microphone', 'Language', 'separator', 'Hide for 1 hour', 'Open Harvionyx Flow']);
    const mics = menu[4].submenu!;
    expect(mics.map(item => [item.label, item.checked])).toEqual([['Default microphone', false], ['Headset', false], ['Webcam', true]]);
    mics[1].click!(); mics[0].click!();
    expect(handlers.microphone.mock.calls).toEqual([['a'], ['']]);
    const langs = menu[5].submenu!;
    expect(langs.map(item => [item.label, item.checked])).toEqual([['Auto-detect', false], ['English', false], ['Hindi', true]]);
    langs[1].click!();
    expect(handlers.language).toHaveBeenCalledWith('en');
    menu[0].click!(); menu[2].click!(); menu[7].click!(); menu[8].click!();
    expect(handlers.start).toHaveBeenCalledTimes(1);
    expect(handlers.notes).toHaveBeenCalledTimes(1);
    expect(handlers.hide).toHaveBeenCalledTimes(1);
    expect(handlers.open).toHaveBeenCalledTimes(1);
  });

  it('offers the selected-text menu when the app can open it', () => {
    const handlers = { textMenu: vi.fn() };
    const menu: Item[] = buildBarMenu({ handlers });
    expect(menu.map(item => item.label || item.type).slice(0, 6)).toEqual(['Start dictation', 'Ask AI', 'Take meeting notes', 'separator', 'Selected text: reply, summarise, read aloud…', 'separator']);
    menu[4].click!();
    expect(handlers.textMenu).toHaveBeenCalledTimes(1);
    expect(buildBarMenu({ mode: 'recording', handlers }).map((item: Item) => item.label)).toEqual(['Stop and insert', 'Cancel dictation']);
  });

  it('falls back to the default microphone when the saved one is unplugged', () => {
    const menu: Item[] = buildBarMenu({ microphones: [{ deviceId: 'a', label: 'Headset' }], microphoneId: 'gone' });
    expect(menu[4].submenu!.map(item => item.checked)).toEqual([true, false]);
  });

  it('offers only stop and cancel while dictating, and survives a failing handler', () => {
    const stop = vi.fn(() => { throw new Error('boom'); });
    const menu: Item[] = buildBarMenu({ mode: 'recording', handlers: { stop } });
    expect(menu.map(item => item.label)).toEqual(['Stop and insert', 'Cancel dictation']);
    expect(() => menu[0].click!()).not.toThrow();
    expect(() => menu[1].click!()).not.toThrow();
  });

  it('keeps the reported microphone list short and well formed', () => {
    expect(cleanMicrophones([{ deviceId: 'a', label: '  USB mic ' }, { deviceId: 'a', label: 'again' }, { deviceId: '', label: 'x' }, null, { deviceId: 'b', label: '' }, 'junk'])).toEqual([{ deviceId: 'a', label: 'USB mic' }, { deviceId: 'b', label: 'Microphone 2' }]);
    expect(cleanMicrophones('nope')).toEqual([]);
    expect(cleanMicrophones(Array.from({ length: 40 }, (_, i) => ({ deviceId: `d${i}`, label: `M${i}` })))).toHaveLength(24);
    expect(languageName('auto')).toBe('Auto-detect');
  });

  it('opens from a right-click on a button or on the drag area', () => {
    const { controller, webContents, handlers, onAction } = setup();
    expect(controller.handleAction(webContents, 'menu')).toBe(false);
    controller.setMode('resting');
    expect(controller.handleAction({}, 'menu')).toBe(false);
    expect(controller.handleAction(webContents, 'menu')).toBe(true);
    const preventDefault = vi.fn();
    handlers['system-context-menu']({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(onAction.mock.calls).toEqual([['menu']]);
    controller.setMode('processing');
    expect(controller.handleAction(webContents, 'menu')).toBe(false);
  });

  it('pops the menu up on the bar window', () => {
    const { controller, win } = setup();
    const popup = vi.fn();
    expect(controller.popupMenu({ popup })).toBe(false);
    controller.setMode('resting');
    expect(controller.popupMenu({ popup })).toBe(true);
    expect(popup).toHaveBeenCalledWith({ window: win });
    expect(controller.popupMenu(null)).toBe(false);
  });

  it('hides for an hour, still shows a recording and a card, and comes back', () => {
    const { controller, expire, isVisible } = setup();
    controller.setMode('resting');
    expect(isVisible()).toBe(true);
    expect(controller.hideAtRest()).toBe('hidden');
    expect(isVisible()).toBe(false);
    expect(controller.isHiddenAtRest()).toBe(true);
    expect(controller.setMode('recording')).toBe('recording');
    expect(isVisible()).toBe(true);
    expect(controller.setMode('resting')).toBe('hidden');
    expect(controller.showPrompt({ title: 'Zoom meeting detected', accept: 'Take notes' })).toBe('shown');
    expect(isVisible()).toBe(true);
    controller.dismissPrompt();
    expect(isVisible()).toBe(false);
    expire();
    expect(controller.isHiddenAtRest()).toBe(false);
    expect(controller.getMode()).toBe('resting');
    expect(isVisible()).toBe(true);
  });

  it('can be shown again early', () => {
    const { controller } = setup();
    controller.setMode('resting');
    controller.hideAtRest();
    expect(controller.showAtRest()).toBe('resting');
    controller.setMode('hidden');
    controller.hideAtRest();
    expect(controller.showAtRest()).toBe('hidden');
  });
});

describe('Notetaker additions', () => {
  it('has safe defaults for the new settings', () => {
    expect(DEFAULTS.meetingAutoStart).toBe(false);
    expect(DEFAULTS.microphoneId).toBe('');
  });

  it('tells the notice which meeting app was found', async () => {
    const notify = vi.fn();
    const detector = createMeetingDetector({ getForeground: async () => ({ process: 'Zoom.exe', title: 'Zoom Meeting' }), notify, onAccept: vi.fn() });
    await detector.check();
    expect(notify.mock.calls[0][0].found).toEqual({ app: 'Zoom', title: 'Zoom Meeting' });
  });

  it('reports a microphone that sends nothing, once', () => {
    const watch = createMeetingWatch();
    const seen: string[] = [];
    for (let s = 0; s <= 40; s++) seen.push(...watch.tick({ seconds: s, mic: 0, pc: 0.4, rawMic: 0 }));
    expect(seen).toEqual(['mic-silent']);
    expect(watch.isMicSilent()).toBe(true);
    watch.tick({ seconds: 41, mic: 0.3, pc: 0, rawMic: 0.05 });
    expect(watch.isMicSilent()).toBe(false);
  });

  it('does not call a quiet but live microphone silent', () => {
    const watch = createMeetingWatch();
    const seen: string[] = [];
    for (let s = 0; s <= 40; s++) seen.push(...watch.tick({ seconds: s, mic: 0.007, pc: 0.4, rawMic: 0.001 }));
    expect(seen).toEqual([]);
  });

  it('asks after five quiet minutes, and again only after sound returns', () => {
    const watch = createMeetingWatch();
    const seen: Array<[number, string]> = [];
    const run = (from: number, to: number, level: number) => { for (let s = from; s <= to; s++) for (const n of watch.tick({ seconds: s, mic: level, pc: 0, rawMic: 0.01 })) seen.push([s, n]); };
    run(0, 60, 0.5); run(61, 700, 0); run(701, 705, 0.5); run(706, 1100, 0);
    expect(seen).toEqual([[360, 'quiet'], [1005, 'quiet']]);
  });

  it('ignores paused time', () => {
    const watch = createMeetingWatch();
    expect(watch.tick({ seconds: 5000, mic: 0, pc: 0, rawMic: 0, paused: true })).toEqual([]);
  });

  it('warns ten minutes before the limit and then stops', () => {
    const watch = createMeetingWatch({ quietSeconds: 1e9 });
    const tick = (seconds: number) => watch.tick({ seconds, mic: 0.5, pc: 0, rawMic: 0.01 });
    expect(tick(100)).toEqual([]);
    expect(tick(4 * 3600 - 600)).toEqual(['limit-soon']);
    expect(tick(4 * 3600 - 300)).toEqual([]);
    expect(tick(4 * 3600)).toEqual(['limit']);
    expect(tick(4 * 3600 + 1)).toEqual([]);
  });
});
