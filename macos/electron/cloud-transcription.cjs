// Optional cloud speech-to-text through an OpenAI-compatible
// `/audio/transcriptions` endpoint (Groq, OpenAI, or a compatible gateway the
// user configured). Audio leaves the device only when the user selects the
// cloud engine in Settings.

const path = require('node:path');

const MAX_CLOUD_BYTES = 24 * 1024 * 1024;
const MAX_CHUNKS = 80;
const CHUNK_CONCURRENCY = 4;
const TRANSCRIPTION_MODELS = Object.freeze({
  groq: 'whisper-large-v3-turbo',
  'openai-compatible': 'whisper-1',
});
const MIME_TYPES = Object.freeze({
  '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
});

function supportsCloudTranscription(provider) {
  return Boolean(provider && Object.hasOwn(TRANSCRIPTION_MODELS, provider.provider));
}

// Whisper-family models copy the writing style of their prompt. Without one
// they often return a long recording with no punctuation at all, which hides
// every sentence end from the pause layout. A short, fully punctuated primer in
// the spoken language makes punctuation and capitals the norm.
const STYLE_PRIMERS = Object.freeze({
  // Ends on a statement: a closing question ("Does that work?") was sometimes
  // echoed at the end of a recording as if the speaker had said it.
  en: "Hi, thanks for the update. Could you send me the report? I'll review the plan today, and we can discuss the next steps tomorrow.",
  hi: 'नमस्ते, अपडेट के लिए धन्यवाद। मैं आज योजना देखूँगा, और हम कल अगले कदमों पर बात कर सकते हैं। ठीक है?',
  pa: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਅਪਡੇਟ ਲਈ ਧੰਨਵਾਦ। ਮੈਂ ਅੱਜ ਯੋਜਨਾ ਵੇਖਾਂਗਾ, ਅਤੇ ਅਸੀਂ ਕੱਲ੍ਹ ਅਗਲੇ ਕਦਮਾਂ ਬਾਰੇ ਗੱਲ ਕਰ ਸਕਦੇ ਹਾਂ। ਠੀਕ ਹੈ?',
});

function transcriptionPrompt(vocabulary, language) {
  const primer = STYLE_PRIMERS[String(language || '').toLowerCase().split('-')[0]] || '';
  const terms = vocabularyPrompt(vocabulary);
  if (!primer) return terms;
  return terms ? `${primer} Glossary: ${terms}.` : primer;
}

// True when the transcript is only the primer echoed back (silence or noise).
function isPrimerEcho(text) {
  const said = norm(text);
  return said.length >= 12 && (Object.values(STYLE_PRIMERS).some(primer => norm(primer).includes(said)) || PRIMER_SENTENCES.includes(said));
}

const norm = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const PRIMER_SENTENCES = [...Object.values(STYLE_PRIMERS), 'Does that work?'].flatMap(primer => primer.match(/[^.?!।]+[.?!।]+/gu) || []).map(norm).filter(item => item.split(' ').length >= 3);

// Removes primer sentences the recogniser copied onto the end of a transcript
// (it does this over trailing silence). Returns how many words were removed.
function stripPrimerTail(text) {
  let out = String(text || '').trim(), removed = 0;
  for (;;) {
    const match = out.match(/(?:^|[.?!।…]\s+)([^.?!।…]+[.?!।]+)$/u);
    if (!match || !PRIMER_SENTENCES.includes(norm(match[1]))) break;
    // A whole transcript that is one such sentence is handled by isPrimerEcho.
    if (match[1].length >= out.length) break;
    removed += match[1].trim().split(/\s+/).length;
    out = out.slice(0, out.length - match[1].length).trim();
  }
  return { text: out, removed };
}

// Words that almost never start a new sentence on their own after a cut in
// the middle of one; only these lose a capital the recogniser added at a seam.
const SEAM_LOWER = new Set('a an and are as at because but by can could for from had has have he her his how if in is it its my not of on or our probably she should so than that the their them then there these they this those to was we were what when where whereas which while who why will with would you your also'.split(' '));

// Joins the transcripts of consecutive audio pieces. Each piece is recognised
// alone, so one that stops mid-sentence ends in "..." or a comma and the next
// starts with a capital; the seam is smoothed without adding or removing words.
function stitchChunkTexts(texts) {
  let out = '';
  for (const raw of texts) {
    let text = String(raw || '').trim();
    if (!text) continue;
    if (out) {
      let open = /(?:\.{2,}|…|[,;:\u2014-])$/u.test(out) || !/[.?!।"')\]]$/u.test(out);
      // "…the available alternatives." + "Before making a final decision.": the
      // piece opens with a short trailing clause that cannot stand alone, so
      // the full stop before it was only the end of the audio piece.
      if (!open && /[^.]\.$/u.test(out) && /^(?:Before|After|Until|Unless|Without|Including|Because of|Instead of|Rather than)\s+[^,.?!\n]{3,70}[.?!](?:\s|$)/u.test(text) && text.match(/^[^.?!]+/u)[0].trim().split(/\s+/).length <= 8) {
        out = out.slice(0, -1);
        text = text[0].toLowerCase() + text.slice(1);
        open = false;
      }
      if (open) {
        out = out.replace(/\s*(?:\.{2,}|…)$/u, '');
        const first = text.match(/^[\p{L}']+/u)?.[0] || '';
        if (first && SEAM_LOWER.has(first.toLowerCase()) && first !== 'I') text = first.toLowerCase() + text.slice(first.length);
      }
      out += ' ';
    }
    out += text;
  }
  return out;
}

function vocabularyPrompt(vocabulary) {
  if (!Array.isArray(vocabulary)) return '';
  const terms = vocabulary.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim());
  let prompt = '';
  for (const term of terms) {
    const next = prompt ? `${prompt}, ${term}` : term;
    if (next.length > 800) break;
    prompt = next;
  }
  return prompt;
}

// Removes up to four trailing words that start after the speaker went quiet.
function dropSilentTail(part, quietFrom) {
  const words = part.words;
  if (!Array.isArray(words) || words.length < 2) return 0;
  let keep = words.length;
  while (keep > 0 && Number.isFinite(words[keep - 1]?.start) && words[keep - 1].start >= quietFrom) keep--;
  const drop = words.length - keep;
  const tokens = part.text.split(/\s+/);
  if (!drop || drop > 4 || keep < 1 || tokens.length !== words.length) return 0;
  const lost = tokens.slice(keep).join(' ');
  part.text = tokens.slice(0, keep).join(' ');
  part.words = words.slice(0, keep);
  const last = part.segments[part.segments.length - 1];
  if (last && last.text.endsWith(lost)) last.text = last.text.slice(0, last.text.length - lost.length).trim();
  if (last && !last.text) part.segments.pop();
  return drop;
}

// True when a piece opens with text from the prompt instead of speech.
function startsWithPrompt(text) {
  const head = String(text || '').trim();
  if (/^Glossary\b\s*[:,.]/u.test(head)) return true;
  const first = norm(head.match(/^[^.?!।]+[.?!।]/u)?.[0] || '');
  return Boolean(first) && PRIMER_SENTENCES.includes(first);
}

function stripPromptHead(part) {
  let text = part.text, removed = 0;
  for (;;) {
    const match = text.match(/^\s*(Glossary\b\s*[:,.]|[^.?!।]+[.?!।])\s*/u);
    if (!match || !(/^Glossary/u.test(match[1]) || PRIMER_SENTENCES.includes(norm(match[1])))) break;
    removed += match[1].trim().split(/\s+/).length;
    text = text.slice(match[0].length);
  }
  if (!removed) return part;
  return { ...part, text: text.trim(), words: Array.isArray(part.words) ? part.words.slice(removed) : part.words };
}

function createCloudTranscriber({ providers, readFile, stat, fetcher = fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  return Object.freeze({
    supports: supportsCloudTranscription,
    async transcribe(providerId, recordingPath, { language = 'auto', vocabulary = [], model = '', chunks = null, pauses = null, piecePrompt = 'full' } = {}) {
      if (typeof providerId !== 'string' || !providerId || providerId.length > 64) throw new Error('Invalid transcription provider id');
      const provider = (await providers.list()).find(item => item.id === providerId);
      if (!provider) throw new Error('Transcription provider was not found');
      if (!supportsCloudTranscription(provider)) throw new Error(`${provider.name} does not offer speech-to-text. Choose a Groq or OpenAI-compatible provider.`);
      const apiKey = await providers.getSecret(providerId);
      // The user can pick a newer speech model (e.g. gpt-4o-transcribe) in Settings.
      const speechModel = typeof model === 'string' && /^[A-Za-z0-9._:/-]{1,128}$/.test(model) ? model : TRANSCRIPTION_MODELS[provider.provider];
      // gpt-4o speech models only return plain JSON (no segments).
      const verbose = !/^gpt-4o/i.test(speechModel);
      const timed = verbose && (provider.provider === 'groq' || speechModel === 'whisper-1');
      const wholePrompt = transcriptionPrompt(vocabulary, language);
      const piecesPrompt = piecePrompt === 'full' ? wholePrompt : piecePrompt === 'none' ? '' : vocabularyPrompt(vocabulary);
      const request = async (bytes, extension, timeoutMs, patient = false, prompt = wholePrompt) => {
        const form = new FormData();
        form.append('file', new Blob([bytes], { type: MIME_TYPES[extension] || 'application/octet-stream' }), `audio${extension || '.webm'}`);
        form.append('model', speechModel);
        form.append('response_format', verbose ? 'verbose_json' : 'json');
        if (timed) {
          form.append('timestamp_granularities[]', 'word');
          form.append('timestamp_granularities[]', 'segment');
        }
        form.append('temperature', '0');
        if (language && language !== 'auto') form.append('language', language);
        if (prompt) form.append('prompt', prompt);
        const send = () => fetcher(`${provider.baseUrl}/audio/transcriptions`, {
          method: 'POST',
          redirect: 'error',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
          signal: AbortSignal.timeout(timeoutMs),
        });
        let response = await send();
        // Some compatible servers accept verbose JSON but reject word timing.
        if (timed && [400,422].includes(response.status)) {
          form.delete('timestamp_granularities[]');
          response = await send();
        }
        // One piece of a long recording met the provider's rate limit: a short
        // wait usually clears it, which beats losing the piecewise result.
        if (patient && response.status === 429) {
          const wait = Number(response.headers?.get?.('retry-after'));
          await sleep(Math.min(8000, Number.isFinite(wait) && wait > 0 ? wait * 1000 + 250 : 2500));
          response = await send();
        }
        if (!response.ok) throw new Error(`Cloud transcription failed (HTTP ${response.status})`);
        const body = await response.json();
        if (!body || typeof body.text !== 'string') throw new Error('Cloud transcription returned an invalid response');
        if (isPrimerEcho(body.text)) { body.text = ''; body.segments = []; body.words = []; }
        const tail = stripPrimerTail(body.text);
        if (tail.removed) {
          body.text = tail.text;
          if (Array.isArray(body.words)) body.words = body.words.slice(0, Math.max(0, body.words.length - tail.removed));
          if (Array.isArray(body.segments) && body.segments.length) { const last = body.segments[body.segments.length - 1]; if (last && typeof last.text === 'string') last.text = stripPrimerTail(last.text).text; }
        }
        return body;
      };
      const shape = (body, offset = 0) => ({
        text: body.text.trim(),
        segments: Array.isArray(body.segments)
          ? body.segments
            .filter(item => item && typeof item.text === 'string' && Number.isFinite(item.start) && Number.isFinite(item.end))
            .map(item => ({ start: item.start + offset, end: item.end + offset, text: item.text.trim(), ...(Number.isFinite(item.avg_logprob) ? { confidence: Math.round(Math.exp(Math.min(0, item.avg_logprob)) * 100) / 100 } : {}) }))
            .filter(item => item.text)
          : [],
        words: Array.isArray(body.words) ? body.words.map(item => (item && Number.isFinite(item.start) && Number.isFinite(item.end) && offset ? { ...item, start: item.start + offset, end: item.end + offset } : item)) : null,
      });
      const finish = (text, segments, words, bodyLanguage, extra = {}) => ({
        text,
        language: typeof bodyLanguage === 'string' ? bodyLanguage : (language === 'auto' ? '' : language),
        languageProbability: 1,
        segments,
        ...(words ? { words } : {}),
        engine: 'cloud', model: speechModel, ...extra,
      });

      // A long recording sent whole loses punctuation and words where the
      // provider joins its internal 30-second windows. When the app supplies
      // the audio already cut at the speaker's pauses, each piece is
      // recognised on its own and the results are joined. Any failure falls
      // back to the single whole-file request below.
      let fellBack = false;
      if (Array.isArray(chunks) && chunks.length >= 2 && chunks.length <= MAX_CHUNKS) {
        try {
          const bodies = new Array(chunks.length);
          let next = 0;
          const worker = async () => { for (;;) { const index = next++; if (index >= chunks.length) return; bodies[index] = await request(chunks[index].bytes, '.wav', 45000, true, piecesPrompt); } };
          await Promise.all(Array.from({ length: Math.min(CHUNK_CONCURRENCY, chunks.length) }, worker));
          const parts = bodies.map((body, index) => shape(body, chunks[index].start));
          // A piece that stops in the middle of a sentence tempts the
          // recogniser to finish it with words nobody said. Those words are
          // timed inside the silence measured at the end of the piece.
          const quiet = Array.isArray(pauses?.pauses) ? pauses.pauses : [];
          parts.forEach((part, index) => {
            if (index === parts.length - 1) return;
            const pause = quiet.find(item => item && item.start < chunks[index].end && item.end >= chunks[index].end && chunks[index].end - item.start >= 0.3);
            if (pause) dropSilentTail(part, pause.start);
          });
          // The piece after such a break starts mid-sentence; with the usual
          // style example it may echo the example or lose its first words.
          // It is heard again with the words before the break as its context.
          const redo = [];
          for (let index = 1; index < parts.length; index++) {
            const before = parts[index - 1].text;
            if (!before) continue;
            const echoed = startsWithPrompt(parts[index].text);
            if (echoed || !/[.?!।…]["')\]]?$/u.test(before)) redo.push({ index, echoed, context: before.length > 220 ? before.slice(-220).replace(/^\S*\s+/u, '') : before });
          }
          if (redo.length <= 12) await Promise.all(redo.map(async item => {
            try {
              const again = shape(await request(chunks[item.index].bytes, '.wav', 45000, true, item.context), chunks[item.index].start);
              if (again.text && !startsWithPrompt(again.text)) { parts[item.index] = again; return; }
            } catch { /* keep the first reading */ }
            if (item.echoed) parts[item.index] = stripPromptHead(parts[item.index]);
          }));
          const allWords = parts.every(part => part.words || !part.text);
          return finish(stitchChunkTexts(parts.map(part => part.text)), parts.flatMap(part => part.segments), allWords ? parts.flatMap(part => part.words || []) : null, bodies.find(body => typeof body.language === 'string')?.language, { pieces: chunks.length });
        } catch { fellBack = true; /* fall through to the whole-file request */ }
      }

      const info = await stat(recordingPath);
      if (!info || info.size < 1) throw new Error('Recording is empty');
      if (info.size > MAX_CLOUD_BYTES) throw new Error('Recording is too large for cloud transcription');

      const bytes = await readFile(recordingPath);
      const extension = path.extname(recordingPath).toLowerCase();
      const body = await request(bytes, extension, 120000, fellBack);
      const whole = shape(body);
      return finish(whole.text, whole.segments, whole.words, body.language);
    },
  });
}

module.exports = { createCloudTranscriber, supportsCloudTranscription, vocabularyPrompt, transcriptionPrompt, isPrimerEcho, stripPrimerTail, stitchChunkTexts, dropSilentTail, startsWithPrompt, MAX_CLOUD_BYTES };
