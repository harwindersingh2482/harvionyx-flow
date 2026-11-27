const path = require('node:path');

function resolveRecordingIndicatorPath(moduleDir) {
  return path.resolve(moduleDir, '..', 'dist', 'overlay.html');
}

module.exports = { resolveRecordingIndicatorPath };
