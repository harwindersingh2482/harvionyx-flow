// End-to-end processing for one recording:
//   speech-to-text (local Whisper or the user's cloud provider)
//   -> spoken emoji -> offline cleanup -> snippets/replacements
//   -> optional AI auto-edit in the style chosen for the active app
//   -> history.
// Every optional stage degrades gracefully: when a cloud or AI step fails the
// user still gets the best text produced so far plus a warning.

const path = require('node:path');
const { formatDictation, countWords, paragraphsFromSegments, applySnippets } = require('./dictation-formatter.cjs');
const { classifyApplication, normaliseAppStyles, applyLocalStyle } = require('./app-context.cjs');
const { correctVocabulary, prioritiseVocabulary } = require('./vocabulary-correction.cjs');
const { extractContextTerms, mergeVocabulary } = require('./context-terms.cjs');
const { isCodeEditor, applyCaseCommands, joinKnownIdentifiers, tidyForCode } = require('./code-dictation.cjs');

const PURPOSES = new Set(['dictation', 'command', 'meeting']);

function createDictationPipeline({ settings, localTranscribe, cloud, rewrite, history, replaceEmoji = text => text, getAppContext = async () => null, takeScreenContext = () => null, now = () => Date.now() }) {
  let localQueue = Promise.resolve();
  const cancelled = new Set();
  let lastFinalText = '';
  // The text before AI editing, so "Undo AI edit" can put it back.
  let lastUnpolished = null;
  let lastHistoryId = '';

  function queueLocal(args) {
    const run = localQueue.then(() => {
      if (cancelled.delete(args.id)) throw new Error('Transcription cancelled');
      return localTranscribe(args);
    });
    localQueue = run.catch(() => undefined);
    return run;
  }

  async function speechToText(args, preferences, warnings) {
    const wantsCloud = preferences.transcriptionEngine === 'cloud' && typeof preferences.transcriptionProviderId === 'string' && preferences.transcriptionProviderId;
    if (wantsCloud && cloud) {
      try {
        args.onProgress?.('Transcribing with your cloud speech provider…');
        return await cloud.transcribe(preferences.transcriptionProviderId, args.recordingPath, { language: args.language, vocabulary: args.vocabulary, model: preferences.cloudTranscriptionModel || '' });
      } catch (error) {
        if (!args.allowLocalFallback) throw error;
        warnings.push(`Cloud transcription failed (${error.message}); used the local model instead.`);
      }
    }
    if (!args.model) throw new Error('Download a local model or choose cloud transcription in Settings');
    const result = await queueLocal({ ...args, preferredLanguages: Array.isArray(preferences.preferredLanguages) ? preferences.preferredLanguages : [] });
    return { ...result, engine: 'local' };
  }

  async function processRecording(args) {
    if (!args || typeof args.recordingPath !== 'string' || !args.recordingPath) throw new Error('Invalid transcription request');
    const purpose = PURPOSES.has(args.purpose) ? args.purpose : 'dictation';
    const started = now();
    const preferences = await settings.get();
    const warnings = [];
    // Words on screen in the focused field (read locally at recording start;
    // password fields are never read) help with names and identifiers.
    let screen = null;
    if (purpose === 'dictation' && preferences.contextAwareness !== false) {
      try { screen = takeScreenContext(); } catch { screen = null; }
    }
    const screenTerms = screen && typeof screen.text === 'string' ? extractContextTerms(screen.text) : [];
    // Newest terms first, within the recogniser's hint budget; screen terms
    // only use what the user's own dictionary leaves free.
    const userVocabulary = prioritiseVocabulary(Array.isArray(args.vocabulary) ? args.vocabulary : []);
    const vocabulary = screenTerms.length ? prioritiseVocabulary([...screenTerms.slice().reverse(), ...userVocabulary.slice().reverse()], 800) : userVocabulary;
    const stt = await speechToText({ ...args, vocabulary, allowLocalFallback: Boolean(args.model) }, preferences, warnings);
    const rawText = typeof stt.text === 'string' ? stt.text.trim() : '';
    const segments = Array.isArray(stt.segments) ? stt.segments : [];

    // Fix near-misses of dictionary terms ("Harvey onyx" -> "Harvionyx").
    const correctionTerms = mergeVocabulary(preferences.vocabulary, screenTerms);
    const fixTerms = value => (preferences.autoCorrectTerms === false ? { text: value, corrections: [] } : correctVocabulary(value, correctionTerms));

    if (purpose === 'meeting') {
      const fixed = fixTerms(rawText);
      return { text: fixed.text, rawText, corrections: fixed.corrections, language: stt.language || '', languageProbability: stt.languageProbability ?? 0, segments, engine: stt.engine, polished: false, warnings, durationMs: now() - started };
    }

    // Pauses after finished sentences become paragraph breaks, like typed writing.
    let text = purpose === 'dictation' ? paragraphsFromSegments(segments, rawText).trim() : rawText;
    if (purpose === 'dictation' && preferences.spokenEmojisEnabled) text = replaceEmoji(text);
    text = formatDictation(text, {
      removeFillers: preferences.removeFillers !== false,
      voiceCommands: purpose === 'dictation' && preferences.voiceCommands !== false,
      backtrack: purpose === 'dictation' && preferences.backtrack !== false,
      snippets: [], // Snippets applied after AI rewrite to prevent AI from altering expansions
      replacements: preferences.replacements,
    });
    const fixed = fixTerms(text);
    text = fixed.text;

    let context = null;
    if (purpose === 'dictation') {
      try {
        const app = await getAppContext();
        if (app && (app.process || app.title)) {
          const category = classifyApplication(app.process, app.title);
          const samples = preferences.styleSamples && Array.isArray(preferences.styleSamples[category]) ? preferences.styleSamples[category] : [];
          context = { appName: String(app.process || '').slice(0, 80), category, style: normaliseAppStyles(preferences.appStyles)[category], code: isCodeEditor(app.process, app.title) };
          if (samples.length) context.samples = samples.slice(0, 3);
          if (preferences.contextToAI === true && screen && typeof screen.text === 'string' && screen.text.trim()) context.screenText = screen.text.slice(-1500);
        }
      } catch { context = null; }
    }

    // Developer mode: "camel case user id" -> userId, and spoken words that
    // match an identifier on screen are joined back into it.
    const codeMode = purpose === 'dictation' && preferences.developerMode !== false && context?.code;
    if (purpose === 'dictation' && preferences.developerMode !== false) text = applyCaseCommands(text);
    if (codeMode) text = tidyForCode(joinKnownIdentifiers(text, screenTerms));
    const beforeAI = text;

    let polished = false;
    const autoEdit = purpose === 'dictation' && text && !codeMode && preferences.formatting !== 'raw' && typeof preferences.aiProviderId === 'string' && preferences.aiProviderId && rewrite;
    if (autoEdit) {
      try {
        args.onProgress?.('Polishing with AI…');
        const result = await rewrite(preferences.aiProviderId, text, preferences.formatting, { context });
        if (result && typeof result.text === 'string' && result.text.trim()) { text = result.text.trim(); polished = true; }
      } catch (error) {
        warnings.push(`AI auto-edit was skipped (${error.message}); inserted the cleaned transcript.`);
      }
    }
    if (!polished && context?.style && !codeMode) text = applyLocalStyle(text, context.style);
    // Apply snippets AFTER AI rewrite so expansions are never rewritten by the AI.
    // Snippets only apply in dictation mode (command mode stays snippet-free).
    if (purpose === 'dictation' && Array.isArray(preferences.snippets) && preferences.snippets.length) {
      text = applySnippets(text, preferences.snippets);
    }

    let historyId = '';
    if (text && history) {
      try {
        const row = await history.append({
          text,
          originalText: polished ? beforeAI : undefined,
          processingMs: now() - started,
          recordingName: path.basename(args.recordingPath),
          model: stt.engine === 'cloud' ? 'cloud' : args.model,
          language: stt.language,
          durationSeconds: Number.isFinite(args.durationSeconds) ? args.durationSeconds : undefined,
          wordCount: countWords(text),
          appName: context?.appName,
          purpose,
        });
        historyId = row && typeof row.id === 'string' ? row.id : '';
      } catch (error) {
        warnings.push(`Could not save to history (${error.message}).`);
      }
    }
    if (purpose === 'dictation' && text) {
      lastFinalText = text;
      lastUnpolished = polished ? { polished: text, original: beforeAI } : null;
      lastHistoryId = historyId;
    }
    return { text, rawText, originalText: polished ? beforeAI : undefined, historyId, screenTerms: screenTerms.length, language: stt.language || '', languageProbability: stt.languageProbability ?? 0, segments, engine: stt.engine, polished, warnings, context, corrections: fixed.corrections, durationMs: now() - started };
  }

  return Object.freeze({
    process: processRecording,
    cancelQueued(id) {
      if (typeof id !== 'string' || !id) return;
      cancelled.add(id);
      if (cancelled.size > 100) cancelled.delete(cancelled.values().next().value);
    },
    lastText: () => lastFinalText,
    lastUnpolished: () => lastUnpolished,
    lastHistoryId: () => lastHistoryId,
    clearUnpolished() { lastUnpolished = null; },
    setUnpolished(value) { lastUnpolished = value && typeof value.polished === 'string' && typeof value.original === 'string' ? { polished: value.polished, original: value.original } : null; },
    rememberText(text) { if (typeof text === 'string' && text.trim()) lastFinalText = text; },
  });
}

module.exports = { createDictationPipeline };
