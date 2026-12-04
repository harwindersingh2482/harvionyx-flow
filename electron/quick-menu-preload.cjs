const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quick', {
  onShow: handler => { ipcRenderer.on('quick:show', (_event, data) => handler(data)); },
  run: request => ipcRenderer.invoke('quick:run', { kind: String(request.kind), gist: typeof request.gist === 'string' ? request.gist.slice(0, 2000) : undefined, language: request.language === 'english' ? 'english' : 'same' }),
  insert: text => ipcRenderer.invoke('quick:insert', String(text)),
  copy: text => ipcRenderer.invoke('quick:copy', String(text)),
  close: () => ipcRenderer.send('quick:close'),
  state: name => ipcRenderer.send('quick:state', String(name)),
  resize: height => ipcRenderer.send('quick:resize', Number(height)),
});
