'use strict';

const bar = document.getElementById('bar');
const wave = document.getElementById('wave');
const start = document.getElementById('start');
const askAI = document.getElementById('ask-ai');
// Optional so older overlay markup keeps working.
const note = document.getElementById('note') || null;
const stop = document.getElementById('stop');
const lang = document.getElementById('lang') || null;
const cancel = document.getElementById('cancel');

// A resting silhouette (taller in the middle) that live microphone levels
// reshape, so the wave follows the speaker instead of looping a canned shape.
const peaks = [3, 5, 7, 10, 13, 15, 12, 16, 12, 15, 13, 10, 7, 5, 3];
const bars = peaks.map(peak => {
  const item = document.createElement('i');
  item.style.height = `${peak}px`;
  wave.appendChild(item);
  return item;
});
const history = peaks.map(() => 0);

let currentMode = 'hidden';
let smoothedLevel = 0;
let speaking = false;

function render(payload = {}) {
  currentMode = payload.mode || currentMode;
  const hovered = Boolean(payload.hovered);
  bar.dataset.mode = currentMode;
  bar.dataset.theme = 'dark';
  bar.dataset.hovered = String(hovered);
  const resting = currentMode === 'resting';
  const active = currentMode === 'recording';
  const inputLevel = Math.max(0, Math.min(1, Number(payload.level) || 0));
  smoothedLevel += (inputLevel - smoothedLevel) * (inputLevel > smoothedLevel ? 0.38 : 0.16);
  if (!active) { smoothedLevel = 0; speaking = false; }
  else if (!speaking && smoothedLevel >= 0.075) speaking = true;
  else if (speaking && smoothedLevel <= 0.042) speaking = false;
  bar.dataset.speaking = String(active && speaking);
  bar.style.setProperty('--level', String(Math.min(1, smoothedLevel * 2.1)));
  start.hidden = !resting || !hovered;
  askAI.hidden = !resting || !hovered;
  if (note) note.hidden = !resting || !hovered;
  bar.dataset.notes = String(Boolean(note) && resting && hovered);
  const languageLabel = typeof payload.language === 'string' ? payload.language : '';
  if (lang) {
    lang.hidden = !resting || !hovered || !languageLabel;
    if (languageLabel && lang.textContent !== languageLabel) lang.textContent = languageLabel;
    lang.setAttribute('aria-label', `Dictation language: ${languageLabel || 'auto'}. Click to switch`);
  }
  bar.dataset.lang = String(Boolean(lang) && resting && hovered && Boolean(languageLabel));
  stop.hidden = !active;
  cancel.hidden = !active;
  wave.hidden = !active;
  // Newest level enters at the centre and ripples outward to both edges.
  history.pop();
  history.unshift(active ? inputLevel : 0);
  const middle = Math.floor(bars.length / 2);
  bars.forEach((item, index) => {
    const distance = Math.abs(index - middle);
    const live = history[Math.min(history.length - 1, distance * 2)] || 0;
    const shape = peaks[index] / 16;
    item.style.setProperty('--peak', String(Math.min(1.25, 0.35 + shape * 0.45 + live * 1.6 * shape)));
  });
}

function setVariant(payload = {}) {
  bar.dataset.variant = payload.variant === 'command' ? 'command' : 'dictation';
}

window.recordingIndicator.onUpdate(render);
if (typeof window.recordingIndicator.onVariant === 'function') window.recordingIndicator.onVariant(setVariant);
start.addEventListener('click', () => window.recordingIndicator.start());
askAI.addEventListener('click', () => window.recordingIndicator.askAI());
if (note && typeof window.recordingIndicator.notes === 'function') note.addEventListener('click', () => window.recordingIndicator.notes());
stop.addEventListener('click', () => window.recordingIndicator.stop());
cancel.addEventListener('click', () => window.recordingIndicator.cancel());
if (lang && typeof window.recordingIndicator.language === 'function') lang.addEventListener('click', () => window.recordingIndicator.language());
setVariant();
render();
