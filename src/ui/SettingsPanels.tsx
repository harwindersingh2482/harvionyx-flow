// Settings panels added with Syllorbit 1.0: privacy, data management and about.
import { useEffect, useState } from 'react';
import { Icon } from './icons';
import harvionyxInk from './assets/harvionyx-logo-ink.png';
import harvionyxWhite from './assets/harvionyx-logo-white.png';
import { errorText, syllorbit, type AppInfo, type ImportPreview, type ImportSource } from './syllorbit-api';

type Patch = (patch: Record<string, unknown>) => void;

export function AppearancePanel({ theme, onSetting }: { theme: string; onSetting: Patch }) {
  return <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">LOOK</p><h2>Appearance</h2></div></div>
    <label className="control-label">Appearance<select aria-label="Appearance" value={theme} onChange={event => onSetting({ theme: event.target.value })}><option value="system">Match system</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
  </article>;
}

export function PrivacyPanel({ saveHistory, saveRecordings, retentionDays, cloudSpeech, aiOn, providerName, onSetting }: { saveHistory: boolean; saveRecordings: boolean; retentionDays: number; cloudSpeech: boolean; aiOn: boolean; providerName: string; onSetting: Patch }) {
  return <>
    <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">WHAT IS KEPT</p><h2>History and recordings</h2></div></div>
      <label className="control-label checkbox-setting"><span><input type="checkbox" aria-label="Keep dictation history" checked={saveHistory} onChange={event => onSetting({ saveHistory: event.target.checked })} /> Keep dictation history</span><small>Saves the text of past dictations on this computer. Turning this off does not delete what is already saved.</small></label>
      <label className="control-label checkbox-setting"><span><input type="checkbox" aria-label="Keep audio recordings" checked={saveRecordings} onChange={event => onSetting({ saveRecordings: event.target.checked })} /> Keep audio recordings</span><small>When off, dictation audio is deleted as soon as it has been transcribed. Audio you import and meeting audio follow their own settings.</small></label>
      <label className="control-label">Delete old history and audio<select aria-label="Automatic deletion" value={String(retentionDays)} onChange={event => onSetting({ retentionDays: Number(event.target.value) })}><option value="0">Never</option><option value="7">After 7 days</option><option value="30">After 30 days</option><option value="90">After 90 days</option><option value="365">After 1 year</option></select></label>
      <p className="settings-note">Automatic deletion runs when Syllorbit starts and every few hours while it is open.</p>
    </article>
    <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">WHERE YOUR DATA GOES</p><h2>Processing</h2></div></div>
      <ul className="fact-list">
        <li><Icon name={cloudSpeech ? 'cloud' : 'cpu'} /><span><strong>Speech recognition: {cloudSpeech ? 'cloud provider' : 'on this computer'}</strong><small>{cloudSpeech ? `Audio is sent to ${providerName || 'your provider'} for transcription. If it fails, the local model is used.` : 'Audio is transcribed locally and is not uploaded.'}</small></span></li>
        <li><Icon name="spark" /><span><strong>AI writing: {aiOn ? `on, using ${providerName || 'your provider'}` : 'off'}</strong><small>{aiOn ? 'Transcribed text is sent to the provider you chose when AI clean-up or an AI command runs.' : 'No text is sent to any AI service.'}</small></span></li>
        <li><Icon name="shield" /><span><strong>No account, no telemetry to Harvionyx</strong><small>Syllorbit contacts the internet only to download models, check for updates (optional) and reach providers you add.</small></span></li>
      </ul>
    </article>
    <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">HOW IT IS STORED</p><h2>Storage and security</h2></div></div>
      <ul className="fact-list">
        <li><Icon name="lock" /><span><strong>API keys are encrypted</strong><small>Keys are protected with your operating system’s credential encryption. They are never written to logs, diagnostic exports or backups.</small></span></li>
        <li><Icon name="database" /><span><strong>History and settings are not encrypted by Syllorbit</strong><small>They are ordinary files in your user profile, protected by your Windows account and by disk encryption such as BitLocker if you use it.</small></span></li>
        <li><Icon name="info" /><span><strong>No application lock</strong><small>Syllorbit does not have a PIN or password lock. Anyone signed in to your account on this computer can open it.</small></span></li>
      </ul>
    </article>
  </>;
}

export function DataPanel({ onMessage, onChanged }: { onMessage: (text: string) => void; onChanged: () => void }) {
  const api = syllorbit();
  const [sources, setSources] = useState<ImportSource[]>([]), [preview, setPreview] = useState<ImportPreview | null>(null), [picked, setPicked] = useState<string[]>([]), [canUndo, setCanUndo] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { void api.getImportSources?.().then(value => setSources(value.sources)).catch(() => undefined); void api.canUndoImport?.().then(setCanUndo).catch(() => undefined); }, [api]);
  async function run(task: () => Promise<void>) { setBusy(true); try { await task(); } finally { setBusy(false); } }
  const exportBackup = () => run(async () => { try { const saved = await api.exportBackup?.(); if (saved) onMessage(`Backup saved as ${saved.name}`); } catch (failure) { onMessage(errorText(failure, 'The backup could not be saved')); } });
  const choose = (id: string) => run(async () => { try { const found = await api.chooseImport?.(id); if (found) { setPreview(found); setPicked(found.categories.filter(item => item.added > 0).map(item => item.id)); } } catch (failure) { setPreview(null); onMessage(errorText(failure, 'That file could not be read')); } });
  const apply = () => run(async () => { if (!preview) return; try { const result = await api.applyImport?.(preview.token, picked); const total = Object.values(result?.added || {}).reduce((sum, count) => sum + (Number(count) || 0), 0); setPreview(null); setCanUndo(true); onChanged(); onMessage(`Imported ${total} item${total === 1 ? '' : 's'}`); } catch (failure) { onMessage(`${errorText(failure, 'The import failed')}. Nothing was changed.`); } });
  const undo = () => run(async () => { try { if (await api.undoImport?.()) { setCanUndo(false); onChanged(); onMessage('The last import was undone'); } } catch (failure) { onMessage(errorText(failure, 'The import could not be undone')); } });
  return <>
    <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">BACK UP</p><h2>Back up your data</h2></div></div>
      <p>Saves your dictionary, corrections, snippets, writing style, preferences, history, meeting notes and scratchpad to one file.</p>
      <p className="settings-note">API keys and audio recordings are not included. The backup file is compressed, not encrypted, so store it somewhere you trust.</p>
      <button className="button button-secondary button-small" disabled={busy} onClick={() => void exportBackup()}><Icon name="download" size={16} /> Save a backup…</button>
    </article>
    <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">BRING DATA IN</p><h2>Restore or import</h2></div></div>
      <p>Existing entries are kept. Only new items are added, and you choose what to bring in before anything changes.</p>
      <div className="source-list">{sources.map(source => <div key={source.id} className={`source-row${source.supported ? '' : ' is-disabled'}`}><span><strong>{source.label}</strong><small>{source.detail}</small></span>{source.supported ? <button className="button button-secondary button-small" disabled={busy} onClick={() => void choose(source.id)}>Choose…</button> : <em>Not supported</em>}</div>)}</div>
      {preview && <div className="import-preview" aria-live="polite"><strong>Found in {preview.source}</strong>
        {preview.categories.map(item => <label key={item.id} className="checkbox-setting"><span><input type="checkbox" checked={picked.includes(item.id)} disabled={!item.added} onChange={event => setPicked(current => event.target.checked ? [...current, item.id] : current.filter(id => id !== item.id))} /> {item.label}</span><small>{item.added} new{item.duplicates ? ` · ${item.duplicates} already here` : ''}{item.overLimit ? ` · ${item.overLimit} over the limit` : ''}</small></label>)}
        {preview.skipped > 0 && <small>{preview.skipped} unreadable or unsafe entries were left out.</small>}
        <small>{preview.notes.join(' ')}</small>
        <div className="button-row"><button className="button button-secondary button-small" disabled={busy || !picked.length} onClick={() => void apply()}>Import selected</button><button className="button button-quiet button-small" disabled={busy} onClick={() => setPreview(null)}>Cancel</button></div></div>}
      {canUndo && <p className="settings-note">A copy of your data from before the last import is kept. <button className="link-button" disabled={busy} onClick={() => void undo()}>Undo last import</button></p>}
    </article>
  </>;
}

export function AboutPanel({ update, checkForUpdates, onSetting, onMessage, onRunSetup }: { update: { available?: boolean; latest?: string; current?: string } | null; checkForUpdates: boolean; onSetting: Patch; onMessage: (text: string) => void; onRunSetup: () => void }) {
  const api = syllorbit();
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => { void api.getAppInfo?.().then(setInfo).catch(() => undefined); }, [api]);
  const open = (action: (() => Promise<unknown>) | undefined, failure: string) => void (action ? action().catch(error => onMessage(errorText(error, failure))) : undefined);
  return <>
    <article className="panel settings-panel about-panel"><div className="about-head"><div><h2>Syllorbit</h2><p className="about-by">by Harvionyx</p></div><span className="about-version">Version {info?.version || '1.0.0'}</span></div>
      <p>Your voice, in motion. Free, private dictation that works in any application.</p>
      <div className="about-maker"><span className="maker-logo"><img className="for-dark" src={harvionyxWhite} alt="Harvionyx" /><img className="for-light" src={harvionyxInk} alt="Harvionyx" /></span><p>Syllorbit is made by Harvionyx.</p></div>
      <p className="settings-note">{update?.available ? `Version ${update.latest} is available.` : checkForUpdates ? 'You are up to date as of the last check.' : 'Automatic update checks are off.'}</p>
      <label className="control-label checkbox-setting"><span><input type="checkbox" aria-label="Check for updates automatically" checked={checkForUpdates} onChange={event => onSetting({ checkForUpdates: event.target.checked })} /> Check for updates automatically</span><small>Asks the release page for the newest version number. Nothing about you is sent.</small></label>
      <div className="button-row">
        {update?.available && <button className="button button-secondary button-small" onClick={() => open(() => window.flow.openUpdatePage(), 'Could not open the download page')}>Get the update</button>}
        <button className="button button-quiet button-small" onClick={() => open(() => api.openLink!('website'), 'Could not open the website')}>harvionyx.com <Icon name="external" size={14} /></button>
        <button className="button button-quiet button-small" onClick={() => open(api.openThirdPartyNotices, 'The notices file could not be opened')}>Third-party licences</button>
      </div>
    </article>
    <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">SETUP</p><h2>Run setup again</h2></div></div>
      <p>Walk through the setup steps again: microphone, speech model, shortcut and preferences. Your data and current settings are kept.</p>
      <button className="button button-secondary button-small" onClick={onRunSetup}>Run setup again</button>
      {info?.migration.status === 'migrated' || info?.migration.status === 'already-migrated' ? <p className="settings-note">Your data was carried over from Harvionyx Flow. The original folder was left untouched{info.migration.keptOriginalAt ? ` at ${info.migration.keptOriginalAt}` : ''}.</p> : null}
    </article>
    <article className="panel settings-panel"><div className="panel-heading"><div><p className="eyebrow">PRIVACY</p><h2>Privacy summary</h2></div></div>
      <p>Syllorbit needs no account. Speech is recognised on this computer unless you choose a cloud provider. Details are under Privacy and Security.</p>
    </article>
  </>;
}
