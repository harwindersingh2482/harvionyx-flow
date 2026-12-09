import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createSettingsStore } = require('../electron/settings-store.cjs') as {
  createSettingsStore: (filePath: string, io: Record<string, unknown>) => {
    get: () => Promise<Record<string, unknown>>;
    update: (patch: Record<string, unknown>) => Promise<Record<string, unknown>>;
  };
};

describe('application settings store', () => {
  let files: Map<string, string>;
  let store: ReturnType<typeof createSettingsStore>;

  beforeEach(() => {
    files = new Map();
    const io = {
      mkdir: vi.fn(async () => undefined),
      readFile: vi.fn(async (name: string) => {
        if (!files.has(name)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        return files.get(name)!;
      }),
      writeFile: vi.fn(async (name: string, value: string) => { files.set(name, value); }),
      rename: vi.fn(async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); }),
    };
    store = createSettingsStore('settings.json', io);
  });

  it('persists language, formatting, theme, and custom vocabulary through validated updates', async () => {
    await store.update({ language: 'en', formatting: 'clean', theme: 'light', vocabulary: ['Whisper', 'Harvionyx'] });
    const loaded = await store.get();
    expect(loaded).toMatchObject({ language: 'en', formatting: 'clean', theme: 'light', vocabulary: ['Whisper', 'Harvionyx'], shortcut: 'CapsLock' });
  });

  it('rejects unknown settings and bounds user supplied vocabulary', async () => {
    await expect(store.update({ apiKey: 'secret' })).rejects.toThrow(/unsupported settings/i);
    await expect(store.update({ vocabulary: ['x'.repeat(81)] })).rejects.toThrow(/vocabulary/i);
    await expect(store.update({ language: 'unknown-language' })).rejects.toThrow(/language/i);
  });

  it('persists hold or toggle mode with a custom accelerator', async () => {
    await store.update({ shortcut: 'Alt+F12', shortcutMode: 'toggle' });
    expect(await store.get()).toMatchObject({ shortcut: 'Alt+F12', shortcutMode: 'toggle' });
    await expect(store.update({ shortcut: 'CapsLock', shortcutMode: 'toggle' })).rejects.toThrow(/shortcut/i);
  });

  it('persists Windows startup, tray, and idle floating bar preferences', async () => {
    const result = await store.update({ launchAtLogin: true, closeToTray: false, showFloatingBarAtRest: true });
    expect(result).toMatchObject({ launchAtLogin: true, closeToTray: false, showFloatingBarAtRest: true });
    expect(await store.get()).toMatchObject({ launchAtLogin: true, closeToTray: false, showFloatingBarAtRest: true });
    await expect(store.update({ showFloatingBarAtRest: 'yes' })).rejects.toThrow(/background behavior/i);
  });

  it('defaults system audio mute on during recording and preserves the reversible user choice', async () => {
    expect(await store.get()).toMatchObject({ muteSystemAudioWhileRecording: true });
    await store.update({ muteSystemAudioWhileRecording: false });
    expect(await store.get()).toMatchObject({ muteSystemAudioWhileRecording: false });
    await expect(store.update({ muteSystemAudioWhileRecording: 'yes' })).rejects.toThrow(/background behavior/i);
  });

  it('keeps spoken AI command mode opt-in and persists the user choice', async () => {
    expect(await store.get()).toMatchObject({ aiCommandShortcutEnabled: false });
    await store.update({ aiCommandShortcutEnabled: true });
    expect(await store.get()).toMatchObject({ aiCommandShortcutEnabled: true });
    await expect(store.update({ aiCommandShortcutEnabled: 'yes' })).rejects.toThrow(/AI command shortcut/i);
  });

  it('defaults emoji conversion on and validates the command silence timeout', async () => {
    expect(await store.get()).toMatchObject({ spokenEmojisEnabled: true, aiCommandSilenceSeconds: 3 });
    await store.update({ spokenEmojisEnabled: false, aiCommandSilenceSeconds: 5 });
    expect(await store.get()).toMatchObject({ spokenEmojisEnabled: false, aiCommandSilenceSeconds: 5 });
    await expect(store.update({ aiCommandSilenceSeconds: 4 })).rejects.toThrow(/silence/i);
  });

  it('migrates previously saved toggle accelerators without resetting them', async () => {
    files.set('settings.json', JSON.stringify({ shortcut: 'Control+Shift+Space' }));
    expect(await store.get()).toMatchObject({ shortcut: 'Control+Shift+Space', shortcutMode: 'toggle' });
  });

  it('persists floating bar position and custom shortcut key preferences', async () => {
    const updated = await store.update({
      floatingBarPosition: { x: 350, y: 120 },
      dictationShortcutKey: 'F8',
      aiCommandShortcutKey: 'Alt+F8',
    });
    expect(updated).toMatchObject({
      floatingBarPosition: { x: 350, y: 120 },
      dictationShortcutKey: 'F8',
      aiCommandShortcutKey: 'Alt+F8',
    });
    await expect(store.update({ floatingBarPosition: 'invalid' })).rejects.toThrow(/floating bar position/i);
    await expect(store.update({ dictationShortcutKey: 'x'.repeat(81) })).rejects.toThrow(/dictation shortcut key/i);
    await expect(store.update({ aiCommandShortcutKey: 'x'.repeat(81) })).rejects.toThrow(/AI command shortcut key/i);
  });
});

describe('Syllorbit privacy defaults and upgrade behaviour', () => {
  function memoryStore(initial?: Record<string, unknown>) {
    const files = new Map<string, string>();
    if (initial) files.set('settings.json', JSON.stringify(initial));
    const io = {
      mkdir: async () => undefined,
      readFile: async (name: string) => { if (!files.has(name)) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return files.get(name)!; },
      writeFile: async (name: string, value: string) => { files.set(name, value); },
      rename: async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); },
    };
    return { store: createSettingsStore('settings.json', io), files };
  }

  it('a fresh install keeps no audio, follows the system theme and stays fully local', async () => {
    const settings = await memoryStore().store.get();
    expect(settings).toMatchObject({ saveRecordings: false, saveHistory: true, retentionDays: 0, theme: 'system', transcriptionEngine: 'local', aiProviderId: '', transcriptionProviderId: '', launchAtLogin: false });
  });

  it('an existing Harvionyx Flow user keeps the behaviour they had before the upgrade', async () => {
    const settings = await memoryStore({ shortcut: 'CapsLock', vocabulary: ['Harvionyx'] }).store.get();
    expect(settings).toMatchObject({ saveRecordings: true, theme: 'dark', saveHistory: true, retentionDays: 0 });
    const explicit = await memoryStore({ saveRecordings: false, theme: 'light' }).store.get();
    expect(explicit).toMatchObject({ saveRecordings: false, theme: 'light' });
  });

  it('keeps the legacy behaviour after an existing user changes an unrelated setting', async () => {
    const { store } = memoryStore({ shortcut: 'CapsLock' });
    await store.update({ language: 'en' });
    expect(await store.get()).toMatchObject({ saveRecordings: true, theme: 'dark' });
  });

  it('validates the new privacy and appearance settings', async () => {
    const { store } = memoryStore();
    await expect(store.update({ theme: 'system', saveHistory: false, retentionDays: 30 })).resolves.toMatchObject({ theme: 'system', saveHistory: false, retentionDays: 30 });
    await expect(store.update({ retentionDays: 13 })).rejects.toThrow(/retention/i);
    await expect(store.update({ saveHistory: 'no' })).rejects.toThrow(/history/i);
    await expect(store.update({ theme: 'neon' })).rejects.toThrow(/theme/i);
  });
});
