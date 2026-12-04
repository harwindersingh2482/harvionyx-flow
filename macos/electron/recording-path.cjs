const path = require('node:path');

function isInside(root, target, pathApi = path) {
  const relative = pathApi.relative(root, target);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${pathApi.sep}`) && !pathApi.isAbsolute(relative);
}

async function resolveRecordingPath(rootPath, requestedPath, io) {
  if (typeof requestedPath !== 'string' || !requestedPath) throw new Error('Invalid recording path');
  const root = await io.realpath(path.resolve(rootPath));
  const target = await io.realpath(path.resolve(requestedPath));
  if (!isInside(root, target)) throw new Error('Recording path outside app data');
  return target;
}

module.exports = { isInside, resolveRecordingPath };
