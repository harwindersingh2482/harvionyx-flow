function readMicrophonePermissionStatus(systemPreferences) {
  if (!systemPreferences || typeof systemPreferences.getMediaAccessStatus !== 'function') {
    throw new Error('Electron microphone permission status is unavailable');
  }
  return systemPreferences.getMediaAccessStatus('microphone');
}

module.exports = { readMicrophonePermissionStatus };
