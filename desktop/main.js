const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage, globalShortcut } = require('electron')
const http = require('http')
const fs = require('fs')
const path = require('path')

const PORT = Number(process.env.BENI_PORT || 43110)
const ROOT = path.resolve(__dirname, '..')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

const ALL_CLIPS = [
  'Neutral', 'Greeting', 'Walk', 'Run', 'Climb', 'Sit', 'Grabbed', 'Fall', 'Land',
  'Typing', 'Reading', 'Pointing', 'Celebrate', 'Stretch', 'Happy', 'Laughing',
  'Confident', 'Respect bow', 'Battle ready', 'Thinking', 'Shy', 'Surprised',
  'Angry', 'Sad', 'Crying', 'Scared', 'Sleepy',
]

let win = null
let tray = null
let server = null
let roamEnabled = true
let soundEnabled = true
let petVisible = true
let petScale = 1
let loginStart = false

function sendToPet(channel, payload) {
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload)
  }
}

function createTrayIcon() {
  // Simple crisp 16x16 flame/diamond tray icon encoded as SVG data URI
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24">
    <path d="M12 2c2.5 3.6 6 6.2 6 11a6 6 0 1 1-12 0c0-2.6 1.2-4.8 2.6-6.2-.1 1.6.7 2.8 1.9 3C10.8 6.8 11.4 4.2 12 2Z" fill="#e04f3e"/>
    <path d="M12 11c1.2 1.4 2.6 2.5 2.6 4.3a2.6 2.6 0 1 1-5.2 0c0-1.4 1.2-2.7 2.6-4.3Z" fill="#ffd9a0"/>
  </svg>`
  const img = nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)
  return img.resize({ width: 18, height: 18 })
}

function rebuildTrayMenu() {
  if (!tray) return
  const menu = Menu.buildFromTemplate([
    { label: 'BENI — Desktop Buddy', enabled: false },
    { type: 'separator' },
    {
      label: 'Show BENI (Cmd+Shift+B)',
      type: 'checkbox',
      checked: petVisible,
      click: item => {
        petVisible = item.checked
        if (win && !win.isDestroyed()) {
          if (petVisible) win.showInactive()
          else win.hide()
        }
      },
    },
    {
      label: 'Size',
      submenu: [
        { label: 'Tiny (150px)', type: 'radio', checked: petScale === 0.72, click: () => { petScale = 0.72; sendToPet('set-size', 150) } },
        { label: 'Medium (210px)', type: 'radio', checked: petScale === 1, click: () => { petScale = 1; sendToPet('set-size', 210) } },
        { label: 'Large (280px)', type: 'radio', checked: petScale === 1.33, click: () => { petScale = 1.33; sendToPet('set-size', 280) } },
      ],
    },
    {
      label: 'Launch at Login',
      type: 'checkbox',
      checked: loginStart,
      click: item => {
        loginStart = item.checked
        app.setLoginItemSettings({ openAtLogin: loginStart })
      },
    },
    { type: 'separator' },
    {
      label: 'Roam Screen',
      type: 'checkbox',
      checked: roamEnabled,
      click: item => {
        roamEnabled = item.checked
        sendToPet('set-roam', roamEnabled)
      },
    },
    {
      label: 'Sound Chimes',
      type: 'checkbox',
      checked: soundEnabled,
      click: item => {
        soundEnabled = item.checked
        sendToPet('set-sound', soundEnabled)
      },
    },
    { type: 'separator' },
    {
      label: 'Test Agent Event',
      submenu: [
        { label: 'Greeting (Session start)', click: () => sendToPet('agent-event', { state: 'start', msg: 'Ready to code!' }) },
        { label: 'Thinking (Planning)', click: () => sendToPet('agent-event', { state: 'thinking', msg: 'Planning the change…' }) },
        { label: 'Reading (Exploring)', click: () => sendToPet('agent-event', { state: 'reading', msg: 'Reading codebase…' }) },
        { label: 'Typing (Editing code)', click: () => sendToPet('agent-event', { state: 'coding', msg: 'Writing code…' }) },
        { label: 'Battle ready (Running build)', click: () => sendToPet('agent-event', { state: 'running', msg: 'Running tests…' }) },
        { label: 'Pointing (Needs input)', click: () => sendToPet('agent-event', { state: 'needs_input', msg: 'Need your approval!' }) },
        { label: 'Celebrate (Success!)', click: () => sendToPet('agent-event', { state: 'done', msg: 'All green!' }) },
        { label: 'Angry (Error!)', click: () => sendToPet('agent-event', { state: 'error', msg: 'Oops, build failed!' }) },
        { label: 'Sleepy (Idle)', click: () => sendToPet('agent-event', { state: 'sleep', msg: 'Taking a nap…' }) },
      ],
    },
    {
      label: 'Play Gesture',
      submenu: ALL_CLIPS.map(clip => ({
        label: clip,
        click: () => sendToPet('play-clip', clip),
      })),
    },
    {
      label: 'Reset Position',
      click: () => sendToPet('reset-pos'),
    },
    { type: 'separator' },
    { label: `Bridge: http://127.0.0.1:${PORT}/event`, enabled: false },
    { type: 'separator' },
    { label: 'Quit BENI', click: () => app.quit() },
  ])
  tray.setContextMenu(menu)
}

function startLocalServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)

      // Local agent event bridge (localhost only)
      if (reqUrl.pathname === '/event' && req.method === 'POST') {
        let body = ''
        req.on('data', chunk => {
          body += chunk
          if (body.length > 64 * 1024) req.destroy()
        })
        req.on('end', () => {
          try {
            const payload = body ? JSON.parse(body) : {}
            sendToPet('agent-event', payload)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true }))
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }))
          }
        })
        return
      }

      if (reqUrl.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, name: 'BENI', port: PORT }))
        return
      }

      // Safe static file serving inside ROOT (strict path containment)
      const rel = reqUrl.pathname === '/' ? '/desktop/pet.html' : reqUrl.pathname
      const fullPath = path.resolve(ROOT, '.' + decodeURIComponent(rel))
      if (!fullPath.startsWith(ROOT + path.sep) && fullPath !== ROOT) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }

      fs.stat(fullPath, (err, stat) => {
        if (err || !stat.isFile()) {
          res.writeHead(404)
          res.end('Not found')
          return
        }
        const ext = path.extname(fullPath).toLowerCase()
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
        fs.createReadStream(fullPath).pipe(res)
      })
    })

    server.on('error', reject)
    server.listen(PORT, '127.0.0.1', () => resolve())
  })
}

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay()
  win = new BrowserWindow({
    x: workArea.x,
    y: workArea.y,
    width: workArea.width,
    height: workArea.height,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  // Keep above regular windows and visible on all macOS Spaces
  win.setAlwaysOnTop(true, 'floating')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  // Default click-through so desktop & apps remain usable
  win.setIgnoreMouseEvents(true, { forward: true })

  win.loadURL(`http://127.0.0.1:${PORT}/desktop/pet.html`)

  const updateBounds = () => {
    if (!win || win.isDestroyed()) return
    const wa = screen.getPrimaryDisplay().workArea
    win.setBounds(wa)
    sendToPet('viewport', { width: wa.width, height: wa.height })
  }
  screen.on('display-metrics-changed', updateBounds)
}

ipcMain.on('set-ignore-mouse', (_event, ignore) => {
  if (!win || win.isDestroyed()) return
  win.setIgnoreMouseEvents(Boolean(ignore), { forward: true })
})

ipcMain.on('open-context-menu', () => {
  if (tray) tray.popUpContextMenu()
})

app.whenReady().then(async () => {
  // Hide from macOS Dock so it lives cleanly as a menu-bar desktop companion
  if (process.platform === 'darwin' && app.dock) app.dock.hide()

  await startLocalServer()
  createWindow()

  tray = new Tray(createTrayIcon())
  tray.setToolTip(`BENI Desktop Buddy (http://127.0.0.1:${PORT}/event)`)
  try {
    loginStart = Boolean(app.getLoginItemSettings().openAtLogin)
  } catch {}
  rebuildTrayMenu()

  globalShortcut.register('CommandOrControl+Shift+B', () => {
    if (!win || win.isDestroyed()) return
    petVisible = !petVisible
    if (petVisible) win.showInactive()
    else win.hide()
    rebuildTrayMenu()
  })
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  server?.close()
})

app.on('window-all-closed', e => {
  e.preventDefault()
})
