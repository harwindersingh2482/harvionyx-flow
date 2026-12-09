import { useEffect, useRef, useState } from 'react';
import { getSupportedAudioMimeType } from '../audio/recording';
import Markdown from './Markdown';
import { WHISPER_LANGUAGES } from './languages';
import { createMeetingWatch } from './meeting-watch';
import { TEMPLATE_OPTIONS, TRANSLATE_LANGUAGES, audioMimeFor, labelSpeakers, parseTranscriptLine, pickLiveModel, stampOf, type EnergySample, type Segment } from './meeting-tools';

type Props = {
  hidden: boolean;
  providerId: string;
  providerName: string;
  model: string;
  language: string;
  vocabulary: string[];
  microphoneId: string;
  downloadedModels: string[];
  onRecordingChange: (recording: boolean) => void;
  onMessage: (message: string) => void;
  /** 'cloud' sends meeting audio to the configured speech provider instead of local Whisper. */
  transcriptionEngine?: 'local' | 'cloud';
  /** Increments when the floating bar's Notes button asks for a new note to start recording. */
  quickStartToken?: number;
  /** Show a rough transcript while recording (local Whisper only). */
  liveTranscript?: boolean;
  /** Delete the audio file once the transcript (and summary) are saved. */
  deleteAudioAfter?: boolean;
};

type TranscriptionResult = { text: string; language: string; languageProbability: number; segments?: Segment[] };
type Tab = 'thoughts' | 'transcript' | 'summary' | 'tasks' | 'ask';

export const CONTINUATION_MARKER = '── Continued recording ──';
const LIVE_CHUNK_MS = 20000;

/** Turns segment timings into readable "[mm:ss] text" lines, grouping short segments. */
export function formatMeetingTranscript(result: TranscriptionResult, offsetSeconds = 0): string {
  const segments = Array.isArray(result.segments) ? result.segments.filter(item => item && typeof item.text === 'string' && item.text.trim() && Number.isFinite(item.start)) : [];
  if (!segments.length) return result.text.trim();
  const lines: string[] = [];
  let current: { start: number; text: string; speaker?: string } | null = null;
  const flush = (item: { start: number; text: string; speaker?: string }) => lines.push(`[${stampOf(item.start + offsetSeconds)}] ${item.speaker ? `${item.speaker}: ` : ''}${item.text}`);
  for (const segment of segments) {
    if (!current) { current = { start: segment.start, text: segment.text.trim(), speaker: segment.speaker }; continue; }
    const sentenceEnded = /[.!?]$/.test(current.text);
    if (segment.speaker !== current.speaker || segment.start - current.start >= 30 || (sentenceEnded && current.text.length > 220)) { flush(current); current = { start: segment.start, text: segment.text.trim(), speaker: segment.speaker }; }
    else current.text = `${current.text} ${segment.text.trim()}`;
  }
  if (current) flush(current);
  return lines.join('\n');
}

/** Appends a newly transcribed recording to an existing transcript. */
export function appendTranscriptPart(existing: string, part: string): string {
  const previous = existing.trim();
  const next = part.trim();
  if (!previous) return next;
  if (!next) return previous;
  return `${previous}\n\n${CONTINUATION_MARKER}\n\n${next}`;
}

/** Replaces only the most recent recording's text (used by "Transcribe again"). */
export function replaceLatestTranscriptPart(existing: string, part: string): string {
  const index = existing.lastIndexOf(CONTINUATION_MARKER);
  if (index < 0) return part.trim();
  return appendTranscriptPart(existing.slice(0, index).trim(), part);
}

const SUMMARY_OPTIONS: { id: MeetingNote['summaryType']; label: string }[] = [
  { id: 'enhanced', label: 'Smart notes (built on my thoughts)' },
  { id: 'concise', label: 'Quick summary' },
  { id: 'detailed', label: 'Detailed' },
  { id: 'action-items', label: 'Action items' },
  { id: 'decisions', label: 'Decisions' },
  { id: 'podcast', label: 'Podcast / video recap' },
];

const SUGGESTED_QUESTIONS = ['What was this about?', 'What are the key takeaways?', 'What happened at the end?', 'List every action item.'];
const ALL_QUESTIONS = ['What did we decide about pricing?', 'What do I still owe people?', 'Which meetings mentioned the launch?'];

// System audio is not speech from a microphone: echo cancellation would
// remove it as "echo" of the speakers and noise suppression strips music and
// podcast audio, so PC audio is captured unprocessed.
export const PC_AUDIO_CONSTRAINTS = { echoCancellation: false, noiseSuppression: false, autoGainControl: false } as const;

const errorText = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export default function MeetingNotesPage(props: Props) {
  const [notes, setNotes] = useState<MeetingNote[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>('thoughts');
  const [view, setView] = useState<'note' | 'all'>('note');
  const [captureState, setCaptureState] = useState<'idle' | 'starting' | 'recording' | 'processing'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [summaryType, setSummaryType] = useState<MeetingNote['summaryType']>('concise');
  const [question, setQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState('');
  const [noteError, setNoteError] = useState('');
  const [transcriptionProgress, setTranscriptionProgress] = useState('');
  const [thoughtDraft, setThoughtDraft] = useState('');
  const [liveLines, setLiveLines] = useState<string[]>([]);
  const [newTask, setNewTask] = useState('');
  const [followDraft, setFollowDraft] = useState('');
  const [translateTo, setTranslateTo] = useState('Hindi');
  const [allQuestion, setAllQuestion] = useState('');
  const [allAnswers, setAllAnswers] = useState<{ question: string; text: string; sources: { id: string; title: string; createdAt: string }[] }[]>([]);
  const [audio, setAudio] = useState<{ path: string; url: string } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const liveRecorder = useRef<MediaRecorder | null>(null);
  const liveTimer = useRef<number | null>(null);
  const liveBusy = useRef(false);
  const microphone = useRef<MediaStream | null>(null);
  const systemAudio = useRef<MediaStream | null>(null);
  const mixedContext = useRef<AudioContext | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timeline = useRef<EnergySample[]>([]);
  const captureStarted = useRef(0);
  const activeId = useRef('');
  const isRecording = useRef(false);
  const saveNotesTimer = useRef<number | null>(null);
  const activeTranscriptionId = useRef('');
  const captureGeneration = useRef(0);
  const notesRef = useRef<MeetingNote[]>([]);
  const markChain = useRef<Promise<unknown>>(Promise.resolve());
  const markRef = useRef<() => void>(() => undefined);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [includePcAudio, setIncludePcAudio] = useState(true);
  const [recordingLanguage, setRecordingLanguage] = useState(props.language || 'auto');
  const [levels, setLevels] = useState({ mic: 0, pc: 0 });
  const [pcSilent, setPcSilent] = useState(false);
  const [micSilent, setMicSilent] = useState(false);
  const stopRef = useRef<() => void>(() => undefined);
  const [pcCaptured, setPcCaptured] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedAt = useRef(0);
  const pausedTotal = useRef(0);
  const recordingOffset = useRef(0);
  const usesCloud = props.transcriptionEngine === 'cloud';
  const canTranscribe = usesCloud || props.downloadedModels.includes(props.model);
  const transcriptionModel = props.downloadedModels.includes(props.model) ? props.model : '';
  const liveModel = pickLiveModel(props.downloadedModels, props.model);
  const liveEnabled = props.liveTranscript !== false && !usesCloud && Boolean(liveModel);
  const engineLabel = usesCloud ? 'CLOUD SPEECH' : 'LOCAL WHISPER';

  const selected = notes.find(note => note.id === selectedId) || null;
  notesRef.current = notes;

  async function refresh(search = query) {
    try {
      const result = await window.flow.listMeetingNotes(search);
      setNotes(result);
      if (selectedId && !result.some(note => note.id === selectedId)) setSelectedId('');
    } catch (error) { setNoteError(errorText(error, 'Could not load meeting notes')); }
  }

  function applyNote(next: MeetingNote): MeetingNote {
    setNotes(current => current.some(note => note.id === next.id) ? current.map(note => note.id === next.id ? next : note) : [next, ...current]);
    return next;
  }

  const recordedSeconds = () => Math.max(0, (Date.now() - captureStarted.current - pausedTotal.current - (pausedAt.current ? Date.now() - pausedAt.current : 0)) / 1000);

  useEffect(() => { void refresh(''); }, []);
  // Settings load after the first render, so follow the saved transcription
  // language when it arrives or changes; the picker still overrides it per recording.
  useEffect(() => { setRecordingLanguage(props.language || 'auto'); }, [props.language]);
  useEffect(() => {
    if (!props.quickStartToken || isRecording.current || captureState !== 'idle') return;
    void beginNote(true);
  }, [props.quickStartToken]);
  useEffect(() => window.flow.onTranscriptionProgress(event => {
    if (event.id === activeTranscriptionId.current) setTranscriptionProgress(event.message);
  }), []);
  useEffect(() => window.flow.onMeetingMark?.(() => markRef.current()), []);
  useEffect(() => window.flow.onMeetingCommand?.(() => stopRef.current()), []);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (isRecording.current && !pausedAt.current) setElapsed(Math.floor(recordedSeconds()));
    }, 500);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!selected) return;
    setThoughtDraft(selected.thoughts);
    setFollowDraft(selected.followUp || '');
    setSummaryType(selected.summaryType || 'concise');
  }, [selectedId]);
  useEffect(() => { if (selected) setFollowDraft(selected.followUp || ''); }, [selected?.followUp]);
  // A different note means a different audio file; free the old one.
  useEffect(() => () => { if (audio) URL.revokeObjectURL(audio.url); }, [audio?.url]);
  useEffect(() => { if (audio && audio.path !== selected?.recordingPath) setAudio(null); }, [selected?.recordingPath]);
  useEffect(() => {
    if (!selected || thoughtDraft === selected.thoughts) return;
    if (saveNotesTimer.current !== null) window.clearTimeout(saveNotesTimer.current);
    const id = selected.id;
    saveNotesTimer.current = window.setTimeout(() => {
      void window.flow.updateMeetingNote(id, { thoughts: thoughtDraft }).then(applyNote).catch(error => setNoteError(errorText(error, 'Could not save your notes')));
    }, 450);
    return () => { if (saveNotesTimer.current !== null) window.clearTimeout(saveNotesTimer.current); };
  }, [thoughtDraft, selected?.id, selected?.thoughts]);

  function stopLive() {
    if (liveTimer.current !== null) { window.clearTimeout(liveTimer.current); liveTimer.current = null; }
    const live = liveRecorder.current; liveRecorder.current = null;
    if (live && live.state !== 'inactive') { try { live.stop(); } catch { /* already stopped */ } }
  }

  function releaseCapture() {
    captureGeneration.current++;
    stopLive();
    const rec = recorder.current;
    recorder.current = null;
    if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* already stopped */ } }
    for (const source of [microphone.current, systemAudio.current]) source?.getTracks().forEach(track => track.stop());
    microphone.current = null; systemAudio.current = null;
    const context = mixedContext.current; mixedContext.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
    void window.flow.enableMeetingCapture(false).catch(() => {});
    void window.flow.setMeetingRecording?.(false).catch(() => {});
    isRecording.current = false;
    pausedAt.current = 0; pausedTotal.current = 0; setPaused(false);
    props.onRecordingChange(false);
  }

  useEffect(() => () => {
    if (saveNotesTimer.current !== null) window.clearTimeout(saveNotesTimer.current);
    releaseCapture();
    void window.flow.setRecordingLevel(0).catch(() => {});
    void window.flow.setIndicatorState('hidden', { muteSystemAudio: false }).catch(() => {});
  }, []);

  // Live preview: a second recorder cuts the same mixed audio into short,
  // self-contained clips that a small local model transcribes while you listen.
  // The full recording is still transcribed properly when you stop.
  function startLive(stream: MediaStream, mimeType: string, generation: number) {
    setLiveLines([]);
    const run = () => {
      if (!isRecording.current || generation !== captureGeneration.current) return;
      let live: MediaRecorder;
      try { live = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 }); } catch { return; }
      const parts: Blob[] = [];
      const startedAt = recordedSeconds();
      live.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
      live.onstop = () => {
        if (generation !== captureGeneration.current) return;
        void transcribeLive(new Blob(parts, { type: mimeType }), startedAt);
        run();
      };
      liveRecorder.current = live;
      live.start();
      if (pausedAt.current) { try { live.pause(); } catch { /* ignore */ } }
      liveTimer.current = window.setTimeout(() => { if (live.state !== 'inactive') live.stop(); }, LIVE_CHUNK_MS);
    };
    run();
  }

  async function transcribeLive(blob: Blob, startedAt: number) {
    // When the PC falls behind, skip a clip rather than queue up work.
    if (liveBusy.current || blob.size < 4000) return;
    liveBusy.current = true;
    let path = '';
    try {
      const saved = await window.flow.saveRecording(await blob.arrayBuffer(), blob.type);
      path = saved.path;
      const result: TranscriptionResult = await window.flow.transcribe(crypto.randomUUID(), path, liveModel, recordingLanguage, props.vocabulary, { purpose: 'meeting' });
      const text = formatMeetingTranscript(result, recordingOffset.current + startedAt);
      if (text.trim()) setLiveLines(current => [...current, ...text.split('\n')].slice(-300));
    } catch { /* the live view is best-effort */ }
    finally {
      liveBusy.current = false;
      if (path) void window.flow.deleteRecording(path).catch(() => {});
    }
  }

  async function beginNote(fresh = false) {
    if (isRecording.current || captureState !== 'idle') return;
    setNoteError('');
    setCaptureState('starting');
    setView('note');
    const generation = ++captureGeneration.current;
    props.onRecordingChange(true);
    let note = fresh ? null : selected;
    try {
      if (!note) {
        note = await window.flow.createMeetingNote(`Meeting · ${new Date().toLocaleString()}`);
        setNotes(current => [note!, ...current]); setSelectedId(note.id); setThoughtDraft(''); setTab('thoughts');
      }
      activeId.current = note.id;
      recordingOffset.current = note.transcript.trim() ? note.durationSeconds || 0 : 0;
      await window.flow.updateMeetingNote(note.id, { status: 'recording' }).then(applyNote);
      await window.flow.enableMeetingCapture(includePcAudio);
      // Attach each stream as soon as it resolves so a rejection from the other
      // permission prompt cannot leave an acquired stream live.
      const displayPromise = includePcAudio ? navigator.mediaDevices.getDisplayMedia({ audio: { ...PC_AUDIO_CONSTRAINTS }, video: true }).then(value => (systemAudio.current = value, value)) : Promise.resolve(null);
      const micPromise = navigator.mediaDevices.getUserMedia({ audio: props.microphoneId ? { deviceId: { exact: props.microphoneId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true } : { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(value => (microphone.current = value, value));
      const [desktop, mic] = await Promise.all([displayPromise, micPromise]);
      if (generation !== captureGeneration.current) { releaseCapture(); setCaptureState('idle'); return; }
      if (!mic.getAudioTracks().some(track => track.readyState === 'live')) throw new Error('The selected microphone has no live audio track');
      desktop?.getVideoTracks().forEach(track => track.stop());
      for (const track of desktop?.getAudioTracks() || []) if (typeof track.applyConstraints === 'function') await track.applyConstraints({ ...PC_AUDIO_CONSTRAINTS }).catch(() => undefined);
      const mimeType = getSupportedAudioMimeType();
      if (!mimeType) throw new Error('This Windows audio format is not supported by the recorder');
      const context = new AudioContext(); mixedContext.current = context;
      // Permission prompts can consume the click's user activation, leaving the
      // context suspended; a suspended graph records pure silence.
      if (context.state === 'suspended' && typeof context.resume === 'function') await context.resume().catch(() => undefined);
      const destination = context.createMediaStreamDestination();
      const micSource = context.createMediaStreamSource(mic);
      const micGain = context.createGain(); micGain.gain.value = 0.82;
      // A MediaStreamAudioDestinationNode has no outputs, so the level meter
      // listens to the same gain nodes that feed the recording.
      // Separate meters show whether the microphone and the PC audio are each live.
      const meter = context.createAnalyser(); meter.fftSize = 512;
      micSource.connect(micGain); micGain.connect(destination); micGain.connect(meter);
      let pcMeter: AnalyserNode | null = null;
      if (desktop?.getAudioTracks().length) { const pcSource = context.createMediaStreamSource(desktop); const pcGain = context.createGain(); pcGain.gain.value = 1; pcMeter = context.createAnalyser(); pcMeter.fftSize = 512; pcSource.connect(pcGain); pcGain.connect(destination); pcGain.connect(pcMeter); }
      setPcCaptured(Boolean(pcMeter)); setPcSilent(false); setLevels({ mic: 0, pc: 0 });
      const mixed = destination.stream;
      // 32 kbps Opus keeps speech clear while an hour of audio stays ~14 MB,
      // well inside cloud speech-to-text upload limits.
      const r = new MediaRecorder(mixed, { mimeType, audioBitsPerSecond: 32000 }); recorder.current = r; chunks.current = [];
      r.ondataavailable = event => { if (event.data.size) chunks.current.push(event.data); };
      r.onerror = () => { setNoteError('Meeting audio capture failed. Saving any audio captured so far.'); void stopNote(true); };
      mic.getAudioTracks().forEach(track => { track.onended = () => { if (isRecording.current) { setNoteError('Microphone disconnected. Saving the audio captured so far.'); void stopNote(true); } }; });
      desktop?.getAudioTracks().forEach(track => { track.onended = () => { if (isRecording.current) void stopNote(true); }; });
      const samples = new Float32Array(meter.fftSize);
      const rms = (node: AnalyserNode) => { node.getFloatTimeDomainData(samples); let sum = 0; for (const sample of samples) sum += sample * sample; return Math.sqrt(sum / samples.length); };
      let ticks = 0; let pcHeard = false;
      const watch = createMeetingWatch(); setMicSilent(false);
      timeline.current = [];
      const meterId = window.setInterval(() => {
        if (!isRecording.current) { window.clearInterval(meterId); setLevels({ mic: 0, pc: 0 }); setPcSilent(false); setMicSilent(false); return; }
        const rawMic = rms(meter); const mic = Math.min(1, rawMic * 7); const pc = pcMeter ? Math.min(1, rms(pcMeter) * 7) : 0;
        if (pc > 0.02) pcHeard = true;
        ticks++;
        // Loudness of each side over recorded time, for the You / Others labels.
        if (!pausedAt.current && timeline.current.length < 60000) timeline.current.push({ t: recordedSeconds(), mic, pc });
        void window.flow.setRecordingLevel(Math.max(mic, pc)).catch(() => {});
        if (ticks % 2 === 0) { setLevels({ mic, pc }); setPcSilent(Boolean(pcMeter) && !pcHeard && ticks > 100); }
        // Muted microphone, a long silence and the maximum length.
        for (const notice of watch.tick({ seconds: recordedSeconds(), mic, pc, rawMic, paused: Boolean(pausedAt.current) })) {
          void window.flow.meetingNotice?.(notice).catch(() => {});
          if (notice === 'limit') { props.onMessage('The 4-hour limit was reached. Saving the meeting notes.'); stopRef.current(); }
        }
        if (ticks % 12 === 0) setMicSilent(watch.isMicSilent());
      }, 80);
      r.start(750); captureStarted.current = Date.now(); pausedAt.current = 0; pausedTotal.current = 0; setPaused(false); isRecording.current = true; props.onRecordingChange(true); setElapsed(0); setCaptureState('recording');
      void window.flow.setMeetingRecording?.(true).catch(() => {});
      if (liveEnabled) startLive(mixed, mimeType, generation); else setLiveLines([]);
      await window.flow.setIndicatorState('hidden', { muteSystemAudio: false });
      props.onMessage(desktop?.getAudioTracks().length ? 'Recording · your microphone and all sound playing on this PC are being captured.' : 'Recording · your microphone is being captured.');
    } catch (error) {
      releaseCapture(); setCaptureState('idle');
      if (generation !== captureGeneration.current - 1) return;
      if (activeId.current) await window.flow.updateMeetingNote(activeId.current, { status: 'draft' }).then(applyNote).catch(() => {});
      const message = errorText(error, 'Could not start meeting recording');
      setNoteError(message.includes('Permission') || message.includes('permission') ? 'Allow microphone and screen/audio capture, then retry. Your notes are still saved.' : `Could not start recording: ${message}`);
      props.onMessage('Meeting recording did not start. No meeting audio was saved.');
      await window.flow.setIndicatorState('resting', { muteSystemAudio: false }).catch(() => {});
    }
  }

  async function cancelStarting() {
    if (captureState !== 'starting') return;
    releaseCapture(); setCaptureState('idle');
    if (activeId.current) await window.flow.updateMeetingNote(activeId.current, { status: 'draft' }).then(applyNote).catch(() => {});
    props.onMessage('Meeting capture cancelled before recording began.');
  }

  function togglePause() {
    const r = recorder.current;
    if (!r || typeof r.pause !== 'function' || typeof r.resume !== 'function') return;
    const live = liveRecorder.current;
    try {
      if (r.state === 'recording') { r.pause(); if (live?.state === 'recording') live.pause(); pausedAt.current = Date.now(); setPaused(true); props.onMessage('Meeting recording paused. Nothing is captured until you resume.'); }
      else if (r.state === 'paused') { r.resume(); if (live?.state === 'paused') live.resume(); pausedTotal.current += Date.now() - pausedAt.current; pausedAt.current = 0; setPaused(false); props.onMessage('Meeting recording resumed.'); }
    } catch (error) { setNoteError(errorText(error, 'Could not pause the recording')); }
  }

  // Highlights: the button or Alt+Shift+M marks "this moment" in the recording.
  function markMoment(label = '') {
    if (!isRecording.current || !activeId.current) return;
    const id = activeId.current;
    const at = Math.floor(recordingOffset.current + recordedSeconds());
    markChain.current = markChain.current.then(async () => {
      const note = notesRef.current.find(item => item.id === id);
      const highlights = [...(note?.highlights || []), { at, label }].slice(-200);
      applyNote(await window.flow.updateMeetingNote(id, { highlights }));
      props.onMessage(`Moment marked at ${stampOf(at)}`);
    }).catch(error => setNoteError(errorText(error, 'Could not mark the moment')));
  }
  markRef.current = () => markMoment();
  stopRef.current = () => { if (isRecording.current) void stopNote(true); };

  async function updateHighlight(note: MeetingNote, index: number, label: string | null) {
    const list = [...(note.highlights || [])];
    if (label === null) list.splice(index, 1); else list[index] = { ...list[index], label: label.slice(0, 200) };
    try { applyNote(await window.flow.updateMeetingNote(note.id, { highlights: list })); } catch (error) { setNoteError(errorText(error, 'Could not save the moment')); }
  }

  // Transcribes a saved audio file into a note, then (with a provider) writes
  // the summary and task list, and finally applies the delete-audio option.
  async function processRecording(id: string, recordingPath: string, opts: { duration: number; offset: number; before: MeetingNote; energy: EnergySample[]; imported?: boolean }) {
    if (!canTranscribe) throw new Error(`Audio saved. Download the ${props.model} Whisper model in Settings, then retry transcription.`);
    activeTranscriptionId.current = crypto.randomUUID(); setTranscriptionProgress(usesCloud ? 'Uploading audio to your speech provider…' : 'Starting local Whisper…');
    const result: TranscriptionResult = await window.flow.transcribe(activeTranscriptionId.current, recordingPath, transcriptionModel, recordingLanguage, props.vocabulary, { purpose: 'meeting', ...(opts.duration ? { durationSeconds: opts.duration } : {}) });
    activeTranscriptionId.current = ''; setTranscriptionProgress('');
    const labelled = opts.energy.length && Array.isArray(result.segments) ? { ...result, segments: labelSpeakers(result.segments, opts.energy) } : result;
    const part = formatMeetingTranscript(labelled, opts.offset);
    const transcript = opts.offset ? appendTranscriptPart(opts.before.transcript, part) : part;
    if (!transcript.trim()) throw new Error('No speech was detected in this recording.');
    const lastEnd = Math.ceil(result.segments?.at(-1)?.end || 0);
    let updated = applyNote(await window.flow.updateMeetingNote(id, { status: 'ready', transcript, model: usesCloud ? 'cloud' : props.model, language: result.language, ...(opts.imported && lastEnd ? { durationSeconds: Math.min(86400, lastEnd) } : {}) }));
    props.onMessage(`Transcript ready · ${languageName(result.language)}.`);
    setLiveLines([]);
    if (props.providerId) {
      // Smart notes build on what the user typed; without notes, use the chosen style.
      const type: MeetingNote['summaryType'] = updated.thoughts.trim() && summaryType === 'concise' ? 'enhanced' : summaryType;
      try {
        updated = applyNote(await window.flow.generateMeetingSummary(id, props.providerId, type)); setSummaryType(type); setTab('summary');
        try { updated = applyNote(await window.flow.meetingActions(id, props.providerId)); } catch { /* tasks can be found later from the Tasks tab */ }
        props.onMessage('Transcript, notes and tasks are ready.');
      } catch (error) { setNoteError(`Transcript saved. AI summary could not be generated: ${errorText(error, 'provider error')}`); setTab('transcript'); }
    } else { setNoteError('Transcript saved. Add and select an AI provider in Settings for AI notes, tasks and questions.'); setTab('transcript'); }
    if (props.deleteAudioAfter && updated.recordingPath) {
      try { applyNote(await window.flow.deleteMeetingAudio(id)); props.onMessage('Notes saved. The audio was deleted as your privacy setting asks.'); } catch { /* keep the audio if deletion fails */ }
    }
    return updated;
  }

  async function stopNote(save: boolean) {
    const r = recorder.current;
    if (!r) { releaseCapture(); setCaptureState('idle'); return; }
    setCaptureState(save ? 'processing' : 'idle');
    if (pausedAt.current) { pausedTotal.current += Date.now() - pausedAt.current; pausedAt.current = 0; }
    const duration = Math.max(0, Math.floor((Date.now() - captureStarted.current - pausedTotal.current) / 1000));
    const energy = pcCaptured ? timeline.current.slice() : [];
    let blob: Blob;
    try {
      blob = r.state === 'inactive'
        ? new Blob(chunks.current, { type: r.mimeType })
        : await new Promise<Blob>((resolve, reject) => { r.onstop = () => resolve(new Blob(chunks.current, { type: r.mimeType })); try { r.stop(); } catch (error) { reject(error); } });
    } catch (error) {
      blob = new Blob(chunks.current, { type: r.mimeType });
      if (!blob.size) {
        releaseCapture(); setCaptureState('idle');
        setNoteError(`Could not finalize the meeting audio (${errorText(error, 'audio recorder stop failed')}). Your personal notes remain saved.`);
        if (activeId.current) await window.flow.updateMeetingNote(activeId.current, { status: 'error' }).then(applyNote).catch(() => {});
        return;
      }
    }
    releaseCapture(); void window.flow.setRecordingLevel(0).catch(() => {});
    if (!save) {
      chunks.current = []; setCaptureState('idle'); setLiveLines([]);
      if (activeId.current) await window.flow.updateMeetingNote(activeId.current, { status: 'draft' }).then(applyNote).catch(() => {});
      props.onMessage('Meeting capture cancelled. Your typed notes were kept.');
      void window.flow.setIndicatorState('resting', { muteSystemAudio: false }); return;
    }
    const id = activeId.current;
    try {
      if (!blob.size) throw new Error('No meeting audio was captured');
      const saved = await window.flow.saveRecording(await blob.arrayBuffer(), blob.type);
      const before = applyNote(await window.flow.updateMeetingNote(id, { status: 'processing', recordingPath: saved.path, durationSeconds: Math.min(86400, recordingOffset.current + duration), model: usesCloud ? 'cloud' : props.model, language: recordingLanguage, audioDeleted: false }));
      await processRecording(id, saved.path, { duration, offset: recordingOffset.current, before, energy });
    } catch (error) {
      activeTranscriptionId.current = ''; setTranscriptionProgress('');
      await window.flow.updateMeetingNote(id, { status: 'error' }).then(applyNote).catch(() => {});
      setNoteError(`${errorText(error, 'Meeting processing failed')} Your recording and personal notes remain available for retry.`);
      props.onMessage('Meeting saved with a processing issue. The audio and personal notes are preserved.');
    } finally {
      chunks.current = []; setCaptureState('idle');
      void window.flow.setIndicatorState('resting', { muteSystemAudio: false }).catch(() => {});
      await refresh();
    }
  }

  async function importFile() {
    if (busy) return;
    setNoteError('');
    let picked: Awaited<ReturnType<typeof window.flow.importMeetingFile>>;
    try { picked = await window.flow.importMeetingFile(); } catch (error) { setNoteError(errorText(error, 'Could not import that file')); return; }
    if (!picked.imported || !picked.path) return;
    setCaptureState('processing'); setView('note');
    let id = '';
    try {
      const title = (picked.originalName || 'Imported recording').replace(/\.[^.]+$/, '').slice(0, 180) || 'Imported recording';
      const note = applyNote(await window.flow.createMeetingNote(title));
      id = note.id; setSelectedId(id); setThoughtDraft(''); setTab('transcript');
      const before = applyNote(await window.flow.updateMeetingNote(id, { status: 'processing', recordingPath: picked.path, model: usesCloud ? 'cloud' : props.model, language: recordingLanguage }));
      await processRecording(id, picked.path, { duration: 0, offset: 0, before, energy: [], imported: true });
    } catch (error) {
      activeTranscriptionId.current = ''; setTranscriptionProgress('');
      if (id) await window.flow.updateMeetingNote(id, { status: 'error' }).then(applyNote).catch(() => {});
      setNoteError(`${errorText(error, 'Import failed')} The imported file is kept so you can retry.`);
    } finally { setCaptureState('idle'); await refresh(); }
  }

  async function retryTranscription(note: MeetingNote) {
    if (!note.recordingPath || !canTranscribe) { setNoteError(`Download the ${props.model} model in Settings first.`); return; }
    setNoteError(''); setCaptureState('processing');
    try {
      activeTranscriptionId.current = crypto.randomUUID(); setTranscriptionProgress(usesCloud ? 'Uploading audio to your speech provider…' : 'Starting local Whisper…');
      const result: TranscriptionResult = await window.flow.transcribe(activeTranscriptionId.current, note.recordingPath, transcriptionModel, recordingLanguage, props.vocabulary, { purpose: 'meeting' });
      activeTranscriptionId.current = ''; setTranscriptionProgress('');
      const markerIndex = note.transcript.lastIndexOf(CONTINUATION_MARKER);
      const offsetMatch = markerIndex >= 0 ? /\[(?:(\d+):)?(\d{2}):(\d{2})\]/.exec(note.transcript.slice(markerIndex)) : null;
      const offset = offsetMatch ? Number(offsetMatch[1] || 0) * 3600 + Number(offsetMatch[2]) * 60 + Number(offsetMatch[3]) - (result.segments?.[0]?.start || 0) : 0;
      const transcript = replaceLatestTranscriptPart(note.transcript, formatMeetingTranscript(result, Math.max(0, offset)));
      let updated = await window.flow.updateMeetingNote(note.id, { status: 'ready', transcript, model: usesCloud ? 'cloud' : props.model, language: result.language }).then(applyNote);
      if (props.providerId) { try { updated = await window.flow.generateMeetingSummary(note.id, props.providerId, summaryType); applyNote(updated); setTab('summary'); } catch (error) { setNoteError(`Transcript saved; AI summary failed: ${errorText(error, 'provider error')}`); setTab('transcript'); } }
      else setTab('transcript');
    } catch (error) { activeTranscriptionId.current = ''; setTranscriptionProgress(''); setNoteError(errorText(error, 'Transcription failed; saved audio is preserved')); }
    finally { setCaptureState('idle'); await refresh(); }
  }

  async function runAI(label: string, work: () => Promise<MeetingNote | void>, failure: string) {
    if (!selected || !props.providerId) { setNoteError('Add and select an AI provider in Settings first.'); return; }
    setAiBusy(label); setNoteError('');
    try { const result = await work(); if (result) applyNote(result); }
    catch (error) { setNoteError(errorText(error, failure)); }
    finally { setAiBusy(''); }
  }

  const generateSummary = (type = summaryType) => runAI('summary', async () => { const updated = await window.flow.generateMeetingSummary(selected!.id, props.providerId, type); setSummaryType(type); setTab('summary'); return updated; }, 'Summary generation failed');
  const findTasks = () => runAI('tasks', () => window.flow.meetingActions(selected!.id, props.providerId), 'Could not find tasks');
  const draftFollowUp = () => runAI('follow-up', () => window.flow.meetingFollowUp(selected!.id, props.providerId), 'Could not draft the email');
  const translate = () => runAI('translate', () => window.flow.translateMeetingSummary(selected!.id, props.providerId, translateTo), 'Translation failed');

  async function ask() {
    if (!selected || !props.providerId || !question.trim()) return;
    const submitted = question.trim(); setQuestion(''); setAiBusy('ask'); setNoteError('');
    try { await window.flow.askMeetingNote(selected.id, props.providerId, submitted); await refresh(); setSelectedId(selected.id); setTab('ask'); }
    catch (error) { setQuestion(submitted); setNoteError(errorText(error, 'Could not answer from this meeting')); }
    finally { setAiBusy(''); }
  }

  async function askAll() {
    if (!props.providerId || !allQuestion.trim()) return;
    const submitted = allQuestion.trim(); setAllQuestion(''); setAiBusy('ask-all'); setNoteError('');
    try { const result = await window.flow.askAllMeetings(props.providerId, submitted); setAllAnswers(current => [...current, { question: submitted, ...result }].slice(-20)); }
    catch (error) { setAllQuestion(submitted); setNoteError(errorText(error, 'Could not answer from your meetings')); }
    finally { setAiBusy(''); }
  }

  async function saveActions(note: MeetingNote, actions: MeetingAction[]) {
    setNotes(current => current.map(item => item.id === note.id ? { ...item, actions } : item));
    try { applyNote(await window.flow.updateMeetingNote(note.id, { actions })); } catch (error) { setNoteError(errorText(error, 'Could not save the task list')); }
  }

  async function playAt(seconds: number) {
    if (!selected?.recordingPath) { props.onMessage(selected?.audioDeleted ? 'The audio for this note was deleted, so it cannot be played.' : 'No audio is saved for this note.'); return; }
    const element = audioRef.current;
    if (!element) return;
    try {
      let current = audio;
      if (!current || current.path !== selected.recordingPath) {
        const bytes = await window.flow.readRecording(selected.recordingPath);
        current = { path: selected.recordingPath, url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: audioMimeFor(selected.recordingPath) })) };
        setAudio(current);
      }
      if (element.src !== current.url) {
        element.src = current.url;
        await new Promise(resolve => { element.onloadedmetadata = resolve; window.setTimeout(resolve, 4000); });
        // Recorder WebM files have no duration index; jumping to the end once
        // makes the browser build one so later seeks land correctly.
        if (!Number.isFinite(element.duration)) {
          await new Promise(resolve => { element.ondurationchange = resolve; element.currentTime = 1e7; window.setTimeout(resolve, 3000); });
        }
      }
      element.currentTime = Math.max(0, seconds - 1);
      await element.play();
    } catch (error) { setNoteError(`Could not play the audio: ${errorText(error, 'playback failed')}`); }
  }

  async function deleteAudio(note: MeetingNote) {
    if (!window.confirm('Delete the audio for this note? The transcript, notes and summary are kept, but you can no longer replay or re-transcribe it. This cannot be undone.')) return;
    try { applyNote(await window.flow.deleteMeetingAudio(note.id)); setAudio(null); props.onMessage('Audio deleted. Only the text is kept.'); }
    catch (error) { setNoteError(errorText(error, 'Could not delete the audio')); }
  }

  async function createNote() {
    if (isRecording.current) { setNoteError('Stop the current meeting recording before starting another.'); return; }
    const note = await window.flow.createMeetingNote(`New note · ${new Date().toLocaleString()}`);
    setNotes(current => [note, ...current]); setSelectedId(note.id); setThoughtDraft(''); setTab('thoughts'); setNoteError(''); setView('note');
  }

  async function deleteNote(note: MeetingNote) {
    if (!window.confirm(`Delete “${note.title}” and its saved meeting text? The audio file will remain in Recordings.`)) return;
    try {
      await window.flow.deleteMeetingNote(note.id);
      setNotes(current => current.filter(item => item.id !== note.id));
      setSelectedId(''); setThoughtDraft(''); setNoteError('');
      props.onMessage('Meeting note deleted. Its audio recording was kept.');
    } catch (error) { setNoteError(errorText(error, 'Could not delete this note')); }
  }

  function renderTranscript(text: string) {
    return <div className="meeting-transcript" role="list">{text.split('\n').map((line, index) => {
      if (!line.trim()) return <div key={index} className="transcript-gap" />;
      if (line.trim() === CONTINUATION_MARKER) return <div key={index} className="transcript-marker">{line}</div>;
      const parsed = parseTranscriptLine(line);
      return <div key={index} className="transcript-line" role="listitem">
        {parsed.seconds !== null ? <button type="button" className="transcript-stamp" title={selected?.recordingPath ? 'Play from here' : 'Audio not saved'} disabled={!selected?.recordingPath} onClick={() => void playAt(parsed.seconds!)}>{parsed.stamp}</button> : null}
        {parsed.speaker && <span className={`speaker-badge speaker-${parsed.speaker.toLowerCase()}`}>{parsed.speaker}</span>}
        <span>{parsed.text}</span>
      </div>;
    })}</div>;
  }

  const busy = captureState !== 'idle';
  const tasks = selected?.actions || [];
  const openTasks = tasks.filter(item => !item.done).length;
  return <section className="meeting-notes-page" hidden={props.hidden} aria-label="Meeting notes">
    <div className="meeting-notes-layout">
      <aside className="meeting-notes-list panel">
        <div className="meeting-notes-list-head"><div><p className="eyebrow">MEETINGS · PODCASTS · VIDEOS</p><h2>Notes</h2></div><button className="button button-primary button-small" disabled={busy} onClick={() => void createNote()}>New note</button></div>
        <div className="meeting-list-tools"><button className="button button-quiet button-small" disabled={busy} onClick={() => void importFile()} title="Transcribe an audio or video file">Import file</button><button className={`button button-small ${view === 'all' ? 'button-secondary' : 'button-quiet'}`} onClick={() => setView(view === 'all' ? 'note' : 'all')}>Ask all meetings</button></div>
        <input className="search-input" aria-label="Search meeting notes" placeholder="Search notes, transcript, summary" value={query} onChange={event => { setQuery(event.target.value); void refresh(event.target.value); }} />
        {!notes.length ? <p className="empty-state">No meeting notes yet. Create a note, record a conversation, or import an audio or video file.</p> : <div className="meeting-note-items">{notes.map(note => <button key={note.id} className={`meeting-note-item ${note.id === selectedId && view === 'note' ? 'is-selected' : ''}`} onClick={() => { setSelectedId(note.id); setThoughtDraft(note.thoughts); setTab('thoughts'); setView('note'); }}><strong>{note.title}</strong><span>{new Date(note.updatedAt).toLocaleString()} · {note.durationSeconds ? `${Math.floor(note.durationSeconds / 60)} min` : 'No recording'}</span><small>{note.status === 'ready' ? 'Ready' : note.status === 'processing' ? 'Processing' : note.status === 'error' ? 'Needs attention' : note.status === 'recording' ? 'Recording' : note.transcript ? 'Transcript saved' : 'Draft'}{note.actions?.some(item => !item.done) ? ` · ${note.actions.filter(item => !item.done).length} open tasks` : ''}</small></button>)}</div>}
      </aside>
      <article className="panel meeting-note-detail">
        {view === 'all' ? <div className="meeting-note-content meeting-ask-all">
          <div className="panel-heading"><div><p className="eyebrow">ACROSS ALL NOTES</p><h2>Ask all your meetings</h2></div><button className="button button-quiet button-small" onClick={() => setView('note')}>Close</button></div>
          <p className="summary-disclosure">Syllorbit picks the meetings most related to your question (up to five) and sends their text to {props.providerName || 'your AI provider'}. Answers name the meeting they come from.</p>
          <div className="meeting-chat">{allAnswers.map((entry, index) => <div className="meeting-chat-turn" key={index}><div><strong>You</strong><p>{entry.question}</p></div><div><strong>Answer</strong><Markdown source={entry.text} className="meeting-summary" />{entry.sources.length > 0 && <div className="meeting-sources">From: {entry.sources.map(source => <button key={source.id} type="button" className="chip" onClick={() => { setSelectedId(source.id); setView('note'); setTab('summary'); }}>{source.title}</button>)}</div>}</div></div>)}</div>
          <label htmlFor="meeting-all-question">Question</label>
          <textarea id="meeting-all-question" value={allQuestion} maxLength={2000} onChange={event => setAllQuestion(event.target.value)} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void askAll(); } }} placeholder="What did we decide about…? What did I promise to send last week?" />
          <div className="meeting-suggestions">{ALL_QUESTIONS.map(item => <button key={item} type="button" className="chip" onClick={() => setAllQuestion(item)}>{item}</button>)}</div>
          <div className="meeting-question-actions"><small>Ctrl+Enter to ask</small><button className="button button-primary button-small" disabled={Boolean(aiBusy) || !props.providerId || !allQuestion.trim()} onClick={() => void askAll()}>{aiBusy === 'ask-all' ? 'Thinking…' : 'Ask'}</button></div>
          {!props.providerId && <small className="provider-required">Select an AI provider in Settings to ask across meetings.</small>}
          {noteError && <p className="meeting-note-error" role="alert">{noteError}</p>}
        </div> : !selected ? <div className="meeting-notes-empty"><div className="meeting-notes-wave" aria-hidden="true">◖ )) ◗</div><h2>Capture a conversation. Keep the details.</h2><p>Record your microphone and any sound playing on this PC — a meeting, podcast, video, or class in any language — or import a file. Then read the transcript, get smart notes and a task list, and ask questions about it.</p><button className="button button-primary" onClick={() => void createNote()}>Create a meeting note</button><small>Ask everyone for permission before recording. Video is not saved.</small>{noteError && <p className="meeting-note-error" role="alert">{noteError}</p>}</div> : <>
          <div className="meeting-note-titlebar"><div><p className="eyebrow">MEETING NOTE</p><input aria-label="Meeting title" value={selected.title} maxLength={200} onChange={event => { const title = event.target.value; setNotes(current => current.map(note => note.id === selected.id ? { ...note, title } : note)); }} onBlur={() => { const title = selected.title.trim() || 'Untitled note'; void window.flow.updateMeetingNote(selected.id, { title }).then(applyNote).catch(error => setNoteError(errorText(error, 'Could not save title'))); }} /></div><div className="meeting-note-title-actions"><span className={`note-status status-${selected.status}`}>{busy ? `${paused ? 'paused' : captureState} · ${formatElapsed(elapsed)}` : selected.status === 'ready' ? 'Ready' : selected.status}</span>{!busy ? <button className="button button-primary button-small" onClick={() => void beginNote()}>{selected.recordingPath || selected.transcript ? 'Record more' : 'Start recording'}</button> : captureState === 'processing' ? <button className="button button-quiet button-small" disabled={!activeTranscriptionId.current} onClick={() => { const id = activeTranscriptionId.current; if (id) void window.flow.cancelTranscription(id); }}>Cancel transcription</button> : <>{captureState === 'recording' && <button className="button button-quiet button-small" title="Alt+Shift+M from any app" onClick={() => markMoment()}>★ Mark moment</button>}{captureState === 'recording' && typeof recorder.current?.pause === 'function' && <button className="button button-quiet button-small" aria-pressed={paused} onClick={togglePause}>{paused ? 'Resume' : 'Pause'}</button>}<button className="button button-secondary button-small" onClick={() => captureState === 'starting' ? void cancelStarting() : void stopNote(true)}>{captureState === 'starting' ? 'Cancel setup' : 'Stop and process'}</button><button className="button button-quiet button-small" onClick={() => captureState === 'starting' ? void cancelStarting() : void stopNote(false)}>Cancel</button></>}<button className="button button-quiet button-small" disabled={busy} onClick={() => void deleteNote(selected)}>Delete note</button></div></div>
          <div className="meeting-capture-bar">
            <label className="meeting-language-option">Template<select aria-label="Meeting template" value={selected.template || 'general'} onChange={event => void window.flow.updateMeetingNote(selected.id, { template: event.target.value as MeetingTemplate }).then(applyNote).catch(error => setNoteError(errorText(error, 'Could not save the template')))}>{TEMPLATE_OPTIONS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
            <label className="meeting-pc-audio-option"><input type="checkbox" checked={includePcAudio} disabled={busy} onChange={event => setIncludePcAudio(event.target.checked)} /> Include PC speaker audio</label>
            <label className="meeting-language-option">Language<select aria-label="Recording language" value={recordingLanguage} disabled={busy} onChange={event => setRecordingLanguage(event.target.value)}><option value="auto">Detect automatically</option>{WHISPER_LANGUAGES.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>
            {captureState === 'recording' && <div className="meeting-levels" aria-label="Live audio levels"><span className="meeting-level"><b>Mic</b><i style={{ width: `${Math.round(levels.mic * 100)}%` }} /></span>{pcCaptured && <span className="meeting-level is-pc"><b>PC</b><i style={{ width: `${Math.round(levels.pc * 100)}%` }} /></span>}</div>}
          </div>
          {micSilent && <p className="meeting-capture-hint" role="status">No sound from your microphone. Check that it is not muted or unplugged; sound from this PC is still being recorded.</p>}
          {pcSilent && <p className="meeting-capture-hint" role="status">No sound from this PC yet. Play the meeting, podcast, or video — audio from any app is captured, even with headphones on. Check that Windows is not muted.</p>}
          {captureState === 'recording' && tab !== 'transcript' && <div className="meeting-live-peek" aria-live="polite"><span className="live-dot" />{liveEnabled ? (liveLines.length ? liveLines.slice(-2).map(line => parseTranscriptLine(line).text).join(' ') : 'Live transcript starts in about 20 seconds…') : usesCloud ? 'Live transcript works with local Whisper; the full transcript appears when you stop.' : 'Live transcript is off in Settings.'}</div>}
          {selected.language && selected.language !== 'auto' && !busy && selected.transcript && <p className="meeting-language-detected">Transcript language: {languageName(selected.language)}</p>}
          <p className="meeting-capture-notice">Recording captures your microphone{includePcAudio ? ' and all sound playing on this PC (calls, podcasts, videos)' : ''}. Video is discarded. Ask participants for consent. With {props.providerName || 'an AI provider'} selected, stopping and processing automatically sends this note’s text to that provider for notes and tasks; questions send it when you ask them. Without a provider, audio and transcript stay on this PC.{props.deleteAudioAfter ? ' Audio is deleted automatically once the notes are ready.' : ''}</p>
          <nav className="meeting-note-tabs" aria-label="Meeting note sections">{([['thoughts', 'My thoughts'], ['transcript', captureState === 'recording' && liveEnabled ? 'Transcript · live' : 'Transcript'], ['summary', 'Smart notes'], ['tasks', openTasks ? `Tasks (${openTasks})` : 'Tasks'], ['ask', 'Ask']] as const).map(([id, label]) => <button key={id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>{label}</button>)}</nav>
          {transcriptionProgress && <p className="progress-line" role="status">{transcriptionProgress}</p>}
          {tab === 'thoughts' && <div className="meeting-note-editor"><label htmlFor="meeting-thoughts">Your thoughts</label><textarea id="meeting-thoughts" value={thoughtDraft} onChange={event => setThoughtDraft(event.target.value)} placeholder={'Jot rough points while you listen, e.g.\n- budget?\n- Priya owns launch\nSmart notes will expand them with details from the transcript.'}/><small>Saved on this PC as you type — including while recording. Smart notes use these as the outline and fill in the details.</small></div>}
          {tab === 'transcript' && <div className="meeting-note-content"><div className="panel-heading"><div><p className="eyebrow">{engineLabel}</p><h2>Transcript</h2></div>{selected.recordingPath && !busy && <button className="button button-secondary button-small" disabled={Boolean(aiBusy)} onClick={() => void retryTranscription(selected)}>Transcribe again</button>}</div>
            {(selected.highlights || []).length > 0 && <div className="meeting-highlights"><strong>Marked moments</strong>{(selected.highlights || []).map((item, index) => <div className="meeting-highlight" key={`${item.at}-${index}`}><button type="button" className="transcript-stamp" disabled={!selected.recordingPath} onClick={() => void playAt(item.at)}>★ {stampOf(item.at)}</button><input aria-label="Moment label" value={item.label} maxLength={200} placeholder="What happened here?" onChange={event => setNotes(current => current.map(note => note.id === selected.id ? { ...note, highlights: (note.highlights || []).map((h, i) => i === index ? { ...h, label: event.target.value } : h) } : note))} onBlur={event => void updateHighlight(selected, index, event.target.value)} /><button type="button" className="button button-quiet button-small" aria-label="Remove moment" onClick={() => void updateHighlight(selected, index, null)}>×</button></div>)}</div>}
            {captureState === 'recording' && liveEnabled ? <><p className="summary-disclosure">Live preview from the fast {liveModel} model. The full, more accurate transcript replaces it when you stop.</p>{liveLines.length ? renderTranscript(liveLines.join('\n')) : <p className="empty-state">Listening… the first lines appear about 20 seconds in.</p>}</>
              : selected.transcript ? renderTranscript(selected.transcript) : <p className="empty-state">The transcript appears here after you stop and process the recording. Your audio remains saved if processing needs a retry.</p>}
            {pcCaptured || /\] (You|Others): /.test(selected.transcript) ? <small className="settings-note">“You” is your microphone and “Others” is sound from the PC — a best guess from loudness.</small> : null}
          </div>}
          {tab === 'summary' && <div className="meeting-note-content"><div className="panel-heading"><div><p className="eyebrow">OPTIONAL AI · {(TEMPLATE_OPTIONS.find(item => item.id === (selected.template || 'general'))?.label || 'General').toUpperCase()}</p><h2>Smart notes</h2></div><select aria-label="Summary style" value={summaryType} onChange={event => setSummaryType(event.target.value as MeetingNote['summaryType'])}>{SUMMARY_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></div><p className="summary-disclosure">The selected provider receives the meeting title, transcript, your thoughts and marked moments only when you generate notes. The template shapes what the notes focus on.</p>{selected.summary ? <Markdown source={selected.summary} className="meeting-summary" /> : <p className="empty-state">No notes yet. “Smart notes” turns your rough thoughts into full notes using the transcript; the other styles summarize the transcript directly.</p>}<div className="meeting-question-actions"><button className="button button-primary button-small" disabled={Boolean(aiBusy) || !props.providerId || (!selected.transcript.trim() && !thoughtDraft.trim())} onClick={() => void generateSummary()}>{aiBusy === 'summary' ? 'Working…' : selected.summary ? 'Update notes' : 'Generate notes'}</button>{selected.summary && <button className="button button-quiet button-small" onClick={() => void window.flow.copyText(selected.summary).then(() => props.onMessage('Notes copied'))}>Copy</button>}</div>
            {selected.summary && <div className="meeting-translate"><label className="meeting-language-option">Translate to<select aria-label="Translate to" value={translateTo} onChange={event => setTranslateTo(event.target.value)}>{TRANSLATE_LANGUAGES.map(item => <option key={item} value={item}>{item}</option>)}</select></label><button className="button button-secondary button-small" disabled={Boolean(aiBusy) || !props.providerId} onClick={() => void translate()}>{aiBusy === 'translate' ? 'Translating…' : 'Translate'}</button></div>}
            {selected.translation?.text && <div className="meeting-translation"><p className="eyebrow">IN {selected.translation.language.toUpperCase()}</p><Markdown source={selected.translation.text} className="meeting-summary" /><button className="button button-quiet button-small" onClick={() => void window.flow.copyText(selected.translation!.text).then(() => props.onMessage('Translation copied'))}>Copy translation</button></div>}
            {!props.providerId && <small className="provider-required">Select an AI provider in Settings. Local recording and Whisper transcription do not need an API.</small>}</div>}
          {tab === 'tasks' && <div className="meeting-note-content"><div className="panel-heading"><div><p className="eyebrow">ACTION ITEMS</p><h2>Tasks</h2></div><button className="button button-secondary button-small" disabled={Boolean(aiBusy) || !props.providerId || !selected.transcript.trim()} onClick={() => void findTasks()}>{aiBusy === 'tasks' ? 'Finding…' : tasks.length ? 'Find again with AI' : 'Find tasks with AI'}</button></div>
            {tasks.length ? <ul className="meeting-tasks">{tasks.map(item => <li key={item.id} className={item.done ? 'is-done' : ''}><label><input type="checkbox" checked={item.done} onChange={event => void saveActions(selected, tasks.map(task => task.id === item.id ? { ...task, done: event.target.checked } : task))} /><span>{item.text}</span></label><small>{[item.owner && `👤 ${item.owner}`, item.due && `📅 ${item.due}`].filter(Boolean).join('  ')}</small><button type="button" className="button button-quiet button-small" aria-label={`Remove ${item.text}`} onClick={() => void saveActions(selected, tasks.filter(task => task.id !== item.id))}>×</button></li>)}</ul> : <p className="empty-state">No tasks yet. Find them with AI from the transcript, or add your own below.</p>}
            <div className="meeting-task-add"><input aria-label="New task" value={newTask} maxLength={500} placeholder="Add a task…" onChange={event => setNewTask(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && newTask.trim()) { void saveActions(selected, [...tasks, { id: `t${Date.now().toString(36)}`, text: newTask.trim(), owner: '', due: '', done: false }]); setNewTask(''); } }} /><button className="button button-quiet button-small" disabled={!newTask.trim()} onClick={() => { void saveActions(selected, [...tasks, { id: `t${Date.now().toString(36)}`, text: newTask.trim(), owner: '', due: '', done: false }]); setNewTask(''); }}>Add</button>{tasks.length > 0 && <button className="button button-quiet button-small" onClick={() => void window.flow.copyText(tasks.map(item => `${item.done ? '[x]' : '[ ]'} ${item.text}${item.owner ? ` — ${item.owner}` : ''}${item.due ? ` (${item.due})` : ''}`).join('\n')).then(() => props.onMessage('Tasks copied'))}>Copy list</button>}</div>
            <div className="panel-heading meeting-followup-head"><div><p className="eyebrow">ONE CLICK</p><h2>Follow-up email</h2></div><button className="button button-secondary button-small" disabled={Boolean(aiBusy) || !props.providerId || (!selected.transcript.trim() && !thoughtDraft.trim())} onClick={() => void draftFollowUp()}>{aiBusy === 'follow-up' ? 'Writing…' : selected.followUp ? 'Write again' : 'Draft follow-up email'}</button></div>
            {selected.followUp ? <><textarea aria-label="Follow-up email" className="meeting-followup" value={followDraft} onChange={event => setFollowDraft(event.target.value)} onBlur={() => { if (followDraft !== selected.followUp) void window.flow.updateMeetingNote(selected.id, { followUp: followDraft }).then(applyNote).catch(error => setNoteError(errorText(error, 'Could not save the email'))); }} /><button className="button button-quiet button-small" onClick={() => void window.flow.copyText(followDraft).then(() => props.onMessage('Email copied — paste it into your mail app'))}>Copy email</button></> : <p className="empty-state">Drafts a thank-you email with the key points and next steps, ready to paste into Gmail or Outlook.</p>}
            {!props.providerId && <small className="provider-required">Select an AI provider in Settings for AI tasks and email drafts.</small>}</div>}
          {tab === 'ask' && <div className="meeting-note-content"><div className="panel-heading"><div><p className="eyebrow">GROUNDED Q&A</p><h2>Ask about this note</h2></div><button className="button button-quiet button-small" onClick={() => setView('all')}>Ask all meetings</button></div><p className="summary-disclosure">Answers use only this note’s transcript, thoughts, and summary. Questions never overwrite your notes; unsupported answers should say the information is missing.</p><div className="meeting-chat">{(selected.chat || []).map((entry, index) => <div className="meeting-chat-turn" key={`${entry.createdAt}-${index}`}><div><strong>You</strong><p>{entry.question}</p></div><div><strong>Answer</strong><p>{entry.answer}</p></div></div>)}</div><label htmlFor="meeting-question">Question</label><textarea id="meeting-question" value={question} onChange={event => setQuestion(event.target.value)} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void ask(); } }} placeholder="What was said about…? What happened in this podcast? Who owns the next step?" maxLength={2000}/><div className="meeting-suggestions" aria-label="Suggested questions">{SUGGESTED_QUESTIONS.map(item => <button key={item} type="button" className="chip" onClick={() => setQuestion(item)}>{item}</button>)}</div><div className="meeting-question-actions"><small>Ctrl+Enter to ask · up to 2,000 characters</small><button className="button button-primary button-small" disabled={Boolean(aiBusy) || !props.providerId || !question.trim()} onClick={() => void ask()}>{aiBusy === 'ask' ? 'Thinking…' : 'Ask'}</button></div>{!props.providerId && <small className="provider-required">Select an AI provider in Settings to ask questions. Your note stays local until you do.</small>}</div>}
          <audio ref={audioRef} controls className="meeting-player" hidden={!audio} />
          {selected.recordingPath ? <div className="meeting-note-audio"><span>Audio saved on this PC · {formatElapsed(selected.durationSeconds)}</span><button className="button button-quiet button-small" disabled={busy} onClick={() => void playAt(0)}>Play</button><button className="button button-quiet button-small" onClick={() => void window.flow.copyText(selected.transcript || selected.thoughts).then(() => props.onMessage('Meeting text copied'))}>Copy current text</button><button className="button button-quiet button-small" disabled={busy} onClick={() => void deleteAudio(selected)}>Delete audio</button></div>
            : selected.audioDeleted ? <div className="meeting-note-audio"><span>Audio deleted · text only</span></div> : null}
          {(selected.transcript.trim() || selected.thoughts.trim() || selected.summary) && typeof window.flow.exportMeetingNote === 'function' && <div className="meeting-note-export"><button className="button button-quiet button-small" disabled={busy} onClick={() => void window.flow.exportMeetingNote?.(selected.id).then(result => { if (result?.path) props.onMessage(`Meeting note exported to ${result.path}`); }).catch(error => setNoteError(errorText(error, 'Export failed')))}>Export as Markdown</button></div>}
          {noteError && <p className="meeting-note-error" role="alert">{noteError}</p>}
          {!canTranscribe && selected.status === 'recording' && <p className="meeting-note-error">The selected {props.model} Whisper model is not downloaded. Your audio will still be saved; download the model before transcription.</p>}
        </>}
      </article>
    </div>
  </section>;
}

function languageName(code: string) { return code === 'auto' || !code ? 'Automatic' : WHISPER_LANGUAGES.find(item => item.code === code)?.name || code; }

function formatElapsed(seconds: number) { return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`; }
