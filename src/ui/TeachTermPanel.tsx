import { useEffect, useRef, useState } from 'react';
import { getSupportedAudioMimeType } from '../audio/recording';

type Pronunciation = { term: string; heard: string[] };
type Props = {
  vocabulary: string[]; pronunciations: Pronunciation[]; nameCheck: boolean; canNameCheck: boolean; knownTerms?: boolean;
  onSetting: (patch: Record<string, unknown>) => Promise<unknown> | void;
};

const MAX_SECONDS = 5;
const tidy = (text: string) => text.replace(/^[\s"'“”‘’([{]+|[\s"'“”‘’)\]}.,!?;:…]+$/g, '').replace(/\s+/g, ' ').trim();
const same = (a: string, b: string) => a.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '') === b.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Teach a name by voice: say it once, see how the recogniser writes it, and
// keep that as a known way the term is heard. Nothing is hard-coded: the
// stored form is whatever this speaker's voice produces on this speech model.
export function TeachTermPanel({ vocabulary, pronunciations, nameCheck, canNameCheck, knownTerms = true, onSetting }: Props) {
  const [term, setTerm] = useState('');
  const [state, setState] = useState<'idle' | 'recording' | 'working'>('idle');
  const [heard, setHeard] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const release = () => { window.clearTimeout(timer.current); stream.current?.getTracks().forEach(track => track.stop()); stream.current = null; recorder.current = null; };
  useEffect(() => release, []);

  async function start() {
    const wanted = term.trim();
    if (!wanted) { setNote('Type the exact spelling first.'); return; }
    setHeard(null); setNote('');
    try {
      const mimeType = getSupportedAudioMimeType();
      if (!mimeType) throw new Error('This PC cannot record audio in a supported format');
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
      stream.current = media;
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(media, { mimeType });
      recorder.current = rec;
      rec.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      rec.onstop = async () => {
        release(); setState('working');
        try {
          const bytes = await new Blob(chunks, { type: mimeType }).arrayBuffer();
          const result = await window.flow.hearPronunciation(bytes, mimeType);
          const text = tidy(result.text);
          if (!text) setNote('Nothing was heard. Try again a little louder.');
          else if (text.split(' ').length > 5) setNote('That was heard as a long phrase. Say only the name or term.');
          else setHeard(text);
        } catch (error) { setNote(error instanceof Error ? error.message : 'Could not listen'); }
        setState('idle');
      };
      rec.start(); setState('recording');
      timer.current = window.setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, MAX_SECONDS * 1000);
    } catch (error) { release(); setState('idle'); setNote(error instanceof Error ? error.message : 'Microphone is not available'); }
  }
  const stop = () => { if (recorder.current?.state === 'recording') recorder.current.stop(); };

  async function save() {
    const wanted = term.trim();
    if (!wanted || !heard) return;
    const list = pronunciations.map(item => ({ term: item.term, heard: [...item.heard] }));
    let entry = list.find(item => item.term.toLocaleLowerCase() === wanted.toLocaleLowerCase());
    if (!entry) { entry = { term: wanted, heard: [] }; list.push(entry); }
    if (!entry.heard.some(item => same(item, heard))) entry.heard.push(heard);
    const patch: Record<string, unknown> = { pronunciations: list };
    if (!vocabulary.some(item => item.toLocaleLowerCase() === wanted.toLocaleLowerCase())) patch.vocabulary = [...vocabulary, wanted];
    await onSetting(patch);
    setNote(`Saved. “${heard}” will now be written as “${wanted}”.`); setHeard(null); setTerm('');
  }
  const remove = (target: string, form: string) => void onSetting({ pronunciations: pronunciations.map(item => item.term === target ? { ...item, heard: item.heard.filter(value => value !== form) } : item).filter(item => item.heard.length) });
  const total = pronunciations.reduce((sum, item) => sum + item.heard.length, 0);
  const alreadyRight = heard !== null && same(heard, term.trim());

  return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">PRONUNCIATION MEMORY</p><h2>Teach a name by voice</h2></div><span className="count-pill">{total}</span></div>
    <p>If Syllorbit keeps mishearing a name, type its spelling, say it once, and Syllorbit remembers how your voice is heard. It also learns this on its own whenever it corrects one of your terms.</p>
    <div className="vocabulary-editor"><input aria-label="Term to teach" list="teach-terms" placeholder="Exact spelling (e.g. a colleague's name)" value={term} maxLength={80} onChange={e => { setTerm(e.target.value); setHeard(null); }} /><datalist id="teach-terms">{vocabulary.map(item => <option key={item} value={item} />)}</datalist>
      {state === 'recording' ? <button className="button button-primary button-small" onClick={stop}>Stop</button> : <button className="button button-primary button-small" disabled={state === 'working' || !term.trim()} onClick={() => void start()}>{state === 'working' ? 'Listening…' : 'Say it'}</button>}</div>
    {state === 'recording' && <small className="vocabulary-guidance" role="status">Recording. Say only the term, then press Stop (stops by itself after {MAX_SECONDS} seconds). The clip is deleted after it is heard.</small>}
    {heard !== null && <div className="teach-result" role="status">{alreadyRight ? <span>Heard correctly as <strong>{heard}</strong>. Nothing to teach.</span> : <><span>Heard as <strong>{heard}</strong>. Write it as <strong>{term.trim()}</strong> from now on?</span><button className="button button-primary button-small" onClick={() => void save()}>Remember</button><button className="button button-quiet button-small" onClick={() => void start()}>Try again</button></>}</div>}
    {note && <small className="vocabulary-guidance" role="status">{note}</small>}
    <label className="control-label checkbox-setting"><span><input type="checkbox" aria-label="Check unfamiliar names with AI" checked={nameCheck} onChange={e => void onSetting({ termRepair: e.target.checked })} /> Check misheard names against my dictionary with AI</span><small>{canNameCheck ? 'While AI editing runs, a second check looks for a word that is probably one of your terms heard wrongly. A change is applied only when the two also sound alike, so ordinary words are never replaced.' : 'Needs AI auto-edit with a saved provider. Without it, the sound matching above still works on this PC.'}</small></label>
    <label className="control-label checkbox-setting"><span><input type="checkbox" aria-label="Use built-in names and technical terms" checked={knownTerms} onChange={e => void onSetting({ knownTerms: e.target.checked })} /> Use built-in names and technical terms</span><small>Syllorbit carries a list of widely used technical terms and Indian names. It fixes their capitals (“Langchain” → “LangChain”) and a one-letter mishearing, but only next to other evidence: another technical term in the sentence, or a known first name directly before a surname. Words in your own dictionary always win, and a name Syllorbit does not know is left exactly as heard.</small></label>
    {pronunciations.length > 0 && <div className="pair-list">{pronunciations.flatMap(item => item.heard.map(form => <div className="pair-row" key={`${item.term}\u0000${form}`}><span>{form}</span><span aria-hidden="true">→</span><strong>{item.term}</strong><button className="icon-button" aria-label={`Forget that ${item.term} is heard as ${form}`} onClick={() => remove(item.term, form)}>×</button></div>))}</div>}
  </article>;
}
