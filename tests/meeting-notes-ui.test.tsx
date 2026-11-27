// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MeetingNotesPage from '../src/ui/MeetingNotesPage';

const note = { id: 'note-1', title: 'Project sync', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: 'draft' as const, durationSeconds: 0, recordingPath: '', model: '', language: '', transcript: '', thoughts: '', summary: '', summaryType: 'concise' as const, chat: [] };

class FakeMediaRecorder {
  static latest: FakeMediaRecorder | null = null;
  static stopCalls = 0;
  static isTypeSupported = () => true;
  state: RecordingState = 'inactive';
  mimeType = 'audio/webm;codecs=opus';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(_stream: MediaStream, options?: MediaRecorderOptions) { this.mimeType = options?.mimeType || this.mimeType; FakeMediaRecorder.latest = this; }
  start() { this.state = 'recording'; }
  stop() { FakeMediaRecorder.stopCalls++; this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1])], { type: this.mimeType }) }); this.onstop?.(); }
}

function fakeStream(audio = true, video = false) {
  const tracks = [...(audio ? [{ kind: 'audio', readyState: 'live', stop: vi.fn(), onended: null }] : []), ...(video ? [{ kind: 'video', readyState: 'live', stop: vi.fn(), onended: null }] : [])];
  return { getTracks: () => tracks, getAudioTracks: () => tracks.filter(track => track.kind === 'audio'), getVideoTracks: () => tracks.filter(track => track.kind === 'video') } as unknown as MediaStream;
}

function fakeAudioContext() {
  return class {
    state = 'running';
    createMediaStreamDestination() { return { stream: fakeStream(), connect: vi.fn() }; }
    createMediaStreamSource() { return { connect: vi.fn().mockImplementation((node: unknown) => node) }; }
    createGain() { return { gain: { value: 1 }, connect: vi.fn().mockImplementation(() => ({ connect: vi.fn() })) }; }
    createAnalyser() { return { fftSize: 512, getFloatTimeDomainData: (values: Float32Array) => values.fill(0) }; }
    close() { this.state = 'closed'; return Promise.resolve(); }
  };
}

describe('meeting notes UI capture workflow', () => {
  let root: Root;
  let container: HTMLDivElement;
  let microphone: MediaStream;
  let desktop: MediaStream;
  let flow: Record<string, ReturnType<typeof vi.fn>>;
  let storedNotes: typeof note[];
  const originalMediaRecorder = globalThis.MediaRecorder;
  const originalAudioContext = globalThis.AudioContext;
  const originalMediaDevices = navigator.mediaDevices;
  const originalBlobArrayBuffer = Blob.prototype.arrayBuffer;

  beforeEach(async () => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    microphone = fakeStream(); desktop = fakeStream(true, true);
    storedNotes = [];
    globalThis.MediaRecorder = FakeMediaRecorder as unknown as typeof MediaRecorder;
    globalThis.AudioContext = fakeAudioContext() as unknown as typeof AudioContext;
    if (!Blob.prototype.arrayBuffer) Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: async () => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1]).buffer });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn(async () => microphone), getDisplayMedia: vi.fn(async () => desktop) } });
    flow = {
      listMeetingNotes: vi.fn(async () => storedNotes), createMeetingNote: vi.fn(async () => { storedNotes = [note, ...storedNotes]; return note; }), updateMeetingNote: vi.fn(async (_id, patch) => { const updated = { ...(storedNotes.find(item => item.id === _id) || note), ...patch, updatedAt: new Date().toISOString() }; storedNotes = storedNotes.map(item => item.id === _id ? updated : item); return updated; }), deleteMeetingNote: vi.fn(async () => ({ deleted: true })),
      enableMeetingCapture: vi.fn(async enabled => ({ enabled })), pauseShortcutsForMeeting: vi.fn(async paused => ({ paused })), setRecordingLevel: vi.fn(async level => ({ level })), setIndicatorState: vi.fn(async state => ({ state })),
      onTranscriptionProgress: vi.fn(() => () => undefined),
      saveRecording: vi.fn(async () => ({ saved: true, path: 'C:\\recordings\\meeting.webm', bytes: 100 })), transcribe: vi.fn(async () => ({ text: 'We will review the launch plan.', language: 'en', languageProbability: 0.98 })), copyText: vi.fn(async () => ({ copied: true })), generateMeetingSummary: vi.fn(), askMeetingNote: vi.fn(),
    };
    Object.assign(window, { flow });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    await act(async () => { root.render(<MeetingNotesPage hidden={false} providerId="" providerName="" model="base" language="auto" vocabulary={[]} microphoneId="mic-1" downloadedModels={['base']} liveTranscript={false} onRecordingChange={vi.fn()} onMessage={vi.fn()} />); await Promise.resolve(); });
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
    globalThis.MediaRecorder = originalMediaRecorder;
    globalThis.AudioContext = originalAudioContext;
    if (originalBlobArrayBuffer) Object.defineProperty(Blob.prototype, 'arrayBuffer', { configurable: true, value: originalBlobArrayBuffer });
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: originalMediaDevices });
  });

  it('records, saves, transcribes through the preload API, and displays the result', async () => {
    await act(async () => { (container.querySelector('button') as HTMLButtonElement).click(); await Promise.resolve(); });
    const start = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Start recording');
    expect(start).toBeDefined();
    await act(async () => { start?.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect((navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>)).toHaveBeenCalledOnce();
    expect((navigator.mediaDevices.getDisplayMedia as ReturnType<typeof vi.fn>)).toHaveBeenCalledOnce();
    expect(flow.enableMeetingCapture).toHaveBeenCalledWith(true);
    expect(container.textContent).toContain('Stop and process');
    expect(FakeMediaRecorder.latest?.state).toBe('recording');
    await act(async () => { Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Stop and process')?.click(); await new Promise(resolve => setTimeout(resolve, 40)); });
    expect(FakeMediaRecorder.stopCalls).toBe(1);
    expect(flow.saveRecording, container.querySelector('[role="alert"]')?.textContent || container.textContent).toHaveBeenCalledOnce();
    expect(flow.transcribe).toHaveBeenCalledOnce();
    expect(container.textContent).toContain('We will review the launch plan.');
    expect(flow.enableMeetingCapture).toHaveBeenLastCalledWith(false);
    expect(microphone.getTracks()[0].stop).toHaveBeenCalledOnce();
    expect(desktop.getTracks().every(track => (track.stop as ReturnType<typeof vi.fn>).mock.calls.length > 0)).toBe(true);
  });

  it('releases the successfully acquired PC-audio stream if microphone permission fails', async () => {
    (navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('Permission denied'));
    await act(async () => { (container.querySelector('button') as HTMLButtonElement).click(); await Promise.resolve(); });
    const start = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Start recording');
    await act(async () => { start?.click(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(desktop.getTracks().every(track => (track.stop as ReturnType<typeof vi.fn>).mock.calls.length > 0)).toBe(true);
    expect(flow.enableMeetingCapture).toHaveBeenLastCalledWith(false);
    expect(container.textContent).toContain('Allow microphone and screen/audio capture');
  });
});
