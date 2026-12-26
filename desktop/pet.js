import { mount } from '../stage.js'
import { createSfx } from '../sfx.js'

const sfx = createSfx({ baseUrl: '/assets/sfx/', enabled: true, volume: 0.65 })

const pet = document.getElementById('pet')
const stageHost = document.getElementById('stage-host')
const bubble = document.getElementById('bubble')
const agentBadges = document.getElementById('agent-badges')
const bridge = window.beniBridge

// Color-coded multi-agent active sessions (e.g., Claude, Antigravity, Cursor, Build)
const AGENT_COLORS = {
  claude: '#ff6b35',
  antigravity: '#38bdf8',
  cursor: '#a855f7',
  vscode: '#3b82f6',
  code: '#3b82f6',
  build: '#f5b642',
  mac: '#4ade80',
}
const activeSessions = new Map() // sourceName -> { color, state, expiresAt }
let lastFocusApp = 'Terminal'

function pickAgentColor(name, fallback) {
  return AGENT_COLORS[String(name || '').toLowerCase()] || fallback || '#4cd964'
}

function renderAgentBadges() {
  const now = Date.now()
  for (const [name, info] of activeSessions.entries()) {
    if (info.expiresAt <= now) activeSessions.delete(name)
  }
  const entries = [...activeSessions.entries()].slice(0, 3)
  agentBadges.replaceChildren(...entries.map(([name, info]) => {
    const pill = document.createElement('span')
    pill.className = 'agent-pill'
    pill.style.setProperty('--dot', info.color)
    const dot = document.createElement('i')
    const label = document.createTextNode(name)
    pill.append(dot, label)
    return pill
  }))
}

setInterval(renderAgentBadges, 2000)

bubble.addEventListener('click', e => {
  e.stopPropagation()
  if (lastFocusApp) bridge?.focusApp(lastFocusApp)
})
bubble.addEventListener('pointerenter', () => { hovering = true; updateMouseIgnore() })
bubble.addEventListener('pointerleave', () => { hovering = false; updateMouseIgnore() })

let SIZE = 210
const FLOOR_MARGIN = 4

// Event priority so urgent states (needs_input, error, done) always break through
// while rapid-fire tool calls don't flicker animations.
const EVENT_PRIORITY = {
  needs_input: 5,
  approval: 5,
  error: 4,
  failed: 4,
  done: 4,
  success: 4,
  start: 3,
  greeting: 3,
  running: 2,
  building: 2,
  testing: 2,
  coding: 2,
  editing: 2,
  typing: 2,
  reading: 1,
  searching: 1,
  thinking: 1,
  planning: 1,
  idle: 0,
  sleep: 0,
}

// Agent event state → embedded GLB animation clip + bubble + indicator color
const AGENT_STATES = {
  start:       { clip: 'Greeting',     msg: 'Ready to code!',        color: '#4cd964', ms: 4000, notes: [523, 659] },
  greeting:    { clip: 'Greeting',     msg: 'Hey there!',            color: '#4cd964', ms: 3500, notes: [523, 659] },
  thinking:    { clip: 'Thinking',     msg: 'Thinking…',             color: '#f5b642', ms: 12000, notes: [440] },
  planning:    { clip: 'Thinking',     msg: 'Planning…',             color: '#f5b642', ms: 12000, notes: [440] },
  reading:     { clip: 'Reading',      msg: 'Reading files…',        color: '#5aa9e6', ms: 10000, notes: [440, 523] },
  searching:   { clip: 'Reading',      msg: 'Searching…',            color: '#5aa9e6', ms: 10000, notes: [440, 523] },
  coding:      { clip: 'Typing',       msg: 'Writing code…',         color: '#a87be8', ms: 12000, notes: [523, 587] },
  editing:     { clip: 'Typing',       msg: 'Editing…',              color: '#a87be8', ms: 12000, notes: [523, 587] },
  typing:      { clip: 'Typing',       msg: 'Typing…',               color: '#a87be8', ms: 12000, notes: [523, 587] },
  running:     { clip: 'Battle_Ready',   msg: 'Running command…',      color: '#ff6b35', ms: 12000, notes: [294, 370, 440] },
  building:    { clip: 'Battle_Ready',   msg: 'Building…',             color: '#ff6b35', ms: 12000, notes: [294, 370, 440] },
  testing:     { clip: 'Battle_Ready',   msg: 'Running tests…',        color: '#ff6b35', ms: 12000, notes: [294, 370, 440] },
  needs_input: { clip: 'Pointing_Alert', msg: 'Need your input!',      color: '#ff9500', ms: 15000, notes: [587, 784, 587] },
  approval:    { clip: 'Pointing_Alert', msg: 'Waiting for approval!', color: '#ff9500', ms: 15000, notes: [587, 784, 587] },
  done:        { clip: 'Celebrate_Jump', msg: 'Done!',                 color: '#4cd964', ms: 4800, notes: [523, 659, 784, 1046] },
  success:     { clip: 'Celebrate_Jump', msg: 'All green!',            color: '#4cd964', ms: 4800, notes: [523, 659, 784, 1046] },
  happy:       { clip: 'Happy',          msg: 'Nice!',                 color: '#4cd964', ms: 4000, notes: [523, 659, 784] },
  laugh:       { clip: 'Celebrate_Jump', msg: 'Hahaha!',               color: '#4cd964', ms: 3500, notes: [587, 698, 880] },
  confident:   { clip: 'Confident',      msg: 'Got it.',               color: '#4cd964', ms: 3500, notes: [392, 523, 659] },
  warning:     { clip: 'Surprised',      msg: 'Heads up!',             color: '#ffcc00', ms: 4000, notes: [659, 880] },
  error:       { clip: 'Angry',          msg: 'Hit an error!',         color: '#ff3b30', ms: 5500, notes: [330, 294] },
  failed:      { clip: 'Sad',            msg: 'Failed…',               color: '#ff3b30', ms: 5500, notes: [330, 262] },
  cry:         { clip: 'Crying',         msg: 'Uh oh…',                color: '#ff3b30', ms: 5000, notes: [294, 247] },
  scared:      { clip: 'Scared',         msg: 'Yikes!',                color: '#ff9500', ms: 4000, notes: [523, 392] },
  shy:         { clip: 'Wave',           msg: 'Thanks!',               color: '#ff85a2', ms: 3500, notes: [440, 523] },
  bow:         { clip: 'Greeting',       msg: 'At your service.',      color: '#5aa9e6', ms: 3500, notes: [392, 494] },
  sleep:       { clip: 'Sleepy',       msg: '',                      color: '#8e8e93', ms: 0,    notes: [330, 294] },
  idle:        { clip: 'Neutral',      msg: '',                      color: null,      ms: 0,    notes: [] },
}

let stage = null
let roamEnabled = true
let perchEnabled = true
let activeWin = null
let bubbleTimer = 0
let agentHoldUntil = 0
let lastEventAt = 0
let lastEventPriority = 0
let breakTimer = 0
let roamMode = 'sit' // 'walk' | 'run' | 'sit' | 'climb' | 'stretch' | 'sleep'
let roamTimer = 3.5
let dir = 1
let climbSide = 1

let viewW = window.innerWidth
let viewH = window.innerHeight

const motion = {
  x: Math.max(40, viewW - SIZE - 60),
  y: Math.max(40, viewH - SIZE - FLOOR_MARGIN),
  vx: 0,
  vy: 0,
  held: false,
  dizzy: false,
  lookX: 0,
  lookY: 0,
}

function chime(...notes) {
  sfx.chime(notes)
}

function playSfx(name, fallbackNotes) {
  sfx.play(name, fallbackNotes)
}

function showBubble(text, ms = 3200) {
  clearTimeout(bubbleTimer)
  if (!text) {
    bubble.hidden = true
    return
  }
  bubble.textContent = text
  bubble.hidden = false
  if (ms > 0) {
    bubbleTimer = setTimeout(() => { bubble.hidden = true }, ms)
  }
}

function setStatusDot(color, sourceName, stateKey) {
  if (!color || stateKey === 'idle') {
    if (sourceName) activeSessions.delete(sourceName)
    else activeSessions.clear()
    renderAgentBadges()
    return
  }
  const label = String(sourceName || 'Agent').slice(0, 14)
  activeSessions.set(label, {
    color: pickAgentColor(label, color),
    state: stateKey || 'active',
    expiresAt: Date.now() + 28000,
  })
  renderAgentBadges()
}

function playClip(clip) {
  pet.classList.toggle('sleeping', clip === 'Sleepy')
  stage?.play(clip)
}

function handleAgentEvent(payload) {
  const key = String(payload?.state || 'idle').toLowerCase().trim()
  const priority = EVENT_PRIORITY[key] ?? 2
  const now = Date.now()
  // Debounce rapid low-priority tool calls (minimum 450ms between same/lower priority)
  if (now - lastEventAt < 450 && priority <= lastEventPriority && priority < 4) {
    return
  }
  lastEventAt = now
  lastEventPriority = priority

  const def = AGENT_STATES[key] || {
    clip: stage?.clips?.includes(payload?.clip) ? payload.clip : 'Neutral',
    msg: payload?.msg || '',
    color: payload?.color || '#5aa9e6',
    ms: 4500,
    notes: [523],
  }
  const sourceName = payload?.source ? String(payload.source).slice(0, 18) : ''
  if (payload?.app) lastFocusApp = String(payload.app)
  else if (sourceName) lastFocusApp = sourceName

  const sourcePrefix = sourceName ? `[${sourceName}] ` : ''
  const msg = payload?.msg !== undefined ? `${sourcePrefix}${String(payload.msg)}` : (def.msg ? `${sourcePrefix}${def.msg}` : '')
  const duration = Number(payload?.duration) > 0 ? Number(payload.duration) : def.ms

  playClip(def.clip)
  setStatusDot(def.color, sourceName || 'Claude', key)
  showBubble(msg, duration > 0 ? duration : 3000)
  const SFX_BY_STATE = {
    start: 'greeting', greeting: 'greeting',
    thinking: 'thinking', planning: 'thinking', reading: 'thinking', searching: 'thinking',
    coding: 'typing', editing: 'typing', typing: 'typing',
    running: 'powerup', building: 'powerup', testing: 'powerup',
    needs_input: 'alert', approval: 'alert',
    done: 'celebrate', success: 'celebrate', happy: 'celebrate', laugh: 'celebrate',
    error: 'error', failed: 'error', cry: 'error',
    sleep: 'sleep',
  }
  playSfx(SFX_BY_STATE[key], def.notes)

  agentHoldUntil = key === 'idle' ? 0 : now + (duration || 8000)
  if (key === 'done' || key === 'success') stage?.boost(0.8)
  if (key === 'sleep') {
    roamMode = 'sleep'
    agentHoldUntil = now + 60000
  }
}

// Click-through toggle: only capture mouse when hovering BENI or dragging
let hovering = false
function updateMouseIgnore() {
  const shouldIgnore = !hovering && !motion.held
  bridge?.setIgnoreMouse(shouldIgnore)
}
pet.addEventListener('pointerenter', () => { hovering = true; updateMouseIgnore() })
pet.addEventListener('pointerleave', () => { hovering = false; updateMouseIgnore() })

// Right-click opens tray context menu
pet.addEventListener('contextmenu', e => {
  e.preventDefault()
  bridge?.openContextMenu()
})

// Drag, shake-to-dizzy, and toss with real gravity
let grabOffX = 0
let grabOffY = 0
let lastX = 0
let lastY = 0
let moved = 0
let shakeScore = 0
let dizzyTimer = 0
let falling = false
let landTimer = 0

pet.addEventListener('pointerdown', e => {
  if (e.button !== 0) return
  pet.setPointerCapture(e.pointerId)
  motion.held = true
  falling = false
  clearTimeout(landTimer)
  updateMouseIgnore()

  grabOffX = e.clientX - motion.x
  grabOffY = e.clientY - motion.y
  lastX = e.clientX
  lastY = e.clientY
  moved = 0
  shakeScore = 0
  motion.vx = 0
  motion.vy = 0

  playClip('Fall_Grabbed')
  showBubble('Hey!', 1800)
  playSfx('grab', [440, 554])
})

pet.addEventListener('pointermove', e => {
  if (!motion.held) return
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  moved += Math.hypot(dx, dy)

  // Smooth velocity with EMA so drag tilt & wobble feel silky, not jittery
  motion.vx = motion.vx * 0.65 + dx * 0.35
  motion.vy = motion.vy * 0.65 + dy * 0.35
  motion.x = Math.max(0, Math.min(viewW - SIZE, e.clientX - grabOffX))
  motion.y = Math.max(0, Math.min(viewH - SIZE - FLOOR_MARGIN, e.clientY - grabOffY))

  const speed = Math.hypot(dx, dy)
  if (speed > 20) shakeScore += speed * 0.09
  if (shakeScore > 28 && !motion.dizzy) {
    motion.dizzy = true
    showBubble('Whoa… spinning!', 2800)
    chime(659, 587, 523, 440)
    clearTimeout(dizzyTimer)
    dizzyTimer = setTimeout(() => { motion.dizzy = false }, 2800)
  }
})

function release() {
  if (!motion.held) return
  motion.held = false
  updateMouseIgnore()

  if (moved < 8) {
    playClip('Happy')
    stage?.boost(0.5)
    showBubble('Ready!', 1800)
    chime(523, 659)
    agentHoldUntil = Date.now() + 1800
    return
  }

  bridge?.savePosition({ x: motion.x, y: motion.y })
  const floorY = getFloorYForX(motion.x)
  if (motion.y < floorY - 6 || Math.abs(motion.vy) > 2) {
    falling = true
    playClip('Fall_Grabbed')
    showBubble('Whoa—!', 1400)
  } else {
    playClip('Neutral')
  }
}

// Returns the landing Y coordinate: either the top edge of the active app window
// (if perching is enabled and BENI is above/near it) or the bottom screen floor.
function getFloorYForX(x) {
  const screenFloor = viewH - SIZE - FLOOR_MARGIN
  if (perchEnabled && activeWin) {
    const centerX = x + SIZE / 2
    const withinX = centerX >= activeWin.x + 24 && centerX <= activeWin.x + activeWin.width - 24
    const perchY = activeWin.y - SIZE + 18
    if (withinX && perchY >= 0 && perchY < screenFloor - 40 && motion.y <= perchY + 26) {
      return perchY
    }
  }
  return screenFloor
}

pet.addEventListener('pointerup', release)
pet.addEventListener('pointercancel', release)

// Autonomous roaming along screen floor & edges
function pickNextRoam() {
  const floorY = viewH - SIZE - FLOOR_MARGIN
  if (motion.y < floorY - 8) {
    roamMode = 'climb'
    roamTimer = 3.5 + Math.random() * 2.5
    playClip('Climb')
    return
  }
  const r = Math.random()
  if (r < 0.34) {
    roamMode = 'walk'
    dir = Math.random() < 0.5 ? -1 : 1
    roamTimer = 3.2 + Math.random() * 4.5
    playClip('Walk')
  } else if (r < 0.46) {
    roamMode = 'run'
    dir = Math.random() < 0.5 ? -1 : 1
    roamTimer = 2.0 + Math.random() * 2.2
    playClip('Run')
  } else if (r < 0.56) {
    roamMode = 'climb'
    climbSide = motion.x < viewW / 2 ? 0 : viewW - SIZE
    roamTimer = 3.5 + Math.random() * 2.5
    playClip('Climb')
  } else if (r < 0.78) {
    roamMode = 'sit'
    roamTimer = 4.0 + Math.random() * 5.0
    playClip('Sit_Dangle')
  } else if (r < 0.9) {
    roamMode = 'stretch'
    roamTimer = 2.6
    playClip('Stretch_Yawn')
  } else {
    roamMode = 'sleep'
    roamTimer = 7.0 + Math.random() * 5.0
    playClip('Sleepy')
  }
}

let lastTick = performance.now()
let lastRectSync = 0
function tick(now) {
  const dt = Math.min((now - lastTick) / 1000, 0.05)
  lastTick = now
  const floorY = getFloorYForX(motion.x)

  if (!motion.held) {
    // Drop with gravity if the window BENI was perched on moved away or closed
    if (!falling && motion.y < floorY - 12 && roamMode !== 'climb') {
      falling = true
      motion.vy = 0
      playClip('Fall_Grabbed')
    }
    if (falling) {
      motion.vy += 1800 * dt
      motion.x += motion.vx * 55 * dt
      motion.y += motion.vy * dt
      motion.vx *= Math.exp(-1.5 * dt)

      if (motion.x <= 0) { motion.x = 0; motion.vx = Math.abs(motion.vx) * 0.6 }
      if (motion.x >= viewW - SIZE) { motion.x = viewW - SIZE; motion.vx = -Math.abs(motion.vx) * 0.6 }

      if (motion.y >= floorY) {
        motion.y = floorY
        if (Math.abs(motion.vy) > 220) {
          motion.vy = -motion.vy * 0.32
        } else {
          motion.vy = 0
          falling = false
          playClip('Land')
          playSfx('land', [392, 523])
          bridge?.savePosition({ x: motion.x, y: motion.y })
          landTimer = setTimeout(() => {
            if (!motion.held && !falling && Date.now() >= agentHoldUntil) {
              setStatusDot(null)
              pickNextRoam()
            }
          }, 680)
        }
      }
    } else if (roamEnabled && Date.now() >= agentHoldUntil) {
      setStatusDot(null)
      roamTimer -= dt
      if (roamMode === 'walk') {
        motion.x += dir * 68 * dt
        if (motion.x <= 4) { motion.x = 4; dir = 1 }
        if (motion.x >= viewW - SIZE - 4) { motion.x = viewW - SIZE - 4; dir = -1 }
      } else if (roamMode === 'run') {
        motion.x += dir * 185 * dt
        if (motion.x <= 4) { motion.x = 4; dir = 1 }
        if (motion.x >= viewW - SIZE - 4) { motion.x = viewW - SIZE - 4; dir = -1 }
      } else if (roamMode === 'climb') {
        const edgeX = climbSide
        motion.x += (edgeX - motion.x) * Math.min(1, dt * 4)
        motion.y = Math.max(80, motion.y - 62 * dt)
        if (motion.y <= 90) {
          falling = true
          motion.vy = 0
          playClip('Fall_Grabbed')
        }
      }
      if (roamTimer <= 0 && !falling) {
        if (motion.y < floorY - 8 && roamMode === 'climb') {
          falling = true
          motion.vy = 0
          playClip('Fall_Grabbed')
        } else {
          pickNextRoam()
        }
      }
    }
  }

  pet.classList.toggle('airborne', motion.held || falling || motion.y < floorY - 12)
  pet.classList.toggle('flip-x', (roamMode === 'walk' || roamMode === 'run') && dir < 0 && !motion.held && Date.now() >= agentHoldUntil)
  pet.style.transform = `translate3d(${motion.x.toFixed(1)}px, ${motion.y.toFixed(1)}px, 0)`
  // Skip IPC rect sync while dragging (Rust already locks click-through off during drag)
  if (!motion.held && now - lastRectSync > 120) {
    lastRectSync = now
    bridge?.setPetRect?.(motion.x, motion.y, SIZE)
  }
  requestAnimationFrame(tick)
}

// Wire Electron IPC events
bridge?.onAgentEvent(handleAgentEvent)
bridge?.onPlayClip(clip => {
  playClip(clip)
  agentHoldUntil = Date.now() + 4500
  showBubble(clip, 2600)
})
bridge?.onSetRoam(enabled => {
  roamEnabled = enabled
  showBubble(enabled ? 'Roaming on!' : 'Staying put.', 1800)
})
bridge?.onSetPerch(enabled => {
  perchEnabled = enabled
  if (!enabled) activeWin = null
  showBubble(enabled ? 'Window perch on!' : 'Staying on Dock.', 1800)
})
bridge?.onActiveWindow(winRect => {
  activeWin = winRect
})
bridge?.onBreakCoach(({ msg }) => {
  clearTimeout(breakTimer)
  playClip('Stretch_Yawn')
  setStatusDot('#ffb703', 'Break', 'needs_input')
  showBubble(msg || 'Time to stretch!', 9000)
  playSfx('alert', [587, 784, 587])
  agentHoldUntil = Date.now() + 9000
  breakTimer = setTimeout(() => {
    playClip('Pointing_Alert')
    showBubble('Stand up & grab water!', 4500)
  }, 4200)
})
bridge?.onSetSound(enabled => { sfx.setEnabled(enabled) })
bridge?.onSetSize(newSize => {
  const prevFloorY = viewH - SIZE - FLOOR_MARGIN
  const wasOnFloor = Math.abs(motion.y - prevFloorY) < 12
  SIZE = Number(newSize) || 210
  pet.style.width = `${SIZE}px`
  pet.style.height = `${SIZE}px`
  motion.x = Math.min(motion.x, Math.max(0, viewW - SIZE))
  if (wasOnFloor) motion.y = Math.max(0, viewH - SIZE - FLOOR_MARGIN)
})
bridge?.onResetPos(() => {
  falling = false
  motion.x = Math.max(40, viewW - SIZE - 60)
  motion.y = viewH - SIZE - FLOOR_MARGIN
  playClip('Greeting')
  showBubble('Back here!', 2000)
})
bridge?.onViewport(({ width, height }) => {
  viewW = width
  viewH = height
  motion.x = Math.min(motion.x, Math.max(0, viewW - SIZE))
  motion.y = Math.min(motion.y, Math.max(0, viewH - SIZE - FLOOR_MARGIN))
})

// --- Cursor-proximity reactions (subtle head tracking + occasional wave/shy) ---
let lastProximityAt = 0
window.addEventListener('pointermove', e => {
  const cx = motion.x + SIZE / 2
  const cy = motion.y + SIZE / 2
  const dx = e.clientX - cx
  const dy = e.clientY - cy
  const dist = Math.hypot(dx, dy)
  motion.lookX = Math.max(-1, Math.min(1, dx / 260))
  motion.lookY = Math.max(-1, Math.min(1, dy / 260))

  if (
    dist < 150 &&
    !motion.held &&
    !falling &&
    Date.now() >= agentHoldUntil &&
    Date.now() - lastProximityAt > 26000
  ) {
    lastProximityAt = Date.now()
    const clip = Math.random() < 0.55 ? 'Wave' : 'Happy'
    playClip(clip)
    showBubble(clip === 'Wave' ? 'Hey!' : 'Oh, hi there!', 1800)
    playSfx('greeting', [523, 659])
    agentHoldUntil = Date.now() + 2000
  }
}, { passive: true })

// --- Time-of-day idle personality routines ---
const TOD_STORAGE_KEY = 'beni_tod_state_v1'
let lastLateNightAlert = 0

function checkTimeOfDay() {
  if (motion.held || falling || Date.now() < agentHoldUntil) return
  const now = new Date()
  const hour = now.getHours()
  const today = now.toISOString().slice(0, 10)
  let state = {}
  try { state = JSON.parse(localStorage.getItem(TOD_STORAGE_KEY) || '{}') } catch {}

  if (hour >= 5 && hour < 12 && state.morning !== today) {
    state.morning = today
    localStorage.setItem(TOD_STORAGE_KEY, JSON.stringify(state))
    playClip('Greeting')
    showBubble('Good morning! Ready to ship?', 4500)
    playSfx('greeting', [523, 659, 784])
    agentHoldUntil = Date.now() + 4500
  } else if (hour >= 14 && hour < 17 && state.afternoon !== today) {
    state.afternoon = today
    localStorage.setItem(TOD_STORAGE_KEY, JSON.stringify(state))
    playClip('Stretch_Yawn')
    showBubble('Afternoon stretch check!', 4000)
    playSfx('alert', [587, 784])
    agentHoldUntil = Date.now() + 4000
  } else if (hour >= 0 && hour < 5 && Date.now() - lastLateNightAlert > 2 * 60 * 60 * 1000) {
    lastLateNightAlert = Date.now()
    playClip('Sleepy')
    showBubble('Late-night coding? Get some rest soon.', 5200)
    playSfx('sleep', [330, 294])
    agentHoldUntil = Date.now() + 5200
  }
}

setTimeout(checkTimeOfDay, 6500)
setInterval(checkTimeOfDay, 10 * 60 * 1000)

// Boot Three.js stage using the exact same ../stage.js and model path
async function loadModelStage(modelUrl) {
  window.COMPANION_CONFIG = { ...(window.COMPANION_CONFIG || {}), modelPath: modelUrl || '/assets/model.glb' }
  if (stage) {
    try { stage.destroy() } catch {}
    stage = null
  }
  stageHost.innerHTML = ''
  const mounted = await mount(stageHost, motion)
  stage = mounted
}

bridge?.onReloadModel(url => {
  showBubble('Loading character…', 2000)
  loadModelStage(url)
    .then(() => {
      playClip('Greeting')
      showBubble('New character loaded!', 2600)
      playSfx('celebrate', [523, 659, 784])
    })
    .catch(err => {
      console.error('Failed to load custom GLB:', err)
      showBubble('Could not load .glb', 3500)
    })
})

bridge?.onHydrateSettings(s => {
  if (!s) return
  if (typeof s.roamEnabled === 'boolean') roamEnabled = s.roamEnabled
  if (typeof s.perchEnabled === 'boolean') perchEnabled = s.perchEnabled
  if (typeof s.soundEnabled === 'boolean') sfx.setEnabled(s.soundEnabled)
  if (Number.isFinite(s.petSize) && s.petSize >= 100) {
    SIZE = s.petSize
    pet.style.width = `${SIZE}px`
    pet.style.height = `${SIZE}px`
  }
  if (s.lastPos && Number.isFinite(s.lastPos.x) && Number.isFinite(s.lastPos.y)) {
    motion.x = Math.max(0, Math.min(viewW - SIZE, s.lastPos.x))
    motion.y = Math.max(0, Math.min(viewH - SIZE - FLOOR_MARGIN, s.lastPos.y))
  }
  if (s.customModelPath) {
    loadModelStage(`/custom-model.glb?v=${Date.now()}`).catch(() => loadModelStage('/assets/model.glb'))
  }
})

loadModelStage('/assets/model.glb')
  .then(() => {
    playClip('Greeting')
    showBubble('Ready to hang out!', 3200)
    agentHoldUntil = Date.now() + 3000
    requestAnimationFrame(tick)
  })
  .catch(err => {
    console.error('Failed to mount BENI 3D stage:', err)
    showBubble('3D load error', 0)
  })
