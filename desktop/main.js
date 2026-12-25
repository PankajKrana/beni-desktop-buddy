const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage, globalShortcut, dialog } = require('electron')
const { execFile } = require('child_process')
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
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

const ALL_CLIPS = [
  'Neutral', 'Greeting', 'Walk', 'Run', 'Climb', 'Sit', 'Grabbed', 'Fall', 'Land',
  'Typing', 'Reading', 'Pointing', 'Celebrate', 'Stretch', 'Happy', 'Laughing',
  'Confident', 'Respect bow', 'Battle ready', 'Thinking', 'Shy', 'Surprised',
  'Angry', 'Sad', 'Crying', 'Scared', 'Sleepy',
]

// --- Persistent settings (stored in macOS Application Support) ---
const DEFAULT_SETTINGS = {
  roamEnabled: true,
  soundEnabled: true,
  perchEnabled: true,
  petSize: 210,
  pomodoroMinutes: 0,
  lastPos: null,
  customModelPath: null,
}
let settings = { ...DEFAULT_SETTINGS }
let settingsPath = ''
let saveTimer = null

function loadSettings() {
  try {
    settingsPath = path.join(app.getPath('userData'), 'settings.json')
    if (fs.existsSync(settingsPath)) {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
      settings = { ...DEFAULT_SETTINGS, ...parsed }
    }
  } catch {
    settings = { ...DEFAULT_SETTINGS }
  }
}

function saveSettings(immediate = false) {
  if (!settingsPath) return
  const flush = () => {
    try {
      fs.mkdirSync(path.dirname(settingsPath), { recursive: true })
      fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n')
    } catch {}
  }
  clearTimeout(saveTimer)
  if (immediate) flush()
  else saveTimer = setTimeout(flush, 350)
}

// --- Multi-monitor union bounds ---
function getAllDisplaysBounds() {
  const displays = screen.getAllDisplays()
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const d of displays) {
    const wa = d.workArea
    minX = Math.min(minX, wa.x)
    minY = Math.min(minY, wa.y)
    maxX = Math.max(maxX, wa.x + wa.width)
    maxY = Math.max(maxY, wa.y + wa.height)
  }
  return { x: minX, y: minY, width: Math.max(400, maxX - minX), height: Math.max(300, maxY - minY) }
}

let win = null
let tray = null
let server = null
let petVisible = true
let overlayBounds = { x: 0, y: 0, width: 1280, height: 800 }

// --- Pomodoro / Break Coach ---
let pomodoroTimer = null
let pomodoroEndsAt = 0

function triggerBreakCoach() {
  sendToPet('break-coach', {
    msg: 'Time to stretch! Take a quick break.',
  })
}

function setPomodoro(minutes) {
  clearInterval(pomodoroTimer)
  pomodoroTimer = null
  pomodoroEndsAt = 0
  settings.pomodoroMinutes = minutes
  saveSettings()

  if (minutes > 0) {
    pomodoroEndsAt = Date.now() + minutes * 60 * 1000
    pomodoroTimer = setInterval(() => {
      if (Date.now() >= pomodoroEndsAt) {
        triggerBreakCoach()
        pomodoroEndsAt = Date.now() + minutes * 60 * 1000
      }
      rebuildTrayMenu()
    }, 15000)
  }
  rebuildTrayMenu()
}

function getPomodoroLabel() {
  if (!settings.pomodoroMinutes || !pomodoroEndsAt) return 'Focus Timer: Off'
  const left = Math.max(1, Math.ceil((pomodoroEndsAt - Date.now()) / 60000))
  return `Focus Timer: ${left}m left`
}

// --- Active macOS window top-edge detection (for perching on editors/browsers) ---
const FOCUS_APP_MAP = {
  claude: 'Terminal',
  antigravity: 'Terminal',
  terminal: 'Terminal',
  iterm: 'iTerm',
  iterm2: 'iTerm',
  warp: 'Warp',
  cursor: 'Cursor',
  vscode: 'Visual Studio Code',
  code: 'Visual Studio Code',
  'visual studio code': 'Visual Studio Code',
  xcode: 'Xcode',
}

function focusTargetApp(nameHint) {
  if (process.platform !== 'darwin') return
  const raw = String(nameHint || 'Terminal').trim()
  const mapped = FOCUS_APP_MAP[raw.toLowerCase()] || raw
  // Strict character allowlist — safe app name only
  const safeName = /^[A-Za-z0-9 ._-]{1,40}$/.test(mapped) ? mapped : 'Terminal'
  execFile('open', ['-a', safeName], { timeout: 2000 }, () => {})
}

// --- macOS battery monitor (low-battery & charging reactions) ---
let batteryInterval = null
let lastBatteryState = { charging: null, lowAlerted: false, fullAlerted: false }

function pollBattery() {
  if (process.platform !== 'darwin') return
  execFile('pmset', ['-g', 'batt'], { timeout: 1500 }, (err, stdout) => {
    if (err || !stdout) return
    const text = String(stdout)
    const pctMatch = text.match(/(\d{1,3})%/)
    if (!pctMatch) return
    const pct = Number(pctMatch[1])
    const isCharging = /AC Power|charging|finishing charge/i.test(text) && !/discharging/i.test(text)

    if (lastBatteryState.charging === false && isCharging) {
      sendToPet('agent-event', {
        state: 'running',
        source: 'Mac',
        msg: `Charging (${pct}%)! Firing up!`,
      })
    } else if (!isCharging && pct <= 20 && !lastBatteryState.lowAlerted) {
      lastBatteryState.lowAlerted = true
      sendToPet('agent-event', {
        state: pct <= 10 ? 'failed' : 'sleep',
        source: 'Mac',
        msg: `Low battery (${pct}%)… plug me in!`,
      })
    } else if (isCharging && pct >= 100 && !lastBatteryState.fullAlerted) {
      lastBatteryState.fullAlerted = true
      sendToPet('agent-event', {
        state: 'done',
        source: 'Mac',
        msg: 'Fully charged! 100%!',
      })
    }

    if (isCharging || pct > 25) lastBatteryState.lowAlerted = false
    if (pct < 98) lastBatteryState.fullAlerted = false
    lastBatteryState.charging = isCharging
  })
}

let perchInterval = null

function pollActiveWindow() {
  if (process.platform !== 'darwin' || !settings.perchEnabled || !petVisible) return
  const script = `
    tell application "System Events"
      set frontProc to first process whose frontmost is true
      set procName to name of frontProc
      if procName is "BENI" or procName is "Electron" then return ""
      if (count of windows of frontProc) is 0 then return ""
      set winPos to position of window 1 of frontProc
      set winSize to size of window 1 of frontProc
      return procName & "|" & (item 1 of winPos) & "|" & (item 2 of winPos) & "|" & (item 1 of winSize) & "|" & (item 2 of winSize)
    end tell
  `
  execFile('osascript', ['-e', script], { timeout: 1500 }, (err, stdout) => {
    if (err || !stdout) {
      sendToPet('active-window', null)
      return
    }
    const line = String(stdout).trim()
    if (!line) {
      sendToPet('active-window', null)
      return
    }
    const parts = line.split('|')
    if (parts.length !== 5) return
    const [appName, x, y, w, h] = parts
    const nx = Number(x)
    const ny = Number(y)
    const nw = Number(w)
    const nh = Number(h)
    if (![nx, ny, nw, nh].every(Number.isFinite) || nw < 120 || nh < 80) {
      sendToPet('active-window', null)
      return
    }
    // Convert global macOS coords into overlay-window-relative coords
    sendToPet('active-window', {
      app: appName,
      x: nx - overlayBounds.x,
      y: ny - overlayBounds.y,
      width: nw,
      height: nh,
    })
  })
}

function sendToPet(channel, payload) {
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload)
  }
}

function createTrayIcon() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24">
    <path d="M12 2c2.5 3.6 6 6.2 6 11a6 6 0 1 1-12 0c0-2.6 1.2-4.8 2.6-6.2-.1 1.6.7 2.8 1.9 3C10.8 6.8 11.4 4.2 12 2Z" fill="#ff4b36"/>
    <path d="M12 11c1.2 1.4 2.6 2.5 2.6 4.3a2.6 2.6 0 1 1-5.2 0c0-1.4 1.2-2.7 2.6-4.3Z" fill="#ffb703"/>
  </svg>`
  const img = nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)
  return img.resize({ width: 18, height: 18 })
}

function rebuildTrayMenu() {
  if (!tray) return
  let loginStart = false
  try {
    loginStart = Boolean(app.getLoginItemSettings().openAtLogin)
  } catch {}

  const menu = Menu.buildFromTemplate([
    { label: 'BENI — Desktop Buddy', enabled: false },
    { label: getPomodoroLabel(), enabled: false },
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
        { label: 'Tiny (150px)', type: 'radio', checked: settings.petSize === 150, click: () => { settings.petSize = 150; saveSettings(); sendToPet('set-size', 150) } },
        { label: 'Medium (210px)', type: 'radio', checked: settings.petSize === 210, click: () => { settings.petSize = 210; saveSettings(); sendToPet('set-size', 210) } },
        { label: 'Large (280px)', type: 'radio', checked: settings.petSize === 280, click: () => { settings.petSize = 280; saveSettings(); sendToPet('set-size', 280) } },
      ],
    },
    {
      label: 'Focus / Pomodoro Timer',
      submenu: [
        { label: 'Off', type: 'radio', checked: settings.pomodoroMinutes === 0, click: () => setPomodoro(0) },
        { label: '25 min Focus', type: 'radio', checked: settings.pomodoroMinutes === 25, click: () => setPomodoro(25) },
        { label: '50 min Focus', type: 'radio', checked: settings.pomodoroMinutes === 50, click: () => setPomodoro(50) },
        { type: 'separator' },
        { label: 'Test Break Reminder Now', click: () => triggerBreakCoach() },
      ],
    },
    {
      label: 'Launch at Login',
      type: 'checkbox',
      checked: loginStart,
      click: item => {
        app.setLoginItemSettings({ openAtLogin: item.checked })
      },
    },
    { type: 'separator' },
    {
      label: 'Roam Screen',
      type: 'checkbox',
      checked: settings.roamEnabled,
      click: item => {
        settings.roamEnabled = item.checked
        saveSettings()
        sendToPet('set-roam', settings.roamEnabled)
      },
    },
    {
      label: 'Sit on Active Windows',
      type: 'checkbox',
      checked: settings.perchEnabled,
      click: item => {
        settings.perchEnabled = item.checked
        saveSettings()
        sendToPet('set-perch', settings.perchEnabled)
        if (!settings.perchEnabled) sendToPet('active-window', null)
      },
    },
    {
      label: 'Sound Effects',
      type: 'checkbox',
      checked: settings.soundEnabled,
      click: item => {
        settings.soundEnabled = item.checked
        saveSettings()
        sendToPet('set-sound', settings.soundEnabled)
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
      label: 'Change Character (.glb)…',
      click: async () => {
        const res = await dialog.showOpenDialog({
          title: 'Choose a 3D Character (.glb)',
          properties: ['openFile'],
          filters: [{ name: 'glTF Binary Model', extensions: ['glb'] }],
        })
        if (res.canceled || !res.filePaths?.[0]) return
        const picked = res.filePaths[0]
        if (!fs.existsSync(picked)) return
        settings.customModelPath = picked
        saveSettings()
        rebuildTrayMenu()
        sendToPet('reload-model', `/custom-model.glb?v=${Date.now()}`)
      },
    },
    ...(settings.customModelPath ? [{
      label: 'Reset to Default Character',
      click: () => {
        settings.customModelPath = null
        saveSettings()
        rebuildTrayMenu()
        sendToPet('reload-model', '/assets/model.glb')
      },
    }] : []),
    { type: 'separator' },
    {
      label: 'Reset Position',
      click: () => {
        settings.lastPos = null
        saveSettings()
        sendToPet('reset-pos')
      },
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

      if (reqUrl.pathname === '/custom-model.glb') {
        const custom = settings.customModelPath
        if (!custom || !fs.existsSync(custom)) {
          res.writeHead(404)
          res.end('No custom model set')
          return
        }
        res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'no-store' })
        fs.createReadStream(custom).pipe(res)
        return
      }

      if (reqUrl.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, name: 'BENI', port: PORT, displays: screen.getAllDisplays().length }))
        return
      }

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
  overlayBounds = getAllDisplaysBounds()
  win = new BrowserWindow({
    x: overlayBounds.x,
    y: overlayBounds.y,
    width: overlayBounds.width,
    height: overlayBounds.height,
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

  win.setAlwaysOnTop(true, 'floating')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setIgnoreMouseEvents(true, { forward: true })

  win.loadURL(`http://127.0.0.1:${PORT}/desktop/pet.html`)

  win.webContents.on('did-finish-load', () => {
    sendToPet('viewport', { width: overlayBounds.width, height: overlayBounds.height })
    sendToPet('hydrate-settings', settings)
  })

  const updateBounds = () => {
    if (!win || win.isDestroyed()) return
    overlayBounds = getAllDisplaysBounds()
    win.setBounds(overlayBounds)
    sendToPet('viewport', { width: overlayBounds.width, height: overlayBounds.height })
  }
  screen.on('display-metrics-changed', updateBounds)
  screen.on('display-added', updateBounds)
  screen.on('display-removed', updateBounds)
}

ipcMain.on('set-ignore-mouse', (_event, ignore) => {
  if (!win || win.isDestroyed()) return
  win.setIgnoreMouseEvents(Boolean(ignore), { forward: true })
})

ipcMain.on('open-context-menu', () => {
  if (tray) tray.popUpContextMenu()
})

ipcMain.on('focus-app', (_event, appName) => {
  focusTargetApp(appName)
})

ipcMain.on('save-position', (_event, pos) => {
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
    settings.lastPos = { x: Math.round(pos.x), y: Math.round(pos.y) }
    saveSettings()
  }
})

app.whenReady().then(async () => {
  if (process.platform === 'darwin' && app.dock) app.dock.hide()
  loadSettings()

  await startLocalServer()
  createWindow()

  tray = new Tray(createTrayIcon())
  tray.setToolTip(`BENI Desktop Buddy (http://127.0.0.1:${PORT}/event)`)
  if (settings.pomodoroMinutes > 0) setPomodoro(settings.pomodoroMinutes)
  else rebuildTrayMenu()

  perchInterval = setInterval(pollActiveWindow, 3500)
  setTimeout(pollBattery, 4000)
  batteryInterval = setInterval(pollBattery, 60000)

  globalShortcut.register('CommandOrControl+Shift+B', () => {
    if (!win || win.isDestroyed()) return
    petVisible = !petVisible
    if (petVisible) win.showInactive()
    else win.hide()
    rebuildTrayMenu()
  })
})

app.on('will-quit', () => {
  saveSettings(true)
  clearInterval(pomodoroTimer)
  clearInterval(perchInterval)
  clearInterval(batteryInterval)
  globalShortcut.unregisterAll()
  server?.close()
})

app.on('window-all-closed', e => {
  e.preventDefault()
})
