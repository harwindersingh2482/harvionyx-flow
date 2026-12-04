import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

function createElement() {
  return {
    hidden: false,
    dataset: {} as Record<string, string>,
    style: { setProperty: vi.fn() },
    listeners: {} as Record<string, () => void>,
    addEventListener(event: string, listener: () => void) { this.listeners[event] = listener; },
    appendChild: vi.fn(),
  };
}

describe('floating indicator renderer states', () => {
  it('keeps the resting indicator quiet, shows only two hover actions, and animates only on speech', () => {
    const elements = new Map(['bar', 'wave', 'start', 'ask-ai', 'stop', 'cancel'].map(id => [id, createElement()]));
    const wave = elements.get('wave')!;
    const document = { getElementById: (id: string) => elements.get(id)!, createElement };
    let onUpdate: ((payload: Record<string, unknown>) => void) | undefined;
    const window = { recordingIndicator: {
      onUpdate: (callback: typeof onUpdate) => { onUpdate = callback; },
      start: vi.fn(), askAI: vi.fn(), stop: vi.fn(), cancel: vi.fn(),
    } };
    const source = readFileSync(resolve(__dirname, '../electron/recording-indicator-renderer.js'), 'utf8');
    vm.runInNewContext(source, { document, window });
    const render = onUpdate!;

    render({ mode: 'resting', hovered: false, level: 0 });
    expect(elements.get('start')!.hidden).toBe(true);
    expect(elements.get('ask-ai')!.hidden).toBe(true);
    expect(wave.hidden).toBe(true);

    render({ mode: 'resting', hovered: true, level: 0 });
    expect(elements.get('start')!.hidden).toBe(false);
    expect(elements.get('ask-ai')!.hidden).toBe(false);
    expect(wave.hidden).toBe(true);

    render({ mode: 'recording', hovered: false, level: 0 });
    expect(elements.get('stop')!.hidden).toBe(false);
    expect(elements.get('cancel')!.hidden).toBe(false);
    expect(wave.hidden).toBe(false);
    expect(elements.get('bar')!.dataset.speaking).toBe('false');
    render({ mode: 'recording', hovered: false, level: 0.1 });
    render({ mode: 'recording', hovered: false, level: 0.1 });
    render({ mode: 'recording', hovered: false, level: 0.1 });
    expect(wave.hidden).toBe(false);
    expect(elements.get('bar')!.dataset.speaking).toBe('true');

    for (let i = 0; i < 12; i++) render({ mode: 'recording', hovered: false, level: 0 });
    expect(wave.hidden).toBe(false);
    expect(elements.get('bar')!.dataset.speaking).toBe('false');
    render({ mode: 'resting', hovered: false, level: 0 });
    expect(wave.hidden).toBe(true);

    render({ mode: 'processing', hovered: false, level: 0 });
    expect(elements.get('bar')!.dataset.mode).toBe('processing');
    expect(elements.get('bar')!.dataset.speaking).toBe('false');
    expect(wave.hidden).toBe(true);
    expect(elements.get('stop')!.hidden).toBe(true);
    expect(elements.get('cancel')!.hidden).toBe(true);
  });
});
