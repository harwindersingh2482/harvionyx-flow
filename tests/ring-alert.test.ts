// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createRingAlert } = require('../electron/ring-alert.cjs');

type Card = { title: string; body: string; accept: string; onAccept: () => void; onDismiss: () => void };

function setup(extra: Record<string, unknown> = {}) {
  const cards: { card: Card; options: { timeoutMs: number; sticky: boolean } }[] = [];
  const notes: { title: string; silent: boolean; onClick: () => void }[] = [];
  const ticks = new Map<number, () => void>();
  const beep = vi.fn(); const endCard = vi.fn(); const stopSpeech = vi.fn();
  const alert = createRingAlert({
    showCard: (card: Card, options: { timeoutMs: number; sticky: boolean }) => { cards.push({ card, options }); },
    endCard, beep, stopSpeech, notify: (note: { title: string; silent: boolean; onClick: () => void }) => { notes.push(note); },
    setIntervalFn: (fn: () => void) => { const id = ticks.size + 1; ticks.set(id, fn); return id; },
    clearIntervalFn: (id: number) => { ticks.delete(id); },
    ...extra,
  });
  const tick = () => [...ticks.values()].forEach(fn => fn());
  return { alert, cards, notes, beep, endCard, stopSpeech, tick, running: () => ticks.size };
}

const alarm = { kind: 'alarm', title: 'Alarm', body: 'It is 7:00 AM.', missed: false, beeps: 40, say: 'This is your alarm.' };

describe('something that is due', () => {
  it('shows a card that stays, beeps, and stops when Dismiss is pressed', () => {
    const { alert, cards, beep, tick, running } = setup();
    alert.ring(alarm);
    expect(cards[0].card).toMatchObject({ title: 'Alarm', accept: 'Dismiss' });
    expect(cards[0].options).toEqual({ timeoutMs: 0, sticky: true });
    tick(); tick();
    expect(beep).toHaveBeenCalledTimes(3);
    cards[0].card.onAccept();
    expect(running()).toBe(0);
    expect(alert.active()).toBe(false);
    tick();
    expect(beep).toHaveBeenCalledTimes(3);
  });

  it('stops beeping by itself after its count but keeps the card', () => {
    const { alert, beep, tick, running } = setup();
    alert.ring({ ...alarm, kind: 'timer', beeps: 3 });
    tick(); tick(); tick(); tick();
    expect(beep).toHaveBeenCalledTimes(3);
    expect(running()).toBe(0);
    expect(alert.active()).toBe(true);
  });

  it('keeps a second one waiting instead of losing the first', () => {
    const { alert, cards } = setup();
    alert.ring(alarm);
    alert.ring({ ...alarm, kind: 'reminder', title: 'Reminder', body: 'Call the bank' });
    expect(cards).toHaveLength(1);
    cards[0].card.onDismiss();
    expect(cards).toHaveLength(2);
    expect(cards[1].card).toMatchObject({ title: 'Reminder', body: 'Call the bank' });
    expect(alert.kind()).toBe('reminder');
  });

  it('is stopped by voice or by clicking the notification, and stops its own speech', async () => {
    const speak = vi.fn(async () => true);
    const { alert, notes, endCard, stopSpeech, running } = setup({ speak });
    alert.ring(alarm);
    await Promise.resolve(); await Promise.resolve();
    expect(speak).toHaveBeenCalledWith('This is your alarm.');
    expect(alert.speaking()).toBe(true);
    notes[0].onClick();
    expect(endCard).toHaveBeenCalled();
    expect(stopSpeech).toHaveBeenCalledTimes(1);
    expect(running()).toBe(0);
    alert.ring(alarm); alert.ring(alarm);
    expect(alert.silence()).toBe(2);
    expect(alert.active()).toBe(false);
    expect(alert.silence()).toBe(0);
  });

  it('goes quiet for a dictation but stays on screen, and a missed one never beeps', () => {
    const { alert, cards, beep, running } = setup();
    alert.ring(alarm);
    alert.quiet();
    expect(running()).toBe(0);
    expect(alert.active()).toBe(true);
    alert.silence();
    beep.mockClear();
    alert.ring({ ...alarm, missed: true });
    expect(beep).not.toHaveBeenCalled();
    expect(cards.at(-1)?.options).toEqual({ timeoutMs: 60000, sticky: true });
  });
});
