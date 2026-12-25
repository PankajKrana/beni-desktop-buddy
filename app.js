import { setupTasks } from './tasks.js'
import { setupWaitlist } from './waitlist.js'

const $ = sel => document.querySelector(sel)
const scenes = [...document.querySelectorAll('.scene')]
const stageHost = $('#stage-host')
const actor = $('#actor')
const hit = $('.buddy-hit')
const bubble = $('.bubble')
const defaultBubble = bubble.firstElementChild
const hint = $('.hint')
const loaderBadge = $('#loader-badge')
const soundBtn = $('.sound')

const motion = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  held: false,
  dizzy: false,
  lookX: 0,
  lookY: 0,
}

let stage = null
let activeScene = 0
let audioCtx = null
let reactionTimer = 0
let dizzyTimer = 0
let taps = 0
let tapResetTimer = 0

function chime(...notes) {
  if (!audioCtx || soundBtn.getAttribute('aria-pressed') !== 'true') return
  notes.forEach((freq, i) => {
    const osc = audioCtx.createOscillator()
    const gain = audioCtx.createGain()
    const t = audioCtx.currentTime + i * 0.085
    osc.type = 'triangle'
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(0.05, t + 0.014)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34)
    osc.connect(gain).connect(audioCtx.destination)
    osc.start(t)
    osc.stop(t + 0.36)
  })
}

soundBtn.addEventListener('click', () => {
  const on = soundBtn.getAttribute('aria-pressed') !== 'true'
  if (on) {
    audioCtx ??= new AudioContext()
    audioCtx.resume()
  } else {
    audioCtx?.suspend()
  }
  soundBtn.setAttribute('aria-pressed', String(on))
  soundBtn.querySelector('span').textContent = on ? 'Sound on' : 'Sound off'
  if (on) chime(523, 659, 784)
})

function say(text) {
  if (text === '') {
    bubble.replaceChildren()
  } else if (text == null) {
    bubble.replaceChildren(activeScene === 0 ? defaultBubble : (scenes[activeScene]?.dataset.say || ''))
  } else {
    bubble.textContent = text
  }
}

function applyScene(index) {
  activeScene = index
  const el = scenes[index]
  if (!el) return
  const pose = el.dataset.pose || 'idle'
  stageHost.classList.toggle('sleeping', pose === 'sleep')
  document.body.classList.toggle('on-desk', el.id === 'scene-6')
  hint.hidden = index !== 0 || motion.held
  stage?.play(pose)
  say(null)
}

// Track active scroll scene
const io = new IntersectionObserver(entries => {
  let best = null
  for (const entry of entries) {
    if (entry.isIntersecting && (!best || entry.intersectionRatio > best.intersectionRatio)) {
      best = entry
    }
  }
  if (!best) return
  const idx = scenes.indexOf(best.target)
  if (idx !== -1 && idx !== activeScene) {
    applyScene(idx)
  }
}, { threshold: [0.35, 0.6] })

scenes.forEach(s => io.observe(s))

// Reaction buttons
document.querySelectorAll('.reaction').forEach(btn => {
  btn.addEventListener('click', () => {
    const action = Number(btn.dataset.action)
    clearTimeout(reactionTimer)
    if (action === 1) {
      stage?.boost(1.0)
      stage?.play('Fall')
      motion.vy = -16
      say('Whoa!')
      chime(392, 523, 659)
    } else if (action === 2) {
      stage?.play('Angry')
      say('Hey, knock it off!')
      chime(330, 294)
    } else if (action === 3) {
      stage?.play('Battle ready')
      stage?.boost(0.6)
      say('Firing up!')
      chime(294, 370, 440, 587)
    } else if (action === 4) {
      stage?.play('Celebrate')
      say('Good vibes!')
      chime(440, 554, 659)
    }
    reactionTimer = setTimeout(() => applyScene(activeScene), 2400)
  })
})

// Live Claude Code / Agent Simulator buttons
const agentDemoMap = {
  start:       { clip: 'Greeting',     say: 'Ready to code!',        notes: [523, 659] },
  thinking:    { clip: 'Thinking',     say: 'Planning the change…',  notes: [440] },
  reading:     { clip: 'Reading',      say: 'Reading files…',        notes: [440, 523] },
  coding:      { clip: 'Typing',       say: 'Writing code…',         notes: [523, 587] },
  running:     { clip: 'Battle ready', say: 'Running build…',        notes: [294, 370, 440, 587] },
  needs_input: { clip: 'Pointing',     say: 'Need your approval!',   notes: [587, 784, 587] },
  done:        { clip: 'Celebrate',    say: 'All tests green!',      notes: [523, 659, 784, 1046] },
  error:       { clip: 'Angry',        say: 'Hit a build error!',    notes: [330, 294] },
  sleep:       { clip: 'Sleepy',       say: 'Zzz…',                  notes: [330, 294] },
}
const agentBtns = [...document.querySelectorAll('[data-agent]')]
const terminalFeed = $('#terminal-feed')
agentBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.agent
    const def = agentDemoMap[key]
    if (!def) return
    clearTimeout(reactionTimer)
    agentBtns.forEach(b => b.classList.toggle('active', b === btn))
    stageHost.classList.toggle('sleeping', key === 'sleep')
    stage?.play(def.clip)
    if (key === 'done' || key === 'running') stage?.boost(0.65)
    say(def.say)
    chime(...def.notes)
    if (terminalFeed) {
      terminalFeed.textContent = `$ curl -X POST http://127.0.0.1:43110/event -d '{"state":"${key}","msg":"${def.say}"}'`
    }
  })
})

// Quick gesture bar buttons (mapped to all 27 embedded skeletal clips)
const gestureCopy = {
  Neutral: { text: 'Chilling.', notes: [440], ms: 2600 },
  Greeting: { text: 'Hey there!', notes: [523, 659], ms: 2800 },
  Walk: { text: 'Patrolling…', notes: [440, 494], ms: 3200 },
  Run: { text: 'On my way!', notes: [523, 587, 659], ms: 3000 },
  Climb: { text: 'Scaling the edge!', notes: [494, 587, 698], ms: 3000 },
  Sit: { text: 'Comfy spot.', notes: [392, 440], ms: 3200 },
  Grabbed: { text: 'Hey, put me down!', notes: [659, 523], ms: 2600 },
  Fall: { text: 'Whoa—!', notes: [659, 494, 392], ms: 2400 },
  Land: { text: 'Nailed it.', notes: [392, 523], ms: 1800 },
  Typing: { text: 'Coding away…', notes: [523, 587, 523], ms: 3200 },
  Reading: { text: 'Checking the diff…', notes: [440, 523], ms: 3200 },
  Pointing: { text: 'Psst, check this!', notes: [587, 784], ms: 2800 },
  Celebrate: { text: 'All tests green!', notes: [523, 659, 784, 1046], ms: 3000 },
  Stretch: { text: 'Ahhh, nice stretch.', notes: [392, 494, 587], ms: 2800 },
  Happy: { text: 'Feeling great!', notes: [523, 659, 784], ms: 2800 },
  Laughing: { text: 'Hahaha!', notes: [587, 698, 880], ms: 2800 },
  Confident: { text: 'I got this.', notes: [392, 523, 659], ms: 2800 },
  'Respect bow': { text: 'At your service.', notes: [392, 494], ms: 2800 },
  'Battle ready': { text: 'Firing up!', notes: [294, 370, 440, 587], ms: 3200 },
  Thinking: { text: 'Hmm…', notes: [392, 440], ms: 2800 },
  Shy: { text: 'O-oh… thanks.', notes: [440, 523], ms: 2800 },
  Surprised: { text: 'Whoa!!', notes: [659, 880], ms: 2600 },
  Angry: { text: 'Hey, knock it off!', notes: [330, 294], ms: 2600 },
  Sad: { text: 'Aw…', notes: [330, 262], ms: 2600 },
  Crying: { text: 'Sniff…', notes: [294, 247], ms: 2600 },
  Scared: { text: 'Yikes!', notes: [523, 392], ms: 2600 },
  Sleepy: { text: 'Zzz…', notes: [330, 294], ms: 3400 },
}
const gestureBtns = [...document.querySelectorAll('[data-gesture]')]
gestureBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const g = btn.dataset.gesture
    const info = gestureCopy[g]
    if (!info) return
    clearTimeout(reactionTimer)
    gestureBtns.forEach(b => b.classList.toggle('active', b === btn))
    stageHost.classList.toggle('sleeping', g === 'Sleepy')
    stage?.play(g)
    say(info.text)
    chime(...info.notes)
    reactionTimer = setTimeout(() => {
      gestureBtns.forEach(b => b.classList.remove('active'))
      applyScene(activeScene)
    }, info.ms)
  })
})

// Subtle cursor look-at
window.addEventListener('pointermove', e => {
  motion.lookX = (e.clientX / window.innerWidth - 0.5) * 2
  motion.lookY = (e.clientY / window.innerHeight - 0.5) * 2
}, { passive: true })

// Drag, toss, shake-to-dizzy, and tap reactions
let dragStartX = 0
let dragStartY = 0
let lastPtrX = 0
let lastPtrY = 0
let movedDist = 0
let shakeScore = 0

hit.addEventListener('pointerdown', e => {
  hit.setPointerCapture(e.pointerId)
  motion.held = true
  hint.hidden = true
  dragStartX = e.clientX - motion.x
  dragStartY = e.clientY - motion.y
  lastPtrX = e.clientX
  lastPtrY = e.clientY
  movedDist = 0
  shakeScore = 0
  motion.vx = 0
  motion.vy = 0
  stage?.play('Grabbed')
  say('Whoa—!')
  chime(440, 554)
})

hit.addEventListener('pointermove', e => {
  if (!motion.held) return
  const nx = e.clientX - dragStartX
  const ny = e.clientY - dragStartY
  const dx = e.clientX - lastPtrX
  const dy = e.clientY - lastPtrY
  lastPtrX = e.clientX
  lastPtrY = e.clientY

  movedDist += Math.hypot(dx, dy)
  motion.vx = dx * 0.85
  motion.vy = dy * 0.85
  motion.x = Math.max(-220, Math.min(220, nx))
  motion.y = Math.max(-180, Math.min(180, ny))

  const speed = Math.hypot(dx, dy)
  if (speed > 18) shakeScore += speed * 0.08
  if (shakeScore > 26 && !motion.dizzy) {
    motion.dizzy = true
    say('Whoa… spinning!')
    chime(659, 587, 523, 440)
    clearTimeout(dizzyTimer)
    dizzyTimer = setTimeout(() => {
      motion.dizzy = false
      say(null)
    }, 3000)
  }
})

function releasePointer() {
  if (!motion.held) return
  motion.held = false

  if (movedDist < 10) {
    taps += 1
    clearTimeout(tapResetTimer)
    tapResetTimer = setTimeout(() => { taps = 0 }, 2400)
    if (taps >= 3) {
      stage?.play('pout')
      say('Okay, okay!')
      chime(330, 294)
    } else {
      stage?.boost(0.6)
      say(taps === 1 ? 'Hey!' : 'What’s up?')
      chime(523, 659)
    }
    clearTimeout(reactionTimer)
    reactionTimer = setTimeout(() => applyScene(activeScene), 1600)
  } else {
    stage?.spin(motion.vx * 0.08)
    stage?.boost(0.5)
    stage?.play('Fall')
    if (!motion.dizzy) say('Nice throw!')
    chime(523, 784)
    clearTimeout(reactionTimer)
    reactionTimer = setTimeout(() => {
      stage?.play('Land')
      reactionTimer = setTimeout(() => {
        if (!motion.dizzy) applyScene(activeScene)
      }, 650)
    }, 900)
  }
}

hit.addEventListener('pointerup', releasePointer)
hit.addEventListener('pointercancel', releasePointer)

// Spring-return animation loop for the DOM actor container
function springLoop() {
  if (!motion.held) {
    const k = 0.09
    const damp = 0.78
    motion.vx += -motion.x * k
    motion.vy += -motion.y * k
    motion.vx *= damp
    motion.vy *= damp
    motion.x += motion.vx
    motion.y += motion.vy
    if (Math.abs(motion.x) < 0.05 && Math.abs(motion.vx) < 0.05) motion.x = 0
    if (Math.abs(motion.y) < 0.05 && Math.abs(motion.vy) < 0.05) motion.y = 0
  }
  actor.style.transform = `translate3d(${motion.x.toFixed(1)}px, ${motion.y.toFixed(1)}px, 0)`
  requestAnimationFrame(springLoop)
}
springLoop()

// Mount mini-Mac task demo & waitlist dialog
setupTasks({
  onSpeak: say,
  onChime: chime,
  onPose: pose => stage?.play(pose),
})
setupWaitlist({
  onChime: chime,
  onModalChange: open => stage?.setPaused(open),
})

// Boot Three.js 3D stage with user's GLB model
import('./stage.js')
  .then(({ mount }) => mount(stageHost, motion))
  .then(mounted => {
    stage = mounted
    applyScene(activeScene)
  })
  .catch(err => {
    console.error('Failed to load 3D model:', err)
    loaderBadge.textContent = '3D load error — check console'
  })
