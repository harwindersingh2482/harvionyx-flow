'use strict';

const bar = document.getElementById('bar');
const wave = document.getElementById('wave');
const start = document.getElementById('start');
const askAI = document.getElementById('ask-ai');
// Optional so older overlay markup keeps working.
const note = document.getElementById('note') || null;
const textMenu = document.getElementById('text-menu') || null;
const stop = document.getElementById('stop');
const lang = document.getElementById('lang') || null;
const cancel = document.getElementById('cancel');
// Elapsed recording time; optional so older overlay markup keeps working.
const timer = document.getElementById('timer') || null;
let recordingSince = 0;
// The card above the bar; optional so older overlay markup keeps working.
const card = document.getElementById('prompt') || null;
const cardTitle = document.getElementById('prompt-title') || null;
const cardBody = document.getElementById('prompt-body') || null;
const cardAccept = document.getElementById('prompt-accept') || null;
const cardDismiss = document.getElementById('prompt-dismiss') || null;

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
  if (card && 'prompt' in payload) {
    const prompt = payload.prompt && typeof payload.prompt.title === 'string' ? payload.prompt : null;
    card.hidden = !prompt;
    if (prompt) document.body.dataset.prompt = prompt.side === 'below' ? 'below' : 'above';
    else delete document.body.dataset.prompt;
    if (prompt) {
      if (cardTitle) cardTitle.textContent = prompt.title;
      if (cardBody) { cardBody.textContent = prompt.body || ''; cardBody.hidden = !prompt.body; }
      if (cardAccept) { cardAccept.textContent = prompt.accept || ''; cardAccept.hidden = !prompt.accept; }
    }
  }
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
  // Opens the reply / summarise / read aloud menu for the text selected in the app you are in.
  const showText = Boolean(textMenu) && resting && hovered && payload.textMenu !== false;
  if (textMenu) textMenu.hidden = !showText;
  bar.dataset.text = String(showText);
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
  if (timer) {
    if (active && !recordingSince) recordingSince = Date.now();
    if (!active) recordingSince = 0;
    timer.hidden = !active;
    if (active) {
      const seconds = Math.floor((Date.now() - recordingSince) / 1000);
      const label = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
      if (timer.textContent !== label) timer.textContent = label;
    }
  }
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
if (textMenu && typeof window.recordingIndicator.textMenu === 'function') textMenu.addEventListener('click', () => window.recordingIndicator.textMenu());
stop.addEventListener('click', () => window.recordingIndicator.stop());
cancel.addEventListener('click', () => window.recordingIndicator.cancel());
if (lang && typeof window.recordingIndicator.language === 'function') lang.addEventListener('click', () => window.recordingIndicator.language());
if (cardAccept && typeof window.recordingIndicator.promptAccept === 'function') cardAccept.addEventListener('click', () => window.recordingIndicator.promptAccept());
if (cardDismiss && typeof window.recordingIndicator.promptDismiss === 'function') cardDismiss.addEventListener('click', () => window.recordingIndicator.promptDismiss());
// Right-click anywhere on the bar opens its menu.
bar.addEventListener('contextmenu', event => {
  event.preventDefault();
  if (typeof window.recordingIndicator.menu === 'function') window.recordingIndicator.menu();
});
setVariant();
render();
