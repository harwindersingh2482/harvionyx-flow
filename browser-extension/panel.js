// Harvionyx Flow browser extension: the small card shown on the page.
// Injected only after you pick a Harvionyx Flow menu item. It shows the
// draft, lets you edit it, and puts it in the reply box when you click Insert.
(() => {
  if (window.__harvionyxFlowPanel) return;
  window.__harvionyxFlowPanel = true;

  const CSS = `
    :host { all: initial; }
    .card { position: fixed; right: 20px; bottom: 20px; width: 380px; max-width: calc(100vw - 24px); max-height: calc(100vh - 24px); box-sizing: border-box; display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: 14px; background: #ffffff; color: #1a1a1f; border: 1px solid #d9d9e3; box-shadow: 0 12px 40px rgba(0,0,0,.28); font: 14px/1.45 system-ui, "Segoe UI", sans-serif; z-index: 2147483647; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .title { font-weight: 600; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .brand { color: #6e40c9; }
    .note { margin: 0; font-size: 13px; color: #55556a; }
    .error { color: #b3261e; }
    textarea { width: 100%; box-sizing: border-box; min-height: 120px; max-height: 45vh; resize: vertical; padding: 9px 10px; border-radius: 9px; border: 1px solid #c9c9d6; background: #fafafc; color: inherit; font: inherit; }
    textarea.gist { min-height: 64px; }
    textarea:focus, button:focus-visible { outline: 2px solid #6e40c9; outline-offset: 1px; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
    button { font: inherit; font-size: 13px; padding: 7px 12px; border-radius: 8px; border: 1px solid #c9c9d6; background: #f1f1f6; color: inherit; cursor: pointer; }
    button.primary { background: #6e40c9; border-color: #6e40c9; color: #ffffff; }
    button.close { padding: 2px 8px; border: none; background: transparent; font-size: 18px; line-height: 1; }
    button:disabled { opacity: .55; cursor: default; }
    @media (prefers-color-scheme: dark) {
      .card { background: #1f1f27; color: #f1f1f6; border-color: #3a3a48; }
      .note { color: #b4b4c6; } .error { color: #ffb4ab; }
      textarea { background: #15151b; border-color: #3a3a48; }
      button { background: #2b2b36; border-color: #3a3a48; }
      .brand { color: #b79cff; }
    }
  `;

  let host = null, card = null, lastEditable = null, anchor = null, current = null, watch = 0, speaking = false;

  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
  const button = (label, onClick, className) => {
    const node = make('button', className, label); node.type = 'button';
    node.addEventListener('mousedown', event => event.preventDefault()); // keep the page's caret where it is
    node.addEventListener('click', onClick);
    return node;
  };

  const isEditable = node => {
    if (!node || node === host || !(node instanceof HTMLElement)) return false;
    if (node instanceof HTMLTextAreaElement) return !node.disabled && !node.readOnly;
    if (node instanceof HTMLInputElement) return ['text', 'search', ''].includes(node.type) && !node.disabled && !node.readOnly;
    return node.isContentEditable;
  };
  const editableRoot = node => { let top = node; while (top.parentElement && top.parentElement.isContentEditable) top = top.parentElement; return top; };
  const visible = node => { const box = node.getBoundingClientRect(); return box.width > 40 && box.height > 10 && getComputedStyle(node).visibility !== 'hidden'; };

  // Remember the last box you typed in, so Insert knows where the reply goes.
  document.addEventListener('focusin', event => { const node = event.target; if (isEditable(node)) lastEditable = node.isContentEditable && !(node instanceof HTMLTextAreaElement) && !(node instanceof HTMLInputElement) ? editableRoot(node) : node; }, true);

  function rememberSelection() {
    anchor = null;
    try { const selection = window.getSelection(); if (selection && selection.rangeCount) { const box = selection.getRangeAt(0).getBoundingClientRect(); if (box.width || box.height) anchor = { bottom: box.bottom, left: box.left }; } } catch { /* no selection in this frame */ }
  }

  // The reply box: the one you last clicked in, otherwise the nearest one below the message.
  function findTarget() {
    if (lastEditable && lastEditable.isConnected && visible(lastEditable)) return lastEditable;
    const active = document.activeElement;
    if (isEditable(active) && visible(active)) return active;
    const found = [...document.querySelectorAll('textarea, input[type="text"], input:not([type]), [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"]')].filter(node => isEditable(node) && visible(node)).map(node => node.isContentEditable ? editableRoot(node) : node);
    if (!found.length) return null;
    if (!anchor) return found[found.length - 1];
    const score = node => { const box = node.getBoundingClientRect(); const down = box.top - anchor.bottom; return (down >= -4 ? down : 4000 - down) + Math.abs(box.left - anchor.left) / 4; };
    return found.sort((a, b) => score(a) - score(b))[0];
  }

  function insertInto(target, text) {
    target.focus();
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
      const end = target.value.length; try { target.setSelectionRange(end, end); } catch { /* not selectable */ }
    } else {
      const range = document.createRange(); range.selectNodeContents(target); range.collapse(false);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    }
    let done = false;
    try { done = document.execCommand('insertText', false, text); } catch { done = false; }
    if (!done && (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement)) {
      target.setRangeText(text, target.value.length, target.value.length, 'end');
      target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      done = true;
    }
    return done;
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
    try { const box = make('textarea'); box.value = text; card.append(box); box.select(); const ok = document.execCommand('copy'); box.remove(); return ok; } catch { return false; }
  }

  const speech = action => chrome.runtime.sendMessage({ type: 'flow-speech', action }).catch(() => null);
  const stopWatching = () => { if (watch) { clearInterval(watch); watch = 0; } };

  function close() { if (speaking) void speech('stop'); speaking = false; stopWatching(); if (host) host.remove(); host = null; card = null; current = null; }

  function open(label) {
    if (!host) {
      host = make('div'); host.setAttribute('data-harvionyx-flow', '');
      const root = host.attachShadow({ mode: 'closed' });
      const style = make('style'); style.textContent = CSS;
      card = make('div', 'card'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Harvionyx Flow');
      card.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') close(); });
      for (const type of ['keyup', 'keypress', 'input', 'paste', 'copy', 'cut']) card.addEventListener(type, event => event.stopPropagation());
      root.append(style, card);
      document.documentElement.append(host);
    }
    stopWatching(); speaking = false;
    card.replaceChildren();
    const head = make('div', 'head');
    const title = make('div', 'title'); const brand = make('span', 'brand', 'Harvionyx Flow'); title.append(brand, document.createTextNode(` · ${label}`));
    const closeButton = button('×', close, 'close'); closeButton.setAttribute('aria-label', 'Close');
    head.append(title, closeButton);
    card.append(head);
  }

  function showWorking(message) {
    open(message.label);
    const note = make('p', 'note', message.reply ? 'Writing your reply…' : message.kind === 'read' ? 'Getting the voice ready…' : message.speak ? 'Writing the conversation, then starting the voices…' : 'Working…'); note.setAttribute('role', 'status');
    card.append(note);
    speaking = Boolean(message.speak);
    if (message.speak) card.append(make('p', 'note', 'The first time, the voice is downloaded (about 330 MB). That can take a few minutes; later it starts in seconds.'));
  }

  // Player card: what is being spoken, with Pause and Stop.
  function showPlaying(message) {
    open(message.label);
    const status = make('p', 'note', message.kind === 'read' ? 'Reading aloud…' : 'Playing the conversation…'); status.setAttribute('role', 'status');
    card.append(status);
    speaking = true;
    if (message.script) { const script = make('textarea'); script.value = message.script; script.readOnly = true; script.setAttribute('aria-label', 'The conversation being spoken'); card.append(script); }
    const row = make('div', 'row');
    let paused = false;
    const toggle = button('Pause', async () => { const answer = await speech(paused ? 'resume' : 'pause'); if (answer && answer.ok) show(answer.status); });
    const stop = button('Stop', async () => { await speech('stop'); show('idle'); }, 'primary');
    function show(state) {
      if (state === 'idle') { stopWatching(); speaking = false; status.textContent = 'Finished.'; toggle.remove(); stop.textContent = 'Close'; stop.onclick = close; return; }
      paused = state === 'paused';
      toggle.textContent = paused ? 'Resume' : 'Pause';
      status.textContent = paused ? 'Paused.' : message.kind === 'read' ? 'Reading aloud…' : 'Playing the conversation…';
    }
    // Keep it: the app writes an MP3 into Music > Harvionyx Flow.
    const kept = make('p', 'note', ''); kept.setAttribute('role', 'status');
    const save = button('Save audio', async () => {
      save.disabled = true; kept.textContent = 'Saving… the rest of the audio is being made first.';
      const answer = await speech('save');
      save.disabled = false;
      kept.textContent = answer && answer.ok && answer.saved ? `Saved as "${answer.saved}" in Music › Harvionyx Flow.` : (answer && answer.error) || 'The audio could not be saved.';
    });
    row.append(save, toggle, stop);
    card.append(row, kept);
    watch = setInterval(async () => { const answer = await speech('status'); if (watch && answer && answer.ok) show(answer.status); }, 1500);
  }

  function showAsk(message) {
    open(message.label);
    card.append(make('p', 'note', 'What do you want to tell them? A few words are enough. You can also dictate here with Harvionyx Flow.'));
    const gist = make('textarea', 'gist'); gist.placeholder = 'e.g. yes, free on Thursday after 3, ask for the budget'; gist.setAttribute('aria-label', 'What the reply should say');
    const go = () => { const value = gist.value.trim(); if (!value) { gist.focus(); return; } run({ ...message, type: 'run', reply: true, gist: value }); };
    gist.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); go(); } });
    const row = make('div', 'row'); row.append(button('Cancel', close), button('Write reply', go, 'primary'));
    card.append(gist, row);
    gist.focus();
  }

  function showResult(message) {
    open(message.label);
    if (!message.ok) {
      const note = make('p', 'note error', message.error || 'That did not work.'); note.setAttribute('role', 'alert');
      const row = make('div', 'row');
      if (message.setup) row.append(button('Open options', () => chrome.runtime.sendMessage({ type: 'flow-options' }), 'primary'));
      else if (current) { const again = current; row.append(button('Try again', () => run({ ...again, text: again.source }), 'primary')); }
      row.append(button('Close', close));
      card.append(note, row);
      return;
    }
    if (message.speak) { showPlaying(message); return; }
    const draft = make('textarea'); draft.value = message.text; draft.setAttribute('aria-label', message.reply ? 'Reply draft, you can edit it' : 'Result');
    const status = make('p', 'note', message.reply ? 'Edit it if you like, click in the reply box, then Insert.' : ''); status.setAttribute('role', 'status');
    const row = make('div', 'row');
    const insertable = message.reply || message.replace || message.kind === 'rewrite';
    if (message.reply && message.language !== 'english' && message.source) row.append(button('In English', () => run({ ...message, type: 'run', text: message.source, language: 'english' })));
    const copy = button('Copy', async () => { status.textContent = (await copyText(draft.value)) ? 'Copied.' : 'Could not copy. Select the text and press Ctrl+C.'; }, insertable ? '' : 'primary');
    row.append(copy);
    if (insertable) {
      row.append(button('Insert', async () => {
        const target = findTarget();
        if (target && insertInto(target, draft.value)) { close(); return; }
        status.textContent = (await copyText(draft.value)) ? 'No reply box found, so it was copied. Click where it should go and press Ctrl+V.' : 'No reply box found. Select the text and press Ctrl+C.';
      }, 'primary'));
    }
    card.append(draft, status, row);
  }

  async function run(message) {
    if (!message.source) message = { ...message, source: message.text };
    current = message;
    showWorking(message);
    let answer;
    try { answer = await chrome.runtime.sendMessage({ type: 'flow-run', kind: message.kind, text: message.source, gist: message.gist, language: message.language }); }
    catch { answer = { ok: false, error: 'The extension was restarted. Reload this page and try again.' }; }
    if (!host) return; // closed while waiting
    if (message.speak && answer && answer.ok === false && answer.error === 'Stopped') { close(); return; }
    showResult({ ...message, ...(answer || { ok: false, error: 'No answer. Try again.' }) });
  }

  chrome.runtime.onMessage.addListener(message => {
    if (!message || message.flow !== true) return;
    if (message.type === 'working') { rememberSelection(); current = null; showWorking(message); }
    else if (message.type === 'ask') { rememberSelection(); current = null; showAsk(message); }
    else if (message.type === 'result' && host) showResult(message);
  });
})();
