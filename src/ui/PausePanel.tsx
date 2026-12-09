import { useEffect, useState } from 'react';

type Layout = 'paragraphs' | 'lines' | 'bullets' | 'numbered' | 'off';
type Mode = 'natural' | 'paragraph' | 'line' | 'bullets' | 'numbered' | 'continuous';
type Props = {
  layout: Layout; pauseMode: 'smart' | 'strict'; pauseSeconds: number; adaptive: boolean; autoLists?: boolean;
  onSetting: (patch: Record<string, unknown>) => void;
};

const MODES: { id: Mode; label: string; help: string; patch: { pauseLayout: Layout; pauseMode?: 'smart' | 'strict' } }[] = [
  { id: 'natural', label: 'Natural · paragraphs at finished thoughts', help: 'A pause after a finished sentence starts a new paragraph. A pause in the middle of a sentence is ignored unless it is clearly deliberate.', patch: { pauseLayout: 'paragraphs', pauseMode: 'smart' } },
  { id: 'paragraph', label: 'Paragraph · every pause starts a paragraph', help: 'Every pause longer than the pause length starts a new paragraph, wherever it falls.', patch: { pauseLayout: 'paragraphs', pauseMode: 'strict' } },
  { id: 'line', label: 'Line break · every pause starts a new line', help: 'Every pause longer than the pause length starts a new line.', patch: { pauseLayout: 'lines', pauseMode: 'strict' } },
  { id: 'bullets', label: 'Bullet points · every pause starts a bullet', help: 'Each stretch of speech between pauses becomes one bullet. Six stretches give six bullets.', patch: { pauseLayout: 'bullets', pauseMode: 'strict' } },
  { id: 'numbered', label: 'Numbered points · every pause starts a number', help: 'Each stretch of speech between pauses becomes one numbered point. Six stretches give six points.', patch: { pauseLayout: 'numbered', pauseMode: 'strict' } },
  { id: 'continuous', label: 'Continuous · ignore pauses', help: 'Pauses never change the layout. Say “new paragraph” for an explicit break.', patch: { pauseLayout: 'off' } },
];

export function modeOf(layout: Layout, pauseMode: 'smart' | 'strict'): Mode {
  if (layout === 'off') return 'continuous';
  if (layout === 'lines') return 'line';
  if (layout === 'bullets') return 'bullets';
  if (layout === 'numbered') return 'numbered';
  return pauseMode === 'strict' ? 'paragraph' : 'natural';
}

export function PausePanel({ layout, pauseMode, pauseSeconds, adaptive, autoLists = true, onSetting }: Props) {
  const mode = modeOf(layout, pauseMode);
  const current = MODES.find(item => item.id === mode)!;
  const [profile, setProfile] = useState<Awaited<ReturnType<typeof window.flow.getPauseProfile>> | null>(null);
  const load = () => { window.flow.getPauseProfile?.().then(setProfile).catch(() => setProfile(null)); };
  useEffect(load, [pauseSeconds, adaptive]);
  const lengths = [0.5, 0.7, 0.9, 1.1, 1.5, 2, 3];
  if (!lengths.includes(pauseSeconds)) lengths.push(pauseSeconds);
  const legacySmart = pauseMode === 'smart' && (layout === 'lines' || layout === 'bullets' || layout === 'numbered');
  const learned = profile ? profile.sentence + profile.inside : 0;
  return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">DICTATION</p><h2>Pauses and points</h2></div></div>
    <label className="control-label">When I pause<select aria-label="Pause formatting mode" value={mode} onChange={e => onSetting(MODES.find(item => item.id === e.target.value)!.patch)}>{MODES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select><small>{current.help}{mode !== 'continuous' && mode !== 'natural' ? ' AI editing may fix the words inside a point but can never merge, split or drop points.' : ''}</small></label>
    {legacySmart && <label className="control-label checkbox-setting"><span><input type="checkbox" aria-label="Follow every pause exactly" checked={false} onChange={() => onSetting({ pauseMode: 'strict' })} /> Follow every pause exactly</span><small>Right now pauses in the middle of a sentence are ignored. Tick this for one point per pause.</small></label>}
    {layout !== 'off' && <label className="control-label">Pause length<select aria-label="Pause length" value={pauseSeconds} onChange={e => onSetting({ pauseSeconds: Number(e.target.value) })}>{lengths.sort((a, b) => a - b).map(n => <option key={n} value={n}>{n} seconds</option>)}</select><small>How long you stay silent to start the next {mode === 'bullets' || mode === 'numbered' ? 'point' : mode === 'line' ? 'line' : 'paragraph'}. Syllorbit measures silence from the recording itself, so this works with every speech model, including ones that return no timestamps.</small></label>}
    {layout !== 'off' && <label className="control-label checkbox-setting"><span><input type="checkbox" aria-label="Adapt to my pauses" checked={adaptive} onChange={e => onSetting({ pauseAdaptive: e.target.checked })} /> Adapt to how I pause</span><small>{mode === 'natural' ? 'Learns how long you usually pause between sentences and while thinking, and adjusts to you.' : 'Used in Natural mode. The strict modes always follow the pause length above.'} Only pause lengths are stored, on this PC: {learned ? `${learned} measured so far${profile?.thresholds.sentenceThreshold ? `; your pause between points is about ${profile.thresholds.sentenceThreshold} s` : profile?.ready ? '; no personal pattern found yet, using the pause length above' : '; still learning'}.` : 'none yet.'}{learned > 0 && <> <button type="button" className="link-button" onClick={() => { void window.flow.clearPauseProfile().then(load); }}>Forget</button></>}</small></label>}
    <label className="control-label checkbox-setting"><span><input type="checkbox" aria-label="Write spoken lists as lists" checked={autoLists} disabled={mode === 'bullets' || mode === 'numbered'} onChange={e => onSetting({ autoLists: e.target.checked })} /> Write spoken lists as lists</span><small>{mode === 'bullets' || mode === 'numbered' ? 'Not used in this mode: every pause already starts a point.' : 'When you announce a list (“we should prioritise three things…”) or number the items aloud (“first…, second…, third…”), Syllorbit writes a lead-in line and one item per line. Ordinary sentences with a few words joined by “and” stay as sentences.'}</small></label>
  </article>;
}
