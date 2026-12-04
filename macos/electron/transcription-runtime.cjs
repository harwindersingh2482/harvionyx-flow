const path = require('node:path');

function resolveTranscriptionRuntime({ packaged, resourcesPath, projectRoot, python = 'python' }) {
  if (packaged) return {
    command: path.join(resourcesPath, 'whisper', process.platform === 'win32' ? 'HarvionyxWhisperWorker.exe' : 'HarvionyxWhisperWorker'),
    prefixArgs: [],
    bundled: true,
  };
  return {
    command: python,
    prefixArgs: [path.join(projectRoot, 'python', 'transcribe.py')],
    bundled: false,
  };
}

module.exports = { resolveTranscriptionRuntime };
