import { describe, expect, it } from 'vitest';
import { acceleratorFromKeyboardEvent, isMouseShortcut, mouseShortcutFromButton } from '../src/shortcuts/shortcut-capture';

describe('shortcut capture', () => {
  it('normalizes common modifier shortcuts into Electron accelerator syntax', () => {
    expect(acceleratorFromKeyboardEvent({ key: ' ', code: 'Space', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false })).toBe('Control+Shift+Space');
    expect(acceleratorFromKeyboardEvent({ key: 'k', code: 'KeyK', ctrlKey: true, shiftKey: false, altKey: true, metaKey: false })).toBe('Control+Alt+K');
    expect(acceleratorFromKeyboardEvent({ key: 'F9', code: 'F9', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })).toBe('Control+F9');
  });

  it('ignores bare keys, modifier-only presses, and Escape', () => {
    expect(acceleratorFromKeyboardEvent({ key: 'a', code: 'KeyA', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false })).toBeNull();
    expect(acceleratorFromKeyboardEvent({ key: 'Control', code: 'ControlLeft', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })).toBeNull();
    expect(acceleratorFromKeyboardEvent({ key: 'Escape', code: 'Escape', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })).toBeNull();
  });

  it('maps the middle and side mouse buttons, and never the left or right button', () => {
    expect(mouseShortcutFromButton(1)).toBe('MouseMiddle');
    expect(mouseShortcutFromButton(3)).toBe('MouseBack');
    expect(mouseShortcutFromButton(4)).toBe('MouseForward');
    expect(mouseShortcutFromButton(0)).toBeNull();
    expect(mouseShortcutFromButton(2)).toBeNull();
    expect(isMouseShortcut('MouseBack')).toBe(true);
    expect(isMouseShortcut('CapsLock')).toBe(false);
  });
});
