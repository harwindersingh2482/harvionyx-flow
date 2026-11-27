const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MAX_IMPORT_BYTES = 250 * 1024 * 1024;

function detectAudioExtension(fileName, bytes) {
  if (typeof fileName !== 'string' || fileName.length > 255) throw new Error('Invalid audio filename');
  if (!bytes || bytes.length === 0) throw new Error('Audio file is empty');
  if (bytes.length > MAX_IMPORT_BYTES) throw new Error('Audio file exceeds the 250 MB import limit');
  const extension = path.extname(fileName).toLowerCase();
  const data = Buffer.from(bytes);
  const matches = {
    '.wav': data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WAVE',
    '.webm': data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
    '.ogg': data.length >= 4 && data.toString('ascii', 0, 4) === 'OggS',
    '.mp3': data.length >= 3 && (data.toString('ascii', 0, 3) === 'ID3' || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)),
    '.m4a': data.length >= 8 && data.toString('ascii', 4, 8) === 'ftyp',
    '.flac': data.length >= 4 && data.toString('ascii', 0, 4) === 'fLaC',
    '.mp4': data.length >= 8 && data.toString('ascii', 4, 8) === 'ftyp',
    '.mov': data.length >= 8 && ['ftyp', 'moov', 'wide', 'mdat', 'free'].includes(data.toString('ascii', 4, 8)),
    '.mkv': data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
  };
  if (!(extension in matches)) throw new Error('Unsupported audio format. Choose WAV, WebM, OGG, MP3, M4A, FLAC, MP4, MOV or MKV.');
  if (!matches[extension]) throw new Error('Audio file format does not match its file header');
  return extension;
}

async function saveImportedRecording({ recordingsDir, fileName, bytes, io }) {
  if (!io || typeof io.mkdir !== 'function' || typeof io.writeFile !== 'function') throw new Error('Filesystem operations are required');
  const data = Buffer.from(bytes || []);
  const extension = detectAudioExtension(fileName, data);
  await io.mkdir(recordingsDir, { recursive: true });
  const name = `imported-${randomUUID()}${extension}`;
  const target = path.join(recordingsDir, name);
  await io.writeFile(target, data, { flag: 'wx' });
  return { saved: true, name, path: target, bytes: data.length };
}

const MAX_FILE_IMPORT_BYTES = 2 * 1024 * 1024 * 1024;
const IMPORT_EXTENSIONS = ['wav', 'webm', 'ogg', 'mp3', 'm4a', 'flac', 'mp4', 'mov', 'mkv'];

// Copies a file the user picked in the open dialog into the recordings folder
// after checking its header, without loading a large video into memory.
async function importRecordingFile({ recordingsDir, sourcePath, io }) {
  if (typeof sourcePath !== 'string' || !path.isAbsolute(sourcePath)) throw new Error('Invalid file to import');
  const info = await io.stat(sourcePath);
  if (!info.isFile() || info.size === 0) throw new Error('Choose an audio or video file');
  if (info.size > MAX_FILE_IMPORT_BYTES) throw new Error('File is larger than the 2 GB import limit');
  const handle = await io.open(sourcePath, 'r');
  let head;
  try { head = Buffer.alloc(16); await handle.read(head, 0, 16, 0); } finally { await handle.close(); }
  const extension = path.extname(sourcePath).toLowerCase();
  detectAudioExtension(path.basename(sourcePath), head);
  await io.mkdir(recordingsDir, { recursive: true });
  const name = `imported-${randomUUID()}${extension}`;
  const target = path.join(recordingsDir, name);
  await io.copyFile(sourcePath, target);
  return { saved: true, name, path: target, bytes: info.size, originalName: path.basename(sourcePath).slice(0, 200) };
}

module.exports = { MAX_FILE_IMPORT_BYTES, IMPORT_EXTENSIONS, importRecordingFile, MAX_IMPORT_BYTES, detectAudioExtension, saveImportedRecording };
