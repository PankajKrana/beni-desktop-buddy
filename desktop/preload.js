const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('beniBridge', {
  setIgnoreMouse: ignore => ipcRenderer.send('set-ignore-mouse', ignore),
  openContextMenu: () => ipcRenderer.send('open-context-menu'),
  focusApp: appName => ipcRenderer.send('focus-app', appName),
  savePosition: pos => ipcRenderer.send('save-position', pos),
  onAgentEvent: cb => ipcRenderer.on('agent-event', (_e, data) => cb(data)),
  onPlayClip: cb => ipcRenderer.on('play-clip', (_e, clip) => cb(clip)),
  onSetRoam: cb => ipcRenderer.on('set-roam', (_e, enabled) => cb(enabled)),
  onSetPerch: cb => ipcRenderer.on('set-perch', (_e, enabled) => cb(enabled)),
  onSetSound: cb => ipcRenderer.on('set-sound', (_e, enabled) => cb(enabled)),
  onSetSize: cb => ipcRenderer.on('set-size', (_e, size) => cb(size)),
  onHydrateSettings: cb => ipcRenderer.on('hydrate-settings', (_e, s) => cb(s)),
  onActiveWindow: cb => ipcRenderer.on('active-window', (_e, win) => cb(win)),
  onBreakCoach: cb => ipcRenderer.on('break-coach', (_e, data) => cb(data)),
  onReloadModel: cb => ipcRenderer.on('reload-model', (_e, url) => cb(url)),
  onResetPos: cb => ipcRenderer.on('reset-pos', () => cb()),
  onViewport: cb => ipcRenderer.on('viewport', (_e, size) => cb(size)),
})
