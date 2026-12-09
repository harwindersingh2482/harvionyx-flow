import { useEffect, useState } from 'react';

type Props = { enabled: boolean; onSetting: (patch: Record<string, unknown>) => void };

const W = 1000, H = 150, TOP = 14, WAVE = 92, AXIS = WAVE + TOP + 8;
const seconds = (value: number) => `${Math.round(value * 100) / 100} s`;
const STAGE_LABELS: Record<string, string> = { stt: 'Speech recognition', layout: 'Pause layout', cleanup: 'Local clean-up', edit: 'AI editing', total: 'Total' };

function Timeline({ trace }: { trace: DictationTrace }) {
  const timeline = trace.timeline;
  const words = trace.provider.words;
  const duration = Math.max(timeline?.duration || 0, trace.recording.seconds || 0, words.at(-1)?.e || 0, 0.1);
  const x = (time: number) => Math.max(0, Math.min(W, time / duration * W));
  const levels = timeline?.levels;
  const floor = Math.min(-70, (timeline?.noiseDb ?? -60) - 6), ceiling = Math.max(-20, (timeline?.speechDb ?? -20) + 3);
  const y = (db: number) => TOP + WAVE - Math.max(0, Math.min(1, (db - floor) / (ceiling - floor))) * WAVE;
  const area = levels && levels.db.length > 1
    ? `M0,${TOP + WAVE} ` + levels.db.map((db, index) => `L${x(index * levels.step).toFixed(1)},${y(db).toFixed(1)}`).join(' ') + ` L${x(levels.db.length * levels.step).toFixed(1)},${TOP + WAVE} Z`
    : '';
  const step = duration <= 12 ? 1 : duration <= 40 ? 5 : duration <= 120 ? 10 : duration <= 600 ? 60 : 300;
  const ticks: number[] = [];
  for (let t = 0; t <= duration; t += step) ticks.push(t);
  const decisions = trace.pause.decisions;
  return <figure className="trace-timeline">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Audio timeline, ${seconds(duration)}: ${decisions.length} pauses measured, ${trace.pause.breaks} breaks placed`} preserveAspectRatio="none">
      <rect x="0" y={TOP} width={W} height={WAVE} className="trace-bg" />
      {decisions.map((note, index) => <rect key={`p${index}`} x={x(note.start)} y={TOP} width={Math.max(1.5, x(note.end) - x(note.start))} height={WAVE} className={note.action === 'break' ? 'trace-pause is-break' : 'trace-pause'}><title>{`Pause ${seconds(note.seconds)} at ${seconds(note.start)}: ${note.action === 'break' ? 'break' : 'no break'} (${note.reason})`}</title></rect>)}
      {area ? <path d={area} className="trace-wave" /> : <text x={W / 2} y={TOP + WAVE / 2} textAnchor="middle" className="trace-empty">No loudness data for this recording</text>}
      {decisions.filter(note => note.action === 'break').map((note, index) => { const at = x((note.start + note.end) / 2); return <g key={`b${index}`}><line x1={at} x2={at} y1={TOP - 4} y2={TOP + WAVE} className="trace-break" /><text x={at} y={TOP - 5} textAnchor="middle" className="trace-break-label">{index + 1}</text></g>; })}
      {words.map((word, index) => <line key={`w${index}`} x1={x(word.s)} x2={x(word.e)} y1={AXIS + 4} y2={AXIS + 4} className="trace-word"><title>{`${word.w} · ${seconds(word.s)}–${seconds(word.e)}`}</title></line>)}
      <line x1="0" x2={W} y1={AXIS + 12} y2={AXIS + 12} className="trace-axis" />
      {ticks.map(t => <g key={t}><line x1={x(t)} x2={x(t)} y1={AXIS + 12} y2={AXIS + 16} className="trace-axis" /><text x={Math.min(W - 12, x(t) + 3)} y={AXIS + 27} className="trace-tick">{t}s</text></g>)}
    </svg>
    <figcaption><span><i className="swatch swatch-wave" /> Loudness</span><span><i className="swatch swatch-break" /> Pause that made a break (numbered)</span><span><i className="swatch swatch-pause" /> Pause ignored</span><span><i className="swatch swatch-word" /> {words.length ? 'Words, by the provider’s timestamps' : 'Provider sent no word timestamps'}</span></figcaption>
  </figure>;
}

const REPAIR_KINDS: Record<string, string> = { duplicate: 'repeated words', replace: 'corrected', merge: 'restated', restart: 'restart', rephrase: 'rephrased', abandoned: 'unfinished start' };

export function DictationTracePanel({ enabled, onSetting }: Props) {
  const [list, setList] = useState<DictationTraceSummary[]>([]);
  const [trace, setTrace] = useState<DictationTrace | null>(null);
  const [error, setError] = useState('');
  const refresh = () => { window.flow.listTraces?.().then(items => { setList(items); setError(''); }).catch(() => setError('Could not read dictation details')); };
  useEffect(() => { refresh(); const off = window.flow.onFlowEvent?.(event => { if (event.type === 'history-changed') window.setTimeout(refresh, 400); }); return () => { off?.(); }; }, []);
  const open = (id: string) => { window.flow.getTrace(id).then(setTrace).catch(() => setError('Could not open that dictation')); };
  const clear = () => { void window.flow.clearTraces().then(() => { setTrace(null); refresh(); }); };
  const timings = trace ? Object.entries(trace.timings).filter(([, value]) => Number.isFinite(value)) : [];
  const total = trace?.timings.total || 1;
  return <article className="panel diagnostics-panel trace-panel"><div className="panel-heading"><div><p className="eyebrow">DICTATION DETAILS</p><h2>What happened to each dictation</h2></div><button className="button button-quiet button-small" onClick={refresh}>Refresh</button></div>
    <label className="control-label checkbox-setting"><span><input type="checkbox" aria-label="Record dictation details" checked={enabled} onChange={e => onSetting({ dictationTrace: e.target.checked })} /> Record dictation details</span><small>Off by default. When on, Syllorbit keeps the last 30 dictations with their measured pauses, the provider’s timestamps, the text after every step and the time each step took. These contain what you said, so they stay on this PC and are never part of the diagnostics export.</small></label>
    {error && <p className="empty-state">{error}</p>}
    {list.length === 0 ? <p className="empty-state">{enabled ? 'Nothing recorded yet. Dictate something, then come back here.' : 'Turn this on, then dictate, to see the pauses Syllorbit heard and every decision it made.'}</p> : <div className="trace-list">{list.map(item => <button key={item.id} className={`trace-row${trace?.id === item.id ? ' is-open' : ''}`} onClick={() => open(item.id)}><strong>{new Date(item.at).toLocaleString()}</strong><span>{item.seconds !== null ? seconds(item.seconds) : '—'} · {item.pauses} pauses → {item.breaks} breaks · {item.engine || 'engine ?'}{item.editor ? ` · AI ${item.editor}` : ''}{item.totalMs !== null ? ` · ${item.totalMs} ms` : ''}</span></button>)}<button className="button button-quiet button-small" onClick={clear}>Delete all details</button></div>}
    {trace && <div className="trace-detail">
      <div className="diagnostic-grid"><div><small>Recording</small><strong>{trace.recording.seconds !== null ? seconds(trace.recording.seconds) : 'Unknown length'}</strong><span>{trace.engine} · {trace.model || 'default model'}{trace.language ? ` · ${trace.language}` : ''}</span></div><div><small>Speech regions</small><strong>{trace.timeline ? trace.timeline.pauses.length + (trace.timeline.speech ? 1 : 0) : '—'}</strong><span>{trace.timeline?.speech ? `Speech from ${seconds(trace.timeline.speech.start)} to ${seconds(trace.timeline.speech.end)}` : 'Recording could not be measured'}</span></div><div><small>Pauses → breaks</small><strong>{trace.pause.heard} → {trace.pause.breaks}</strong><span>Placed using {trace.pause.source}{trace.pause.estimated ? ` · ${trace.pause.estimated} placed by estimate` : ''}</span></div><div><small>Mode</small><strong>{trace.settings.layout} · {trace.settings.mode}</strong><span>Pause length {trace.settings.pauseSeconds} s{trace.pause.thresholds ? ` · sentence ${trace.pause.thresholds.sentence ?? '—'} s · inside ${trace.pause.thresholds.inside ?? '—'} s` : ''}</span></div><div><small>Provider timestamps</small><strong>{trace.provider.words.length} words</strong><span>{trace.provider.segments.length} segments</span></div><div><small>AI editor</small><strong>{trace.editor.outcome || 'off'}</strong><span>{trace.editor.reason || (trace.editor.wordsRestored ? `${trace.editor.wordsRestored} words restored` : 'No changes rejected')}</span></div></div>
      <Timeline trace={trace} />
      <h3>Pauses and decisions</h3>
      {trace.pause.decisions.length === 0 ? <p className="empty-state">No pause long enough to consider.</p> : <div className="trace-table" role="table" aria-label="Pause decisions"><div role="row" className="trace-table-head"><span role="columnheader">At</span><span role="columnheader">Silence</span><span role="columnheader">Where</span><span role="columnheader">Decision</span><span role="columnheader">Why</span></div>{trace.pause.decisions.map((note, index) => <div role="row" key={index} className={note.action === 'break' ? 'is-break' : ''}><span role="cell">{seconds(note.start)}</span><span role="cell">{seconds(note.seconds)}</span><span role="cell">{note.kind === 'sentence' ? 'after a sentence' : note.kind === 'inside' ? 'inside a sentence' : '—'}{note.estimated ? ' (estimated)' : ''}</span><span role="cell">{note.action === 'break' ? 'Break' : 'No break'}</span><span role="cell">{note.reason}</span></div>)}</div>}
      <h3>Processing time</h3>
      <div className="trace-timings">{timings.map(([name, value]) => <div key={name}><span>{STAGE_LABELS[name] || name}</span><div className="trace-bar"><i style={{ width: `${Math.max(1, Math.min(100, value / total * 100))}%` }} /></div><strong>{Math.round(value)} ms</strong></div>)}</div>
      <h3>Text after each step</h3>
      <ol className="trace-stages">{trace.stages.map((item, index) => <li key={index}><strong>{item.name}</strong><pre>{item.text}</pre></li>)}<li><strong>Inserted text</strong><pre>{trace.final}</pre></li></ol>
      <h3>Spoken corrections and lists</h3>
      {(trace.repairs?.length || 0) + (trace.lists?.length || 0) === 0 ? <p className="empty-state">None in this dictation.</p> : <div className="pair-list">{(trace.repairs || []).map((item, index) => <div className="pair-row" key={'r' + index}><span>{item.from}</span><span aria-hidden="true">→</span><strong>{item.to}</strong><small>{REPAIR_KINDS[item.kind] || item.kind}</small></div>)}{(trace.lists || []).map((item, index) => <div className="pair-row" key={'l' + index}><span>Spoken list</span><span aria-hidden="true">→</span><strong>{item.items} items</strong><small>{item.kind === 'numbered' ? 'numbered' : 'bullets'}</small></div>)}</div>}
      <h3>Name and term corrections</h3>
      {trace.corrections.length === 0 ? <p className="empty-state">None in this dictation.</p> : <div className="pair-list">{trace.corrections.map((item, index) => <div className="pair-row" key={index}><span>{item.heard}</span><span aria-hidden="true">→</span><strong>{item.term}</strong><small>{item.source || (item.kind ? 'built-in list' : 'dictionary')}</small></div>)}</div>}
      {trace.nameCheck && (trace.nameCheck as { asked?: boolean }).asked && <p className="trace-note">AI name check: {((trace.nameCheck as { proposed?: unknown[] }).proposed || []).length} proposed, {((trace.nameCheck as { accepted?: unknown[] }).accepted || []).length} accepted after the sound check{(trace.nameCheck as { timedOut?: boolean }).timedOut ? ' (did not answer in time, skipped)' : ''} · {String((trace.nameCheck as { ms?: number }).ms ?? 0)} ms</p>}
      {trace.warnings.length > 0 && <><h3>Warnings</h3><ul className="trace-warnings">{trace.warnings.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
    </div>}
  </article>;
}
