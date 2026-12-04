import { useEffect, useRef, useState } from 'react';

const SAVE_DELAY_MS = 700;

function titleFrom(text: string) {
  const first = text.split('\n').map(line => line.trim()).find(Boolean) || 'Untitled note';
  return first.length > 60 ? `${first.slice(0, 57)}…` : first;
}

// A plain local notepad: click into it and dictate with your usual shortcut.
export default function ScratchpadPage({ onMessage }: { onMessage: (message: string) => void }) {
  const [notes, setNotes] = useState<ScratchNote[]>([]);
  const [activeId, setActiveId] = useState('');
  const [draft, setDraft] = useState('');
  const timer = useRef<number | null>(null);
  const pending = useRef<{ id: string; text: string } | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);

  async function load(selectId?: string) {
    try {
      const list = await window.flow.scratchpadList();
      setNotes(list);
      const next = list.find(note => note.id === selectId) || list[0];
      setActiveId(next?.id || '');
      setDraft(next?.text || '');
    } catch (e) { onMessage(e instanceof Error ? e.message : 'Could not load the scratchpad'); }
  }

  async function flush() {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    const item = pending.current; pending.current = null;
    if (!item) return;
    try {
      const saved = await window.flow.scratchpadSave({ id: item.id || undefined, title: titleFrom(item.text), text: item.text });
      setNotes(current => [saved, ...current.filter(note => note.id !== saved.id)]);
      if (!item.id) setActiveId(saved.id);
    } catch (e) { onMessage(e instanceof Error ? e.message : 'Could not save the note'); }
  }

  useEffect(() => { void load(); return () => { void flush(); }; }, []);
  useEffect(() => { area.current?.focus(); }, [activeId]);

  function change(text: string) {
    setDraft(text);
    pending.current = { id: activeId, text };
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
  }

  async function open(id: string) { await flush(); const note = notes.find(item => item.id === id); setActiveId(id); setDraft(note?.text || ''); }
  async function create() {
    await flush();
    try { const saved = await window.flow.scratchpadSave({ title: 'Untitled note', text: '' }); setNotes(current => [saved, ...current]); setActiveId(saved.id); setDraft(''); }
    catch (e) { onMessage(e instanceof Error ? e.message : 'Could not create a note'); }
  }
  async function remove() {
    if (!activeId || !window.confirm('Delete this note? This cannot be undone.')) return;
    pending.current = null;
    try { await window.flow.scratchpadDelete(activeId); await load(); onMessage('Note deleted'); }
    catch (e) { onMessage(e instanceof Error ? e.message : 'Could not delete the note'); }
  }

  return <div className="scratchpad-page" id="scratchpad">
    <aside className="panel scratch-list">
      <div className="panel-heading"><div><p className="eyebrow">NOTES</p><h2>Scratchpad</h2></div><button className="button button-primary button-small" onClick={() => void create()}>New note</button></div>
      {notes.length === 0 ? <p className="empty-state">No notes yet. Start typing or dictating on the right.</p> : notes.map(note => <button key={note.id} className={`scratch-item${note.id === activeId ? ' is-active' : ''}`} onClick={() => void open(note.id)}><strong>{note.title || 'Untitled note'}</strong><small>{new Date(note.updatedAt).toLocaleString()}</small></button>)}
    </aside>
    <article className="panel scratch-editor">
      <textarea ref={area} aria-label="Scratchpad note" className="scratch-text" value={draft} onChange={e => change(e.target.value)} onBlur={() => void flush()} placeholder="Click here and hold your dictation key to speak. Notes save automatically on this PC." />
      <div className="actions"><span className="settings-note">{draft.trim() ? `${draft.trim().split(/\s+/).length} words` : 'Empty note'}</span><button className="button button-quiet button-small" disabled={!draft} onClick={() => void window.flow.copyText(draft).then(() => onMessage('Note copied to clipboard'))}>Copy</button><button className="button button-quiet button-small" disabled={!activeId} onClick={() => void remove()}>Delete</button></div>
    </article>
  </div>;
}
