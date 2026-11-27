// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MeetingNotesPage, { PC_AUDIO_CONSTRAINTS } from '../src/ui/MeetingNotesPage';

const note = { id: 'note-1', title: 'Podcast', createdAt: '', updatedAt: '', status: 'draft' as const, durationSeconds: 0, recordingPath: '', model: '', language: '', transcript: '', thoughts: '', summary: '', summaryType: 'concise' as const, chat: [] };

class FakeRecorder {
  static isTypeSupported = () => true;
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1])], { type: this.mimeType }) }); this.onstop?.(); }
}

const applied: MediaTrackConstraints[] = [];
function stream(video = false) {
  const tracks = [{ kind: 'audio', readyState: 'live', stop: vi.fn(), onended: null, applyConstraints: vi.fn(async (value: MediaTrackConstraints) => { applied.push(value); }) }, ...(video ? [{ kind: 'video', readyState: 'live', stop: vi.fn(), onended: null }] : [])];
  return { getTracks: () => tracks, getAudioTracks: () => tracks.filter(track => track.kind === 'audio'), getVideoTracks: () => tracks.filter(track => track.kind === 'video') } as unknown as MediaStream;
}

// The PC source plays a loud signal, the microphone a quiet one.
function audioContext() {
  return class {
    state = 'running';
    createMediaStreamDestination() { return { stream: stream(), connect() { throw new Error('no outputs'); } }; }
    createMediaStreamSource(source: MediaStream) { return { pc: source.getVideoTracks().length > 0, connect(target: { source?: boolean }) { (target as { pc?: boolean }).pc = this.pc; return target; } }; }
    createGain() { const gain = { gain: { value: 1 }, pc: false, connect(target: { pc?: boolean }) { target.pc = target.pc || gain.pc; return target; } }; return gain; }
    createAnalyser() { const node = { fftSize: 512, pc: false, getFloatTimeDomainData: (values: Float32Array) => values.fill(node.pc ? 0.1 : 0.01) }; return node; }
    close() { this.state = 'closed'; return Promise.resolve(); }
  };
}

describe('meeting capture of PC audio in any language', () => {
  let root: Root;
  let container: HTMLDivElement;
  let flow: Record<string, ReturnType<typeof vi.fn>>;
  const originals = { recorder: globalThis.MediaRecorder, context: globalThis.AudioContext, devices: navigator.mediaDevices, arrayBuffer: Blob.prototype.arrayBuffer };
  const button = (label: string) => Array.from(container.querySelectorAll('button')).find(item => item.textContent === label);

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    applied.length = 0;
    globalThis.MediaRecorder = FakeRecorder as unknown as typeof MediaRecorder;
    globalThis.AudioContext = audioContext() as unknown as typeof AudioContext;
    if (!Blob.prototype.arrayBuffer) Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: async () => new Uint8Array([1]).buffer });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => stream()), getDisplayMedia: vi.fn(async () => stream(true)) } });
    let stored = [note];
    flow = {
      listMeetingNotes: vi.fn(async () => stored), createMeetingNote: vi.fn(async () => note),
      updateMeetingNote: vi.fn(async (id: string, patch: Record<string, unknown>) => { const updated = { ...stored.find(item => item.id === id)!, ...patch }; stored = [updated as typeof note]; return updated; }),
      deleteMeetingNote: vi.fn(), enableMeetingCapture: vi.fn(async (enabled: boolean) => ({ enabled })), pauseShortcutsForMeeting: vi.fn(async () => ({})),
      setRecordingLevel: vi.fn(async () => ({})), setIndicatorState: vi.fn(async () => ({})), onTranscriptionProgress: vi.fn(() => () => undefined),
      saveRecording: vi.fn(async () => ({ saved: true, path: 'C:\\rec\\podcast.webm', bytes: 10 })),
      transcribe: vi.fn(async () => ({ text: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ', language: 'pa', languageProbability: 0.9, segments: [{ start: 0, end: 2, text: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ' }] })),
      copyText: vi.fn(), generateMeetingSummary: vi.fn(), askMeetingNote: vi.fn(),
    };
    Object.assign(window, { flow });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    await act(async () => { root.render(<MeetingNotesPage hidden={false} providerId="" providerName="" model="base" language="auto" vocabulary={[]} microphoneId="" downloadedModels={['base']} onRecordingChange={vi.fn()} onMessage={vi.fn()} />); await new Promise(resolve => setTimeout(resolve, 0)); });
    await act(async () => { (container.querySelector('.meeting-note-item') as HTMLButtonElement).click(); });
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
    globalThis.MediaRecorder = originals.recorder;
    globalThis.AudioContext = originals.context;
    if (originals.arrayBuffer) Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: originals.arrayBuffer });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: originals.devices });
  });

  it('captures PC audio without the microphone echo cancellation and noise suppression', async () => {
    await act(async () => { button('Start recording')!.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(PC_AUDIO_CONSTRAINTS).toEqual({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    expect(navigator.mediaDevices.getDisplayMedia).toHaveBeenCalledWith({ audio: PC_AUDIO_CONSTRAINTS, video: true });
    expect(applied).toContainEqual(PC_AUDIO_CONSTRAINTS);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ audio: expect.objectContaining({ echoCancellation: true }) });
  });

  it('shows separate live levels for the microphone and PC audio', async () => {
    await act(async () => { button('Start recording')!.click(); await new Promise(resolve => setTimeout(resolve, 250)); });
    const levels = container.querySelector('[aria-label="Live audio levels"]');
    expect(levels?.textContent).toContain('Mic');
    expect(levels?.textContent).toContain('PC');
    const widths = Array.from(levels!.querySelectorAll('i')).map(bar => parseInt((bar as HTMLElement).style.width, 10));
    expect(widths[1]).toBeGreaterThan(widths[0]);
    expect(flow.setRecordingLevel).toHaveBeenCalled();
  });

  it('transcribes in the language chosen for this recording, such as Punjabi', async () => {
    const select = container.querySelector('select[aria-label="Recording language"]') as HTMLSelectElement;
    expect(Array.from(select.options).some(option => option.value === 'pa' && option.textContent === 'Punjabi')).toBe(true);
    await act(async () => { select.value = 'pa'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => { button('Start recording')!.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
    await act(async () => { button('Stop and process')!.click(); await new Promise(resolve => setTimeout(resolve, 40)); });
    expect(flow.transcribe).toHaveBeenCalledWith(expect.any(String), 'C:\\rec\\podcast.webm', 'base', 'pa', [], expect.objectContaining({ purpose: 'meeting' }));
    expect(container.textContent).toContain('ਸਤ ਸ੍ਰੀ ਅਕਾਲ');
    expect(container.textContent).toContain('Transcript language: Punjabi');
  });

  it('follows the saved transcription language once settings load', async () => {
    const select = () => container.querySelector('select[aria-label="Recording language"]') as HTMLSelectElement;
    expect(select().value).toBe('auto');
    await act(async () => { root.render(<MeetingNotesPage hidden={false} providerId="" providerName="" model="base" language="pa" vocabulary={[]} microphoneId="" downloadedModels={['base']} onRecordingChange={vi.fn()} onMessage={vi.fn()} />); });
    expect(select().value).toBe('pa');
    await act(async () => { button('Start recording')!.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
    await act(async () => { button('Stop and process')!.click(); await new Promise(resolve => setTimeout(resolve, 40)); });
    expect(flow.transcribe).toHaveBeenCalledWith(expect.any(String), 'C:\\rec\\podcast.webm', 'base', 'pa', [], expect.objectContaining({ purpose: 'meeting' }));
  });

  it('offers suggested questions and a podcast recap summary style', async () => {
    await act(async () => { button('Ask')!.click(); });
    await act(async () => { button('What are the key takeaways?')!.click(); });
    expect((container.querySelector('#meeting-question') as HTMLTextAreaElement).value).toBe('What are the key takeaways?');
    await act(async () => { button('Smart notes')!.click(); });
    const styles = Array.from((container.querySelector('select[aria-label="Summary style"]') as HTMLSelectElement).options).map(option => option.value);
    expect(styles).toContain('podcast');
  });
});
