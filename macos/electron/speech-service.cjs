// Read aloud and "explain as a podcast".
//
// Read aloud speaks the selected text as it is. Podcast mode first asks the
// user's AI provider for a short two-host conversation about the text, then
// speaks it with two voices. Audio is made sentence by sentence so playback
// starts quickly and can be stopped at any time.

const VOICES = Object.freeze([
  { id: 'af_heart', label: 'Heart (American, female)' },
  { id: 'af_bella', label: 'Bella (American, female)' },
  { id: 'af_nicole', label: 'Nicole (American, female)' },
  { id: 'af_sarah', label: 'Sarah (American, female)' },
  { id: 'af_nova', label: 'Nova (American, female)' },
  { id: 'am_michael', label: 'Michael (American, male)' },
  { id: 'am_fenrir', label: 'Fenrir (American, male)' },
  { id: 'am_puck', label: 'Puck (American, male)' },
  { id: 'am_adam', label: 'Adam (American, male)' },
  { id: 'bf_emma', label: 'Emma (British, female)' },
  { id: 'bf_isabella', label: 'Isabella (British, female)' },
  { id: 'bm_george', label: 'George (British, male)' },
  { id: 'bm_fable', label: 'Fable (British, male)' },
  { id: 'bm_daniel', label: 'Daniel (British, male)' },
]);
// Voices for Hindi and Punjabi text. They are Hindi voices; Punjabi is read with them too.
const INDIC_VOICES = Object.freeze([
  { id: 'hf_alpha', label: 'Alpha (female)' },
  { id: 'hf_beta', label: 'Beta (female)' },
  { id: 'hm_omega', label: 'Omega (male)' },
  { id: 'hm_psi', label: 'Psi (male)' },
]);
const VOICE_IDS = new Set(VOICES.map(voice => voice.id));
const INDIC_IDS = new Set(INDIC_VOICES.map(voice => voice.id));
const PODCAST_LANGUAGES = Object.freeze([
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi' },
  { id: 'pa', label: 'Punjabi' },
  { id: 'same', label: 'Same as the text' },
]);
const LANGUAGE_IDS = new Set(PODCAST_LANGUAGES.map(item => item.id));
const DEFAULT_PREFERENCES = Object.freeze({ voice: 'af_heart', voiceB: 'am_michael', voiceIndic: 'hf_alpha', voiceIndicB: 'hm_omega', podcastLanguage: 'en', speed: 1, spokenReplies: true });
// 'reply' is Syllorbit's own spoken answer in AI command mode; it is read like 'read' but is not kept for saving.
const KINDS = new Set(['read', 'podcast-short', 'podcast-full', 'reply']);
const MAX_TEXT = 20000;

function normalisePreferences(input) {
  const source = input && typeof input === 'object' ? input : {};
  const speed = Number(source.speed);
  return {
    voice: VOICE_IDS.has(source.voice) ? source.voice : DEFAULT_PREFERENCES.voice,
    voiceB: VOICE_IDS.has(source.voiceB) ? source.voiceB : DEFAULT_PREFERENCES.voiceB,
    voiceIndic: INDIC_IDS.has(source.voiceIndic) ? source.voiceIndic : DEFAULT_PREFERENCES.voiceIndic,
    voiceIndicB: INDIC_IDS.has(source.voiceIndicB) ? source.voiceIndicB : DEFAULT_PREFERENCES.voiceIndicB,
    podcastLanguage: LANGUAGE_IDS.has(source.podcastLanguage) ? source.podcastLanguage : DEFAULT_PREFERENCES.podcastLanguage,
    speed: Number.isFinite(speed) ? Math.round(Math.max(0.7, Math.min(1.5, speed)) * 100) / 100 : DEFAULT_PREFERENCES.speed,
    spokenReplies: source.spokenReplies !== false,
  };
}

// Voice choices, kept in their own small file in the app's data folder.
function createSpeechPreferences({ file, io }) {
  let cached = null;
  async function get() {
    if (cached) return cached;
    try { cached = normalisePreferences(JSON.parse(await io.readFile(file, 'utf8'))); } catch { cached = normalisePreferences(null); }
    return cached;
  }
  async function update(patch) {
    cached = normalisePreferences({ ...(await get()), ...(patch && typeof patch === 'object' ? patch : {}) });
    await io.writeFile(file, JSON.stringify(cached), 'utf8');
    return cached;
  }
  return Object.freeze({ get, update });
}

const speakable = text => /[\p{L}\p{N}]/u.test(text);

function cleanForSpeech(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/^\s*(?:[-•–—*]|\d+[.)])\s+/gm, '')
    .replace(/[*_#`>|~^\\]+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([.,!?;:])/g, '$1')
    .replace(/^ +| +$/gm, '')
    .trim();
}

// Splits text into short pieces at sentence ends. The first piece is a single
// sentence so speech starts as soon as possible.
function splitForSpeech(text, max = 240) {
  const pieces = [];
  for (const paragraph of cleanForSpeech(text).split(/\n+/)) {
    const line = paragraph.trim();
    if (!line) continue;
    const sentences = line.match(/[^.!?…।॥]+[.!?…।॥]+["'”’)\]]*\s*|[^.!?…।॥]+$/g) || [line];
    let current = '';
    const flush = () => { if (current) { pieces.push(current); current = ''; } };
    for (const raw of sentences) {
      let sentence = raw.trim();
      if (!sentence) continue;
      while (sentence.length > max) {
        let cut = sentence.lastIndexOf(', ', max);
        if (cut < max / 2) cut = sentence.lastIndexOf(' ', max);
        if (cut <= 0) cut = max - 1;
        flush();
        pieces.push(sentence.slice(0, cut + 1).trim());
        sentence = sentence.slice(cut + 1).trim();
      }
      if (!sentence) continue;
      if (current && current.length + sentence.length + 1 > max) flush();
      current = current ? `${current} ${sentence}` : sentence;
      if (!pieces.length) flush();
    }
    flush();
  }
  return pieces.filter(speakable);
}

// Which voice language a piece of text needs: 'en', 'hi' (Devanagari), 'pa'
// (Gurmukhi), or '' when it is mostly in a script the voice cannot read.
function languageOf(text) {
  const letters = String(text).match(/\p{L}/gu) || [];
  if (!letters.length) return 'en';
  let latin = 0, hindi = 0, punjabi = 0;
  for (const letter of letters) {
    if (/\p{Script=Latin}/u.test(letter)) latin += 1;
    else if (/\p{Script=Devanagari}/u.test(letter)) hindi += 1;
    else if (/\p{Script=Gurmukhi}/u.test(letter)) punjabi += 1;
  }
  if ((latin + hindi + punjabi) / letters.length < 0.6) return '';
  if (hindi >= punjabi && hindi > latin * 0.25) return 'hi';
  if (punjabi > hindi && punjabi > latin * 0.25) return 'pa';
  return 'en';
}
const mostlyLatin = text => languageOf(text) === 'en';

function scriptInstruction(kind, language = 'en') {
  const tongue = language === 'hi' ? 'Write the conversation in natural spoken Hindi, in Devanagari script, whatever language the text is in. Keep names and numbers exact.'
    : language === 'pa' ? 'Write the conversation in natural spoken Punjabi, in Gurmukhi script, whatever language the text is in. Keep names and numbers exact.'
    : language === 'same' ? 'If the text is in Hindi, write the conversation in Hindi in Devanagari script; if it is in Punjabi, write it in Punjabi in Gurmukhi script; otherwise write it in English.'
    : 'Write in English even if the text is in another language.';
  const length = kind === 'podcast-full'
    ? 'Write 14 to 20 turns of one to three sentences each. Explain it properly: the background, each main point with its details, and what it means in practice. End with a one-line takeaway.'
    : 'Write 6 to 8 turns of one or two short sentences each, about 45 seconds when spoken. Cover only what it says, what matters most and anything I need to do.';
  return `Turn the selected text into a natural spoken conversation between two podcast hosts who explain it to me. Host A is curious and asks the questions a listener would ask. Host B explains clearly in simple words. ${length} Start directly with the content: no greeting, no show name, no sign-off. Use only what is in the text; do not invent facts, names or numbers. ${tongue} Use plain spoken words only: no markdown, lists, emoji, headings or stage directions. Every line must start with "A: " or "B: ". Return only those lines.`;
}

function parseScript(raw) {
  const lines = [];
  for (const row of String(raw || '').split(/\n+/)) {
    const match = /^\s*(?:[*_]{1,2})?(?:host|speaker)?\s*([AB12])(?:[*_]{1,2})?\s*[:：]\s*(?:[*_]{1,2})?\s*(.+)$/i.exec(row);
    if (match) {
      const speaker = /[A1]/i.test(match[1]) ? 'A' : 'B';
      const text = cleanForSpeech(match[2]);
      if (speakable(text)) lines.push({ speaker, text });
    } else if (lines.length && speakable(row)) {
      lines[lines.length - 1].text += ` ${cleanForSpeech(row)}`;
    }
  }
  return lines.slice(0, 40);
}

// Spoken commands in AI command mode. Returns null when the words are not about reading aloud.
function parseSpeechCommand(text, { active = false } = {}) {
  const words = String(text || '').toLowerCase().replace(/[.,!?]/g, ' ').replace(/\b(please|hey|ok|okay|now|can you|could you|just)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!words) return null;
  const what = '(?:the |this |that )?(?:reading|read aloud|podcast|talking|speaking|speech|voice|audio|playback)';
  if (new RegExp(`^(?:stop|cancel|end|quit|silence) ${what}$`).test(words) || /^(?:stop reading it|be quiet|shut up)$/.test(words)) return { type: 'stop' };
  if (new RegExp(`^pause ${what}$`).test(words)) return { type: 'pause' };
  if (new RegExp(`^(?:resume|continue|unpause) ${what}$`).test(words) || /^(?:keep|carry on) reading$/.test(words)) return { type: 'resume' };
  if (active && /^(?:stop|pause|resume|continue)$/.test(words)) return { type: words === 'continue' ? 'resume' : words };
  if (/^save (?:the |this |that |it as )?(?:podcast|audio|reading|recording|conversation)(?: as (?:an? )?(?:mp3|audio|file|audio file))?$/.test(words) || /^save (?:this|it|that) as (?:an? )?(?:mp3|audio|audio file)$/.test(words)) return { type: 'save' };
  const spoken = /\bin hindi\b/.test(words) ? 'hi' : /\bin punjabi\b/.test(words) ? 'pa' : /\bin english\b/.test(words) ? 'en' : '';
  const tagged = type => (spoken ? { type, language: spoken } : { type });
  const target = '(?:this|it|that|the selection|the selected text|the text|this text|this message|this page|this email|this article)';
  if (/\bpodcast\b/.test(words) && /\b(?:explain|make|turn|convert|create|play|tell|as|into|like)\b/.test(words)) {
    return tagged(/\b(?:detail|detailed|details|full|fully|proper|properly|deep|long|thorough|thoroughly|complete|completely)\b/.test(words) ? 'podcast-full' : 'podcast-short');
  }
  if (new RegExp(`^explain ${target}(?: to me)? (?:out loud|aloud|in (?:a |your )?(?:natural )?voice|by voice)(?: in (?:hindi|punjabi|english))?$`).test(words)) return tagged('podcast-short');
  if (/^read (?:aloud|out loud|it out)$/.test(words)) return { type: 'read' };
  if (new RegExp(`^(?:read|speak|say) ${target}(?: out)?(?: (?:aloud|loud|out loud|to me|for me))*$`).test(words) || new RegExp(`^read (?:aloud|out loud|out) ${target}$`).test(words)) return { type: 'read' };
  return null;
}

function createSpeechService({ engine, player, writeScript, preferences, onState = () => {}, maxAhead = 6, saver = null }) {
  let record = null; // the audio of the latest run, kept so it can be saved
  let unthrottled = false;
  let token = 0;
  let state = { status: 'idle', kind: '' };
  let sent = 0;
  let ended = 0;
  let waiters = [];

  const set = (status, kind = state.kind) => { state = { status, kind }; try { onState(state); } catch { /* listener only */ } };
  const wake = () => { const waiting = waiters; waiters = []; for (const resume of waiting) resume(); };

  player.onEvent(event => {
    if (!event || event.token !== token) return;
    if (event.type === 'chunk-ended') { ended += 1; wake(); }
    else if (event.type === 'drained') set('idle', '');
  });

  function stop() {
    if (state.status === 'idle') return false;
    token += 1; player.stop(); wake(); set('idle', '');
    return true;
  }
  function pause() { if (state.status !== 'playing') return false; player.pause(); set('paused'); return true; }
  function resume() { if (state.status !== 'paused') return false; player.resume(); set('playing'); return true; }

  async function remainder(mine, segments, speed, mineRecord) {
    try {
      for (const segment of segments) {
        while (mine === token && !unthrottled && sent - ended > maxAhead) await new Promise(resolve => waiters.push(resolve));
        if (mine !== token) return;
        const audio = await engine.synthesize(segment.text, segment.voice, speed, segment.language);
        if (mine !== token) return;
        mineRecord.parts.push({ samples: audio.samples, gap: segment.gap });
        player.enqueue(mine, audio.samples, audio.sampleRate, segment.gap);
        sent += 1;
      }
      mineRecord.complete = true;
    } catch { /* play what was made, then finish */ }
    finally { mineRecord.finish(); }
    if (mine === token) player.end(mine);
  }

  // Saves the latest audio as a file. Asked while it is still being made, the
  // rest is made straight away and the file is written when it is complete.
  async function save() {
    if (!saver) throw new Error('Saving audio is not available');
    const mine = record;
    if (!mine) throw new Error('There is nothing to save yet. Play something first.');
    unthrottled = true; wake();
    await mine.finished;
    const saved = await saver(mine.parts, mine.sampleRate, mine.kind);
    return { ...saved, complete: mine.complete };
  }

  async function speak({ kind, text, voice, language }) {
    if (!KINDS.has(kind)) throw new Error('Unknown action');
    const source = typeof text === 'string' ? text.trim() : '';
    if (!source) throw new Error('Select some text first');
    if (source.length > MAX_TEXT) throw new Error('The selected text is too long; select a shorter part');
    stop();
    const mine = ++token;
    sent = 0; ended = 0; unthrottled = false;
    set('preparing', kind);
    const stopped = () => mine !== token;
    try {
      const chosen = normalisePreferences(await preferences());
      let segments;
      let script = '';
      // Each piece is spoken by a voice for its own language.
      const voiced = (piece, speaker, gap) => {
        const tongue = languageOf(piece);
        if (!tongue) return null;
        const english = speaker === 'A' ? (VOICE_IDS.has(voice) ? voice : chosen.voice) : chosen.voiceB;
        const indic = speaker === 'A' ? (INDIC_IDS.has(voice) ? voice : chosen.voiceIndic) : chosen.voiceIndicB;
        return { text: piece, voice: tongue === 'en' ? english : indic, language: tongue, gap };
      };
      if (kind === 'read' || kind === 'reply') {
        if (!languageOf(source)) throw new Error('The built-in voice reads English, Hindi and Punjabi. Use a podcast option to hear this explained.');
        segments = splitForSpeech(source).map(piece => voiced(piece, 'A', 0.08)).filter(Boolean);
      } else {
        const wanted = LANGUAGE_IDS.has(language) ? language : chosen.podcastLanguage;
        const lines = parseScript(await writeScript(kind, source, wanted));
        if (stopped()) return { ok: false, error: 'Stopped' };
        if (lines.length < 2) throw new Error('The AI did not return a conversation. Try again.');
        script = lines.map(line => `${line.speaker}: ${line.text}`).join('\n');
        segments = lines.flatMap(line => splitForSpeech(line.text).map((piece, index, all) => voiced(piece, line.speaker, index === all.length - 1 ? 0.32 : 0.08))).filter(Boolean);
      }
      if (!segments.length) throw new Error('There is nothing to read in the selection');
      const first = await engine.synthesize(segments[0].text, segments[0].voice, chosen.speed, segments[0].language);
      if (stopped()) return { ok: false, error: 'Stopped' };
      let finish = () => {};
      const mineRecord = { kind, parts: [{ samples: first.samples, gap: segments[0].gap }], sampleRate: first.sampleRate, complete: false, finished: null, finish: () => finish() };
      mineRecord.finished = new Promise(resolve => { finish = resolve; });
      if (kind !== 'reply') record = mineRecord;
      player.enqueue(mine, first.samples, first.sampleRate, segments[0].gap);
      sent = 1;
      set('playing');
      void remainder(mine, segments.slice(1), chosen.speed, mineRecord);
      return { ok: true, script, parts: segments.length };
    } catch (error) {
      if (!stopped()) { token += 1; player.stop(); set('idle', ''); }
      throw error;
    }
  }

  return Object.freeze({ speak, stop, pause, resume, save, canSave: () => Boolean(saver && record), status: () => ({ ...state }) });
}

module.exports = { createSpeechService, createSpeechPreferences, normalisePreferences, parseSpeechCommand, parseScript, splitForSpeech, cleanForSpeech, scriptInstruction, mostlyLatin, languageOf, VOICES, INDIC_VOICES, PODCAST_LANGUAGES, KINDS };
