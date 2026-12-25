// Tauri v2 shim: exposes the exact same `window.beniBridge` interface as Electron's preload.js,
// so desktop/pet.js runs unchanged on both Electron and Rust/Tauri.
(() => {
  if (window.beniBridge) return
  const tauri = window.__TAURI__
  if (!tauri) return

  const invoke = tauri.core?.invoke || (() => Promise.resolve())
  const listen = tauri.event?.listen || (() => Promise.resolve(() => {}))

  window.beniBridge = {
    // Rust's start_cursor_hit_monitor owns click-through toggling so pointerenter/leave can't fight it.
    setIgnoreMouse: ignore => {
      if (!ignore) invoke('set_ignore_mouse', { ignore: false }).catch(() => {})
      else invoke('set_ignore_mouse', { ignore: true }).catch(() => {})
    },
    setPetRect: (x, y, size) => invoke('set_pet_rect', { x, y, size }).catch(() => {}),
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
