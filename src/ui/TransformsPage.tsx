import { useEffect, useState } from 'react';

type Props = {
  settings: { transforms: CustomTransform[]; defaultTransformId: string; transformShortcutEnabled: boolean };
  hasProvider: boolean;
  onUpdate: (patch: { transforms?: CustomTransform[]; defaultTransformId?: string }) => Promise<void> | void;
  onMessage: (message: string) => void;
};

// Select text in any app and press Alt+Shift+T to run the default transform.
export default function TransformsPage({ settings, hasProvider, onUpdate, onMessage }: Props) {
  const [list, setList] = useState<TransformInfo[]>([]);
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [sample, setSample] = useState('');
  const [result, setResult] = useState('');
  const [running, setRunning] = useState('');

  async function refresh() { try { setList(await window.flow.listTransforms()); } catch { setList([]); } }
  useEffect(() => { void refresh(); }, [settings.transforms]);

  async function add() {
    const cleanName = name.trim().slice(0, 40), cleanPrompt = prompt.trim().slice(0, 1000);
    if (!cleanName || !cleanPrompt) return;
    if (settings.transforms.length >= 20) { onMessage('You can keep up to 20 custom transforms'); return; }
    const item = { id: `custom-${Date.now().toString(36)}`, name: cleanName, prompt: cleanPrompt };
    await onUpdate({ transforms: [...settings.transforms, item] });
    setName(''); setPrompt('');
  }
  async function remove(id: string) {
    await onUpdate({ transforms: settings.transforms.filter(item => item.id !== id), ...(settings.defaultTransformId === id ? { defaultTransformId: 'polish' } : {}) });
  }
  async function trySample(id: string) {
    if (!sample.trim()) { onMessage('Type some sample text first'); return; }
    setRunning(id); setResult('');
    try { const out = await window.flow.runTransform(id, sample); setResult(out.text); }
    catch (e) { onMessage(e instanceof Error ? e.message : 'The transform failed'); }
    finally { setRunning(''); }
  }

  return <div className="settings-grid" id="transforms">
    <article className="panel settings-panel">
      <div className="panel-heading"><div><p className="eyebrow">ALT+SHIFT+T</p><h2>Your transforms</h2></div><span className="count-pill">{list.length}</span></div>
      <p>Highlight text in any app and press Alt+Shift+T. Syllorbit rewrites it with the default transform and pastes the result back. Press Alt+Shift+X to undo.{hasProvider ? '' : ' Save and select an AI provider in Settings first.'}{settings.transformShortcutEnabled ? '' : ' The shortcut is off in Settings.'}</p>
      <div className="transform-list">{list.map(item => <div className={`transform-row${item.id === settings.defaultTransformId ? ' is-default' : ''}`} key={item.id}>
        <label><input type="radio" name="default-transform" aria-label={`Use ${item.name} as default`} checked={item.id === settings.defaultTransformId} onChange={() => void onUpdate({ defaultTransformId: item.id })} /> <strong>{item.name}</strong>{item.builtin ? <small> · built-in</small> : null}</label>
        <span className="transform-prompt">{item.prompt}</span>
        <div className="actions"><button className="button button-quiet button-small" disabled={!hasProvider || Boolean(running)} onClick={() => void trySample(item.id)}>{running === item.id ? 'Running…' : 'Try'}</button>{!item.builtin && <button className="button button-quiet button-small" onClick={() => void remove(item.id)}>Delete</button>}</div>
      </div>)}</div>
    </article>
    <article className="panel settings-panel">
      <div className="panel-heading"><div><p className="eyebrow">CUSTOM</p><h2>Add a transform</h2></div></div>
      <label className="control-label">Name<input aria-label="Transform name" value={name} maxLength={40} placeholder="e.g. Reply to customer" onChange={e => setName(e.target.value)} /></label>
      <label className="control-label">Instruction<textarea aria-label="Transform instruction" rows={3} value={prompt} maxLength={1000} placeholder="e.g. Turn this into a short, warm reply that thanks the customer and gives the next step." onChange={e => setPrompt(e.target.value)} /></label>
      <button className="button button-primary button-small" disabled={!name.trim() || !prompt.trim()} onClick={() => void add()}>Add transform</button>
      <label className="control-label">Try it on sample text<textarea aria-label="Sample text" rows={3} value={sample} placeholder="Paste text here, then press Try on any transform." onChange={e => setSample(e.target.value)} /></label>
      {result && <><textarea readOnly aria-label="Transform result" className="transcript-output" value={result} /><button className="button button-quiet button-small" onClick={() => void window.flow.copyText(result).then(() => onMessage('Result copied'))}>Copy result</button></>}
    </article>
  </div>;
}
