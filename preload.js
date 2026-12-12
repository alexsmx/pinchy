const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pinchy', {
  on: (ch, fn) => ipcRenderer.on(ch, (_e, data) => fn(data)),
  send: (ch, data) => ipcRenderer.send(ch, data),
});
