const path = require('node:path');
const { fileURLToPath } = require('node:url');

function isTrustedAppNavigation(target, { appEntryPath, devServerUrl } = {}) {
  let destination;
  try { destination = new URL(target); } catch { return false; }
  if (devServerUrl) {
    try { return destination.origin === new URL(devServerUrl).origin; }
    catch { return false; }
  }
  if (destination.protocol !== 'file:') return false;
  try {
    return path.resolve(fileURLToPath(destination)).toLowerCase() === path.resolve(appEntryPath).toLowerCase();
  } catch { return false; }
}

function shouldGrantMediaPermission(sender, appWindow, permission, { meetingCaptureAllowed = false } = {}) {
  const trustedWindow = !!appWindow && !appWindow.isDestroyed() && appWindow.webContents === sender;
  return trustedWindow && (permission === 'media' || (permission === 'display-capture' && meetingCaptureAllowed));
}

module.exports = { isTrustedAppNavigation, shouldGrantMediaPermission };
