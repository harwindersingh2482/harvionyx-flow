// Local Whisper models the app can download and run. Keep in sync with
// python/model_catalog.py and the list in electron/preload.cjs (the sandboxed
// preload cannot require this file).
const LOCAL_MODEL_IDS = Object.freeze(['tiny', 'base', 'small', 'small.en', 'medium', 'medium.en', 'distil-large-v3', 'large-v3-turbo']);
const LOCAL_MODELS = new Set(LOCAL_MODEL_IDS);

module.exports = { LOCAL_MODEL_IDS, LOCAL_MODELS };
