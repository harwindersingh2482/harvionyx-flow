'use strict';
// What happens when an alarm, timer or reminder is due: a card on the floating
// bar that stays until it is dismissed, beeps, a system notification and the
// spoken line. Several due together wait their turn, so none is lost and each
// one can always be dismissed.
//
// showCard(card, { timeoutMs, sticky }) shows the card; endCard() removes it.
// notify({ title, body, silent, onClick }), beep(), speak(text) and stopSpeech()
// are all optional.
function createRingAlert({ showCard, endCard = () => {}, notify = () => {}, beep = () => {}, speak = null, stopSpeech = () => {}, log = () => {}, setIntervalFn = setInterval, clearIntervalFn = clearInterval, beepEveryMs = 1500 } = {}) {
  let active = null; // { alert, beeps, spoke }
  const queue = [];

  function stopBeeps() {
    if (active && active.beeps !== null) { clearIntervalFn(active.beeps); active.beeps = null; }
  }

  function finish() {
    if (!active) return false;
    stopBeeps();
    if (active.spoke) { try { stopSpeech(); } catch { /* nothing was speaking */ } }
    active = null;
    return true;
  }

  function present(alert) {
    const current = { alert, beeps: null, spoke: false };
    active = current;
    const done = () => { if (active === current) { finish(); next(); } };
    const waiting = queue.length;
    const body = waiting ? `${alert.body} (${waiting} more waiting)` : alert.body;
    try { showCard({ title: alert.title, body, accept: 'Dismiss', onAccept: done, onDismiss: done }, { timeoutMs: alert.missed ? 60000 : 0, sticky: true }); } catch { /* the notification and the beeps still happen */ }
    try { notify({ title: alert.title, body: alert.body, silent: Boolean(alert.missed), onClick: () => { if (active === current) { try { endCard(); } catch { /* card already gone */ } done(); } } }); } catch { /* no notifications here */ }
    log('assistant.ring', 'info', { kind: alert.kind, missed: Boolean(alert.missed) });
    if (alert.missed) return;
    let left = Math.max(1, Number(alert.beeps) || 5);
    const tick = () => { try { beep(); } catch { /* no sound device */ } };
    tick();
    current.beeps = setIntervalFn(() => {
      if (active !== current || --left <= 0) { if (active === current) stopBeeps(); else clearIntervalFn(current.beeps); return; }
      tick();
    }, beepEveryMs);
    if (speak && alert.say) {
      // Marked as speaking from the start, so Dismiss can cut the sentence short.
      current.spoke = true;
      Promise.resolve().then(() => speak(alert.say)).then(started => { if (started === false) current.spoke = false; }).catch(() => { current.spoke = false; });
    }
  }

  function next() {
    if (active || !queue.length) return;
    present(queue.shift());
  }

  return Object.freeze({
    // alert: { kind, title, body, missed, beeps, say }
    ring(alert) {
      if (!alert || typeof alert.title !== 'string') return false;
      queue.push({ ...alert, body: String(alert.body || '') });
      next();
      return true;
    },
    // Stops the one that is ringing now and shows the next, if any.
    dismiss() {
      if (!active) return false;
      try { endCard(); } catch { /* card already gone */ }
      finish();
      next();
      return true;
    },
    // Stops everything that is ringing or waiting. Returns how many there were.
    silence() {
      const count = (active ? 1 : 0) + queue.length;
      queue.length = 0;
      if (active) { try { endCard(); } catch { /* card already gone */ } finish(); }
      return count;
    },
    // Stops the sound but leaves the card (a dictation is starting).
    quiet() { stopBeeps(); },
    // The spoken line is over; a later Dismiss must not stop some other speech.
    speechEnded() { if (active) active.spoke = false; },
    active: () => Boolean(active),
    speaking: () => Boolean(active && active.spoke),
    kind: () => (active ? active.alert.kind : ''),
  });
}

module.exports = { createRingAlert };
