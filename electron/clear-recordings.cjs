const path = require('node:path');

const RECORDING_EXTENSIONS = new Set(['.webm', '.ogg', '.wav', '.mp3', '.m4a', '.flac', '.mp4', '.mov', '.mkv']);

function createClearRecordingsOperation({ recordingsDir, io }) {
  if (typeof recordingsDir !== 'string' || !recordingsDir) throw new Error('A recordings directory is required');
  if (!io || typeof io.readdir !== 'function' || typeof io.unlink !== 'function') throw new Error('Filesystem operations are required');

  return async function clearRecordings() {
    let entries;
    try { entries = await io.readdir(recordingsDir, { withFileTypes: true }); }
    catch (error) {
      if (error.code === 'ENOENT') return 0;
      throw error;
    }

    let count = 0;
    for (const entry of entries) {
      if (!entry.isFile() || !RECORDING_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      await io.unlink(path.join(recordingsDir, entry.name));
      count += 1;
    }
    return count;
  };
}

module.exports = { createClearRecordingsOperation };
