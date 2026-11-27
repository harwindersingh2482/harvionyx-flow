import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { createRecordingIndicator } = require('../electron/recording-indicator.cjs') as {
  createRecordingIndicator: (options: Record<string, unknown>) => {
    setMode: (mode: string) => string;
    handleAction: (sender: unknown, action: string) => boolean;
  };
};

function indicator() {
  const webContents = Object.assign(new EventEmitter(), { send: vi.fn() });
  let bounds = { x: 0, y: 0, width: 184, height: 36 };
  const win = { close: vi.fn(), hide: vi.fn(), loadFile: vi.fn(), showInactive: vi.fn(), isVisible: () => true, isDestroyed: () => false, on: vi.fn(), webContents, getBounds: () => bounds, setBounds: vi.fn((value: typeof bounds) => { bounds = value; }), setIgnoreMouseEvents: vi.fn() };
  const onAction = vi.fn();
  const controller = createRecordingIndicator({
    BrowserWindow: vi.fn(function () { return win; }),
    screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }), getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }), getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
    setIntervalFn: () => 1, clearIntervalFn: vi.fn(), filePath: 'overlay.html', preloadPath: 'indicator-preload.cjs', onAction,
  });
  return { controller, webContents, onAction };
}

describe('floating bar Notes action', () => {
  it('starts a note from the resting bar only', () => {
    const { controller, webContents, onAction } = indicator();
    controller.setMode('resting');
    expect(controller.handleAction(webContents, 'notes')).toBe(true);
    expect(onAction).toHaveBeenLastCalledWith('notes');
    controller.setMode('recording');
    expect(controller.handleAction(webContents, 'notes')).toBe(false);
    expect(controller.handleAction({}, 'notes')).toBe(false);
  });

  it('has an accessible Notes button in the overlay markup', () => {
    const html = readFileSync(resolve(__dirname, '../overlay.html'), 'utf8');
    expect(html).toMatch(/<button id="note" type="button" aria-label="Start a meeting note"/);
    expect(html).toContain('grid-template-columns: 24px 24px 24px');
  });

  it('shows the Notes button with the other hover actions and sends the action on click', () => {
    const make = () => ({ hidden: false, dataset: {} as Record<string, string>, style: { setProperty: vi.fn() }, listeners: {} as Record<string, () => void>, addEventListener(event: string, listener: () => void) { this.listeners[event] = listener; }, appendChild: vi.fn() });
    const elements = new Map(['bar', 'wave', 'start', 'ask-ai', 'note', 'stop', 'cancel'].map(id => [id, make()]));
    let onUpdate: ((payload: Record<string, unknown>) => void) | undefined;
    const api = { onUpdate: (callback: typeof onUpdate) => { onUpdate = callback; }, start: vi.fn(), askAI: vi.fn(), notes: vi.fn(), stop: vi.fn(), cancel: vi.fn() };
    const source = readFileSync(resolve(__dirname, '../electron/recording-indicator-renderer.js'), 'utf8');
    vm.runInNewContext(source, { document: { getElementById: (id: string) => elements.get(id), createElement: make }, window: { recordingIndicator: api } });
    const note = elements.get('note')!;
    onUpdate!({ mode: 'resting', hovered: false, level: 0 });
    expect(note.hidden).toBe(true);
    expect(elements.get('bar')!.dataset.notes).toBe('false');
    onUpdate!({ mode: 'resting', hovered: true, level: 0 });
    expect(note.hidden).toBe(false);
    expect(elements.get('bar')!.dataset.notes).toBe('true');
    onUpdate!({ mode: 'recording', hovered: true, level: 0.2 });
    expect(note.hidden).toBe(true);
    note.listeners.click();
    expect(api.notes).toHaveBeenCalledOnce();
  });

  it('exposes the notes action from the indicator preload', () => {
    const send = vi.fn();
    let exposed: Record<string, () => void> = {};
    const source = readFileSync(resolve(__dirname, '../electron/indicator-preload.cjs'), 'utf8');
    const electron = { contextBridge: { exposeInMainWorld: (_name: string, api: typeof exposed) => { exposed = api; } }, ipcRenderer: { send, on: vi.fn(), removeListener: vi.fn() } };
    vm.runInNewContext(source, { require: (name: string) => { if (name !== 'electron') throw new Error(name); return electron; } });
    exposed.notes();
    expect(send).toHaveBeenCalledWith('recording:indicator-action', 'notes');
  });

  it('exposes a validated window layout switch from the main preload', () => {
    const invoke = vi.fn(async () => ({ mode: 'normal' }));
    let exposed: Record<string, (mode: string) => unknown> = {};
    const source = readFileSync(resolve(__dirname, '../electron/preload.cjs'), 'utf8');
    const ipcRenderer = new Proxy({ invoke, send: vi.fn(), on: vi.fn(), removeListener: vi.fn() }, { get: (target, key) => (target as Record<string | symbol, unknown>)[key] ?? vi.fn() });
    const electron = { contextBridge: { exposeInMainWorld: (name: string, api: typeof exposed) => { if (name === 'flow') exposed = api; } }, ipcRenderer, webUtils: { getPathForFile: vi.fn() } };
    vm.runInNewContext(source, { require: (name: string) => (name === 'electron' ? electron : require(name)), process: { platform: 'win32', versions: process.versions, env: {} }, console });
    exposed.setWindowLayout('normal');
    expect(invoke).toHaveBeenCalledWith('window:layout', 'normal');
    expect(() => exposed.setWindowLayout('fullscreen')).toThrow('Invalid window layout');
  });
});
