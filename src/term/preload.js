const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('term', {
  ready: () => ipcRenderer.invoke('term:ready'),
  start: (tool) => ipcRenderer.invoke('term:start', tool),
  input: (id, data) => ipcRenderer.send('term:input', id, data),
  resize: (id, cols, rows) => ipcRenderer.send('term:resize', id, cols, rows),
  close: (id) => ipcRenderer.send('term:close', id),
  hide: () => ipcRenderer.send('term:hide'),
  dragStart: () => ipcRenderer.send('term:drag-start'),
  drag: (dy) => ipcRenderer.send('term:drag', dy),
  dragEnd: () => ipcRenderer.send('term:drag-end'),
  look: (l) => ipcRenderer.send('term:look', l),
  setAuto: (v) => ipcRenderer.send('term:set-auto', v),
  onAuto: (cb) => ipcRenderer.on('term:auto', (_e, tool) => cb(tool)),
  link: (url) => ipcRenderer.send('term:link', url),
  onState: (cb) => ipcRenderer.on('term:state', (_e, s) => cb(s)),
  onData: (cb) => ipcRenderer.on('term:data', (_e, d) => cb(d)),
  onExit: (cb) => ipcRenderer.on('term:exit', (_e, d) => cb(d)),
});
