// Tauri v2 shim: exposes the exact same `window.beniBridge` interface as Electron's preload.js,
// so desktop/pet.js runs unchanged on both Electron and Rust/Tauri.
// Uses local HTTP /pet-rect for rock-solid cursor hit-testing even when global Tauri IPC isn't injected.
(() => {
  if (window.beniBridge) return
  const tauri = window.__TAURI__
  const invoke = tauri?.core?.invoke || (() => Promise.resolve())
  const listen = tauri?.event?.listen || (() => Promise.resolve(() => {}))

  function postRect(payload) {
    fetch('/pet-rect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {})
  }

  window.beniBridge = {
    setIgnoreMouse: ignore => {
      postRect({ dragging: !ignore })
      invoke('set_ignore_mouse', { ignore: Boolean(ignore) }).catch(() => {})
    },
    setPetRect: (x, y, size) => {
      postRect({ x, y, size })
    },
    openContextMenu: () => invoke('open_context_menu').catch(() => {}),
    focusApp: appName => invoke('focus_app', { appName: String(appName || 'Terminal') }).catch(() => {}),
    savePosition: pos => invoke('save_position', { x: Math.round(pos.x), y: Math.round(pos.y) }).catch(() => {}),
    onAgentEvent: cb => { listen('agent-event', e => cb(e.payload)) },
    onPlayClip: cb => { listen('play-clip', e => cb(e.payload)) },
    onSetRoam: cb => { listen('set-roam', e => cb(e.payload)) },
    onSetPerch: cb => { listen('set-perch', e => cb(e.payload)) },
    onSetSound: cb => { listen('set-sound', e => cb(e.payload)) },
    onSetSize: cb => { listen('set-size', e => cb(e.payload)) },
    onHydrateSettings: cb => { listen('hydrate-settings', e => cb(e.payload)) },
    onActiveWindow: cb => { listen('active-window', e => cb(e.payload)) },
    onBreakCoach: cb => { listen('break-coach', e => cb(e.payload)) },
    onReloadModel: cb => { listen('reload-model', e => cb(e.payload)) },
    onResetPos: cb => { listen('reset-pos', () => cb()) },
    onViewport: cb => { listen('viewport', e => cb(e.payload)) },
  }
})()
