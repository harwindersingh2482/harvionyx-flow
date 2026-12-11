export type ShortcutKeyEvent = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

const MODIFIERS = new Set(['Control', 'Alt', 'Shift', 'Meta']);
const KEY_ALIASES: Record<string, string> = {
  ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Escape: 'Escape', Enter: 'Enter', Backspace: 'Backspace', Delete: 'Delete', Tab: 'Tab',
};

export function acceleratorFromKeyboardEvent(event: ShortcutKeyEvent, allowBareCapsLock = false): string | null {
  if (MODIFIERS.has(event.key)) return null;
  let key = KEY_ALIASES[event.key] || event.key;
  if (/^Key[A-Z]$/.test(event.code)) key = event.code.slice(3);
  else if (/^Digit[0-9]$/.test(event.code)) key = event.code.slice(5);
  else if (/^F(?:[1-9]|1[0-2])$/.test(event.key)) key = event.key;
  if (!/^[A-Za-z0-9]+$/.test(key) && !['Space', 'Up', 'Down', 'Left', 'Right', 'Enter', 'Backspace', 'Delete', 'Tab', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'].includes(key)) return null;
  const modifiers = [event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super'].filter(Boolean) as string[];
  if (key === 'Escape') return null;
  if (!modifiers.length) {
    if (allowBareCapsLock && (key === 'CapsLock' || event.code === 'CapsLock')) return 'CapsLock';
    return null;
  }
  return [...modifiers, key].join('+');
}

// Mouse buttons that can be the dictation shortcut. Left and right click are
// left alone: taking those over would make the computer unusable.
export const MOUSE_SHORTCUTS = [
  { id: 'MouseMiddle', button: 1, label: 'Middle mouse button' },
  { id: 'MouseBack', button: 3, label: 'Back side button (Mouse 4)' },
  { id: 'MouseForward', button: 4, label: 'Forward side button (Mouse 5)' },
] as const;

export const isMouseShortcut = (shortcut: string) => MOUSE_SHORTCUTS.some(item => item.id === shortcut);

// The shortcut a pressed mouse button stands for (MouseEvent.button), or null.
export function mouseShortcutFromButton(button: number): string | null {
  return MOUSE_SHORTCUTS.find(item => item.button === button)?.id ?? null;
}
