const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('speaker', {
  onCommand: handler => { ipcRenderer.on('speaker:command', (_event, command) => handler(command)); },
  emit: (type, token) => { if ((type === 'chunk-ended' || type === 'drained') && Number.isFinite(token)) ipcRenderer.send('speaker:event', { type, token }); },
});
