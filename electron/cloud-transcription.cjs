// Optional cloud speech-to-text through an OpenAI-compatible
// `/audio/transcriptions` endpoint (Groq, OpenAI, or a compatible gateway the
// user configured). Audio leaves the device only when the user selects the
// cloud engine in Settings.

const path = require('node:path');

const MAX_CLOUD_BYTES = 24 * 1024 * 1024;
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

function createCloudTranscriber({ providers, readFile, stat, fetcher = fetch }) {
  return Object.freeze({
    supports: supportsCloudTranscription,
    async transcribe(providerId, recordingPath, { language = 'auto', vocabulary = [], model = '' } = {}) {
      if (typeof providerId !== 'string' || !providerId || providerId.length > 64) throw new Error('Invalid transcription provider id');
      const provider = (await providers.list()).find(item => item.id === providerId);
      if (!provider) throw new Error('Transcription provider was not found');
      if (!supportsCloudTranscription(provider)) throw new Error(`${provider.name} does not offer speech-to-text. Choose a Groq or OpenAI-compatible provider.`);
      const info = await stat(recordingPath);
      if (!info || info.size < 1) throw new Error('Recording is empty');
      if (info.size > MAX_CLOUD_BYTES) throw new Error('Recording is too large for cloud transcription');

      const bytes = await readFile(recordingPath);
      const extension = path.extname(recordingPath).toLowerCase();
      const form = new FormData();
      form.append('file', new Blob([bytes], { type: MIME_TYPES[extension] || 'application/octet-stream' }), `audio${extension || '.webm'}`);
      // The user can pick a newer speech model (e.g. gpt-4o-transcribe) in Settings.
      const speechModel = typeof model === 'string' && /^[A-Za-z0-9._:/-]{1,128}$/.test(model) ? model : TRANSCRIPTION_MODELS[provider.provider];
      form.append('model', speechModel);
      // gpt-4o speech models only return plain JSON (no segments).
      const verbose = !/^gpt-4o/i.test(speechModel);
      form.append('response_format', verbose ? 'verbose_json' : 'json');
      form.append('temperature', '0');
      if (language && language !== 'auto') form.append('language', language);
      const prompt = vocabularyPrompt(vocabulary);
      if (prompt) form.append('prompt', prompt);

      const apiKey = await providers.getSecret(providerId);
      const response = await fetcher(`${provider.baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) throw new Error(`Cloud transcription failed (HTTP ${response.status})`);
      const body = await response.json();
      if (!body || typeof body.text !== 'string') throw new Error('Cloud transcription returned an invalid response');
      const segments = Array.isArray(body.segments)
        ? body.segments
          .filter(item => item && typeof item.text === 'string' && Number.isFinite(item.start) && Number.isFinite(item.end))
          .map(item => ({ start: item.start, end: item.end, text: item.text.trim() }))
          .filter(item => item.text)
        : [];
      return {
        text: body.text.trim(),
        language: typeof body.language === 'string' ? body.language : (language === 'auto' ? '' : language),
        languageProbability: 1,
        segments,
        engine: 'cloud',
      };
    },
  });
}

module.exports = { createCloudTranscriber, supportsCloudTranscription, vocabularyPrompt, MAX_CLOUD_BYTES };
