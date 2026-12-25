const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('beniBridge', {
  setIgnoreMouse: ignore => ipcRenderer.send('set-ignore-mouse', ignore),
  openContextMenu: () => ipcRenderer.send('open-context-menu'),
  onAgentEvent: cb => ipcRenderer.on('agent-event', (_e, data) => cb(data)),
  onPlayClip: cb => ipcRenderer.on('play-clip', (_e, clip) => cb(clip)),
  onSetRoam: cb => ipcRenderer.on('set-roam', (_e, enabled) => cb(enabled)),
  onSetSound: cb => ipcRenderer.on('set-sound', (_e, enabled) => cb(enabled)),
  onSetSize: cb => ipcRenderer.on('set-size', (_e, size) => cb(size)),
  onResetPos: cb => ipcRenderer.on('reset-pos', () => cb()),
  onViewport: cb => ipcRenderer.on('viewport', (_e, size) => cb(size)),
})
