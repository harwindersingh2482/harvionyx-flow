// Quick menu window: the list of actions, then the draft with Insert / Copy.
(() => {
  const app = document.getElementById('app');
  let items = [];
  let preview = '';
  let last = null; // the request being shown, for "Try again" and "In English"

  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
  const button = (label, onClick, className = 'btn') => { const node = make('button', className, label); node.type = 'button'; node.addEventListener('click', onClick); return node; };
  const fit = () => requestAnimationFrame(() => window.quick.resize(Math.ceil(app.getBoundingClientRect().height) + 2));

  function frame(label, state) {
    window.quick.state(state);
    app.replaceChildren();
    const head = make('div', 'head');
    const title = make('div', 'title');
    title.append(make('span', 'brand', 'Harvionyx Flow'), document.createTextNode(label ? ` · ${label}` : ''));
    const close = button('×', () => window.quick.close(), 'close'); close.setAttribute('aria-label', 'Close');
    head.append(title, close);
    app.append(head);
  }

  function showMenu() {
    last = null;
    frame('', 'menu');
    app.append(make('p', 'preview', `“${preview}”`));
    const list = make('ul'); list.setAttribute('role', 'menu');
    let group = '';
    items.forEach((item, index) => {
      const kind = item.speak ? 'speak' : item.custom ? 'custom' : item.reply ? 'reply' : 'text';
      if (group && kind !== group) list.append(make('li', 'sep'));
      group = kind;
      const row = make('li');
      const entry = make('button', 'item', item.title); entry.type = 'button'; entry.setAttribute('role', 'menuitem');
      if (index < 9) entry.append(make('kbd', '', String(index + 1)));
      entry.addEventListener('click', () => choose(item));
      row.append(entry); list.append(row);
    });
    app.append(list);
    fit();
    const first = list.querySelector('.item'); if (first) first.focus();
  }

  function choose(item) {
    if (item.ask) { showAsk(item); return; }
    void run({ item, language: 'same' });
  }

  function showAsk(item) {
    frame(item.title.replace(/…$/, ''), 'ask');
    app.append(make('p', 'note', 'What do you want to tell them? A few words are enough.'));
    const gist = make('textarea', 'gist'); gist.placeholder = 'e.g. yes, free on Thursday after 3, ask for the budget'; gist.setAttribute('aria-label', 'What the reply should say');
    const go = () => { const value = gist.value.trim(); if (!value) { gist.focus(); return; } void run({ item, gist: value, language: 'same' }); };
    gist.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); go(); } });
    const row = make('div', 'row'); row.append(button('Back', showMenu), button('Write reply', go, 'btn primary'));
    app.append(gist, row);
    fit(); gist.focus();
  }

  async function run(request) {
    last = request;
    const { item } = request;
    if (!item.speak) {
      frame(item.title.replace(/…$/, ''), 'working');
      const note = make('p', 'note', item.reply ? 'Writing your reply…' : 'Working…'); note.setAttribute('role', 'status');
      app.append(note); fit();
    }
    let answer;
    try { answer = await window.quick.run({ kind: item.id, gist: request.gist, language: request.language }); }
    catch { answer = { ok: false, error: 'That did not work. Try again.' }; }
    if (answer && answer.closed) return;
    if (last !== request) return; // a newer request replaced this one
    showResult(request, answer || { ok: false, error: 'No answer. Try again.' });
  }

  function showResult(request, answer) {
    const { item } = request;
    frame(item.title.replace(/…$/, ''), 'result');
    if (!answer.ok) {
      const note = make('p', 'note error', answer.error || 'That did not work.'); note.setAttribute('role', 'alert');
      const row = make('div', 'row'); row.append(button('Back', showMenu), button('Try again', () => void run(request), 'btn primary'));
      app.append(note, row); fit(); return;
    }
    const draft = make('textarea'); draft.value = answer.text; draft.setAttribute('aria-label', item.reply ? 'Reply draft, you can edit it' : 'Result');
    const status = make('p', 'note', item.reply ? 'Edit it if you like. Click where the reply should go, then press Insert.' : item.replace ? 'Replace puts this in place of the text you selected.' : ''); status.setAttribute('role', 'status');
    const row = make('div', 'row');
    if (item.reply && request.language !== 'english') row.append(button('In English', () => void run({ ...request, language: 'english' })));
    const copy = button('Copy', async () => { try { await window.quick.copy(draft.value); status.textContent = 'Copied.'; } catch { status.textContent = 'Could not copy.'; } }, item.reply || item.replace ? 'btn' : 'btn primary');
    row.append(copy);
    if (item.reply || item.replace) row.append(button(item.reply ? 'Insert' : 'Replace', () => { if (draft.value.trim()) void window.quick.insert(draft.value); }, 'btn primary'));
    app.append(draft, status, row);
    fit(); draft.focus(); draft.setSelectionRange(0, 0);
  }

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); window.quick.close(); return; }
    const entries = [...app.querySelectorAll('.item')];
    if (!entries.length) return;
    const at = entries.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') { event.preventDefault(); entries[(at + 1) % entries.length].focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); entries[(at - 1 + entries.length) % entries.length].focus(); }
    else if (/^[1-9]$/.test(event.key) && !event.ctrlKey && !event.altKey && items[Number(event.key) - 1]) { event.preventDefault(); choose(items[Number(event.key) - 1]); }
  });

  window.quick.onShow(data => { items = Array.isArray(data.items) ? data.items : []; preview = String(data.preview || ''); showMenu(); });
})();
