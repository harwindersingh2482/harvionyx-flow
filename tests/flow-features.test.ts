import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { applyBacktrack } = require('../electron/backtrack.cjs');
const { learnCorrections } = require('../electron/correction-learning.cjs');
const { extractContextTerms, isIdentifier } = require('../electron/context-terms.cjs');
const { applyCaseCommands, joinKnownIdentifiers, isCodeEditor, tidyForCode } = require('../electron/code-dictation.cjs');
const { listTransforms, resolveTransform } = require('../electron/transforms.cjs');
const { createScratchpadStore } = require('../electron/scratchpad-store.cjs');
const { createSettingsStore } = require('../electron/settings-store.cjs');
const { createFlowFeatures, languageLabel } = require('../electron/flow-features.cjs');

function memoryIO() {
  const files = new Map<string, string>();
  return {
    files,
    mkdir: vi.fn(async () => undefined),
    readFile: vi.fn(async (name: string) => { if (!files.has(name)) throw Object.assign(new Error('missing'), { code: 'ENOENT' }); return files.get(name)!; }),
    writeFile: vi.fn(async (name: string, value: string) => { files.set(name, value); }),
    rename: vi.fn(async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); }),
  };
}

describe('backtrack', () => {
  it.each([
    ['meet at 2, actually 3 pm', 'meet at 3 pm'],
    ['meet Tuesday, no, Wednesday', 'meet Wednesday'],
    ['five, no, six', 'six'],
  ])('keeps the correction in %s', (input, output) => { expect(applyBacktrack(input)).toBe(output); });
  it.each(['I actually like it', 'It was good, actually it was great', 'No problem at all'])('leaves ordinary speech alone: %s', input => {
    expect(applyBacktrack(input)).toBe(input);
  });
});

describe('correction learning', () => {
  it('learns a respelled name from the edited field', () => {
    expect(learnCorrections('Thanks Jon, see you at Harvey onyx tomorrow', 'Thanks John, see you at Harvionyx tomorrow', [])).toEqual(expect.arrayContaining([{ from: 'Jon', to: 'John' }, { from: 'Harvey onyx', to: 'Harvionyx' }]));
  });
  it('ignores heavy rewrites', () => {
    expect(learnCorrections('please send the report today', 'Completely different text the user wrote instead here', [])).toEqual([]);
  });
});

describe('screen context terms', () => {
  it('pulls identifiers, acronyms and names but not ordinary words', () => {
    const terms = extractContextTerms('const userProfileId = getUser(); // Ask Priya about the OAuth flow and max_retries');
    expect(terms).toEqual(expect.arrayContaining(['userProfileId', 'Priya', 'OAuth', 'max_retries']));
    expect(terms).not.toContain('about');
    expect(isIdentifier('userId')).toBe(true);
    expect(isIdentifier('hello')).toBe(false);
  });
});

describe('developer mode', () => {
  it('applies spoken case commands and stops at connector words', () => {
    expect(applyCaseCommands('set camel case user profile id to 5')).toBe('set userProfileId to 5');
    expect(applyCaseCommands('snake case max retries equals 3')).toBe('max_retries equals 3');
    expect(applyCaseCommands('pascal case order item end case please')).toBe('OrderItem please');
    expect(applyCaseCommands('constant case max size')).toBe('MAX_SIZE');
  });
  it('joins words into identifiers that appear on screen', () => {
    expect(joinKnownIdentifiers('rename the user id field', ['userId'])).toBe('rename the userId field');
    expect(isCodeEditor('Code.exe')).toBe(true);
    expect(isCodeEditor('chrome', 'Inbox')).toBe(false);
    expect(tidyForCode('userId.')).toBe('userId');
  });
});

describe('transforms', () => {
  it('lists built-ins first and resolves custom ones', () => {
    const custom = [{ id: 'custom-a', name: 'Reply', prompt: 'Write a reply' }];
    const list = listTransforms(custom);
    expect(list[0]).toMatchObject({ id: 'polish', builtin: true });
    expect(list.at(-1)).toMatchObject({ id: 'custom-a', builtin: false });
    expect(resolveTransform('custom-a', custom).prompt).toBe('Write a reply');
    expect(resolveTransform('missing', custom)).toBeNull();
  });
});

describe('scratchpad store', () => {
  it('creates, updates, lists newest first and deletes notes', async () => {
    const io = memoryIO();
    const store = createScratchpadStore('C:\\data\\scratchpad.json', io);
    const first = await store.save({ title: 'One', text: 'first' });
    await new Promise(resolve => setTimeout(resolve, 5));
    const second = await store.save({ title: 'Two', text: 'second' });
    await store.save({ id: first.id, title: 'One', text: 'first, edited' });
    const list = await store.list();
    expect(list.map((note: { id: string }) => note.id)).toEqual([first.id, second.id]);
    expect(list[0].text).toBe('first, edited');
    expect(await store.remove(second.id)).toBe(true);
    expect(await store.list()).toHaveLength(1);
  });
});

describe('settings for the new features', () => {
  it('has safe defaults and rejects bad transforms and samples', async () => {
    const store = createSettingsStore('C:\\data\\settings.json', memoryIO());
    const defaults = await store.get();
    expect(defaults).toMatchObject({ backtrack: true, autoLearnWords: true, contextAwareness: true, contextToAI: false, escToCancel: true, defaultTransformId: 'polish' });
    const next = await store.update({ styleSamples: { email: ['Hi team,\nQuick update.'] }, transforms: [{ id: 'custom-x1', name: 'Short', prompt: 'Make it short' }] });
    expect(next.styleSamples).toMatchObject({ email: ['Hi team,\nQuick update.'], messaging: [] });
    await expect(store.update({ transforms: [{ id: 'bad id', name: 'x', prompt: 'y' }] })).rejects.toThrow();
    await expect(store.update({ styleSamples: { email: ['a', 'b', 'c', 'd'] } })).rejects.toThrow();
    await expect(store.update({ contextToAI: 'yes' })).rejects.toThrow();
  });
});

function featureHarness(overrides: Record<string, unknown> = {}) {
  let prefs: Record<string, any> = { vocabulary: [], replacements: [], learnedWords: [], transforms: [], defaultTransformId: 'polish', aiProviderId: 'p1', language: 'auto', preferredLanguages: ['en', 'hi'], contextAwareness: true, autoLearnWords: true, escToCancel: true };
  const timers: (() => Promise<void> | void)[] = [];
  const shortcuts = new Map<string, () => void>();
  const deps = {
    globalShortcut: { register: vi.fn((key: string, fn: () => void) => { shortcuts.set(key, fn); return true; }), unregister: vi.fn((key: string) => { shortcuts.delete(key); }) },
    readContext: vi.fn(async () => ({ process: 'slack', title: 'chat', text: 'Thanks John, see you', password: false })),
    sendUndo: vi.fn(async () => undefined),
    textInserter: { insert: vi.fn(async () => ({ inserted: true })) },
    pipeline: { lastText: vi.fn(() => 'Thanks Jon, see you'), lastHistoryId: vi.fn(() => 'h1'), lastUnpolished: vi.fn(() => null), rememberText: vi.fn(), clearUnpolished: vi.fn(), setUnpolished: vi.fn() },
    getSettings: vi.fn(async () => prefs),
    updateSettings: vi.fn(async (patch: Record<string, unknown>) => { prefs = { ...prefs, ...patch }; return prefs; }),
    getHistory: () => ({ noteCorrections: vi.fn(async () => undefined), append: vi.fn(async () => ({})) }),
    scratchpad: () => null,
    rewrite: vi.fn(async () => ({ text: 'Polished text.' })),
    captureSelection: vi.fn(async () => ({ text: 'rough text', context: { appName: 'slack', category: 'work', style: 'formal' } })),
    indicator: { setMode: vi.fn(), getMode: vi.fn(() => 'processing'), setLanguage: vi.fn() },
    notify: vi.fn(),
    sendToRenderer: vi.fn(),
    sendRecordingCommand: vi.fn(),
    showScratchpad: vi.fn(),
    setTimeoutFn: (fn: () => void) => { timers.push(fn); return { unref() {} }; },
    clearTimeoutFn: () => undefined,
    ...overrides,
  };
  const features = createFlowFeatures(deps);
  return { features, deps, timers, shortcuts, prefs: () => prefs };
}

describe('flow features', () => {
  it('learns a corrected word after insertion and tells the window', async () => {
    const { features, deps, timers, prefs } = featureHarness();
    features.configure(await deps.getSettings());
    await features.afterInsert('Thanks Jon, see you');
    expect(timers).toHaveLength(3);
    await timers[0]();
    expect(prefs().learnedWords[0]).toMatchObject({ from: 'Jon', to: 'John', app: 'slack' });
    expect(prefs().vocabulary).toContain('John');
    expect(deps.sendToRenderer).toHaveBeenCalledWith('flow:event', expect.objectContaining({ type: 'learned', words: [{ from: 'Jon', to: 'John' }] }));
    await features.undoLearned('Jon', 'John');
    expect(prefs().learnedWords).toEqual([]);
    expect(prefs().replacements).toEqual([]);
  });

  it('never learns from password fields', async () => {
    const { features, deps, timers } = featureHarness({ readContext: vi.fn(async () => ({ process: 'chrome', text: '', password: true })) });
    features.configure(await deps.getSettings());
    await features.afterInsert('Thanks Jon, see you');
    expect(timers).toHaveLength(0);
  });

  it('skips screen context when the field is a password', async () => {
    const { features } = featureHarness({ readContext: vi.fn(async () => ({ process: 'chrome', text: 'secret', password: true })) });
    await features.captureContext();
    expect(features.takeScreenContext()).toBeNull();
  });

  it('registers Esc while recording and offers undo', async () => {
    const { features, deps, shortcuts } = featureHarness();
    features.configure(await deps.getSettings());
    features.onIndicatorState('recording', 'dictation');
    expect(shortcuts.has('Escape')).toBe(true);
    shortcuts.get('Escape')!();
    expect(deps.sendRecordingCommand).toHaveBeenCalledWith('cancel');
    const note = deps.notify.mock.calls.at(-1)![0];
    note.onClick();
    expect(deps.sendRecordingCommand).toHaveBeenLastCalledWith('undo-cancel');
    features.onIndicatorState('processing', 'dictation');
    expect(shortcuts.has('Escape')).toBe(false);
  });

  it('undoes the last AI edit by inserting the original words', async () => {
    const { features, deps } = featureHarness({ setTimeoutFn: setTimeout });
    deps.pipeline.lastUnpolished.mockReturnValue({ polished: 'Thanks Jon, see you', original: 'thanks jon see you' } as never);
    const result = await features.undoAIEdit();
    expect(result).toEqual({ undone: true });
    expect(deps.sendUndo).toHaveBeenCalled();
    expect(deps.textInserter.insert).toHaveBeenCalledWith('thanks jon see you');
  });

  it('transforms the selection with the default transform', async () => {
    const { features, deps } = featureHarness();
    const result = await features.transformSelection();
    expect(deps.rewrite).toHaveBeenCalledWith('p1', 'rough text', 'transform', expect.objectContaining({ instruction: expect.any(String) }));
    expect(result).toMatchObject({ inserted: true, text: 'Polished text.' });
    expect(deps.pipeline.setUnpolished).toHaveBeenCalledWith({ polished: 'Polished text.', original: 'rough text' });
  });

  it('cycles the floating-bar language through preferred languages', async () => {
    const { features, deps, prefs } = featureHarness();
    expect(await features.cycleLanguage()).toBe('en');
    expect(await features.cycleLanguage()).toBe('hi');
    expect(await features.cycleLanguage()).toBe('auto');
    expect(prefs().language).toBe('auto');
    expect(deps.indicator.setLanguage).toHaveBeenLastCalledWith('AUTO');
    expect(languageLabel('hi')).toBe('HI');
  });
});
