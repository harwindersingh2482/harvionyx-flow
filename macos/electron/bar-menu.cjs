// The floating bar's right-click menu, as a plain template so it can be
// tested without Electron.

function languageName(code) {
  if (code === 'auto') return 'Auto-detect';
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
    if (name && name !== code) return name;
  } catch { /* fall through to the code */ }
  return String(code).toUpperCase();
}

// Keeps what the window reported to a short, safe list.
function cleanMicrophones(input) {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item.deviceId !== 'string' || !item.deviceId || item.deviceId.length > 512 || seen.has(item.deviceId)) continue;
    seen.add(item.deviceId);
    const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 120) : `Microphone ${out.length + 1}`;
    out.push({ deviceId: item.deviceId, label });
    if (out.length >= 24) break;
  }
  return out;
}

function buildBarMenu({ mode = 'resting', language = 'auto', languages = ['auto', 'en'], microphones = [], microphoneId = '', meetingRecording = false, handlers = {} } = {}) {
  const run = (name, ...args) => () => { try { handlers[name]?.(...args); } catch { /* a menu click never throws */ } };
  if (mode === 'recording') {
    return [
      { label: 'Stop and insert', click: run('stop') },
      { label: 'Cancel dictation', click: run('cancel') },
    ];
  }
  const devices = cleanMicrophones(microphones);
  const chosen = devices.some(item => item.deviceId === microphoneId) ? microphoneId : '';
  const micItems = [
    { label: 'Default microphone', type: 'radio', checked: !chosen, click: run('microphone', '') },
    ...devices.map(item => ({ label: item.label, type: 'radio', checked: item.deviceId === chosen, click: run('microphone', item.deviceId) })),
  ];
  const codes = [...new Set((Array.isArray(languages) && languages.length ? languages : ['auto']).filter(code => typeof code === 'string' && code))];
  if (!codes.includes(language)) codes.push(language);
  return [
    { label: 'Start dictation', click: run('start') },
    { label: 'Ask AI', click: run('askAI') },
    { label: meetingRecording ? 'Open meeting notes' : 'Take meeting notes', click: run('notes') },
    ...(typeof handlers.textMenu === 'function' ? [{ type: 'separator' }, { label: 'Selected text: reply, summarise, read aloud…', click: run('textMenu') }] : []),
    { type: 'separator' },
    { label: 'Microphone', submenu: micItems },
    { label: 'Language', submenu: codes.map(code => ({ label: languageName(code), type: 'radio', checked: code === language, click: run('language', code) })) },
    { type: 'separator' },
    ...(typeof handlers.settings === 'function' ? [{ label: 'Settings…', click: run('settings') }] : []),
    { label: 'Hide for 1 hour', click: run('hide') },
    { label: 'Open Syllorbit', click: run('open') },
  ];
}

module.exports = { buildBarMenu, cleanMicrophones, languageName };
