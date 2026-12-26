import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

function createDizzyStars() {
  const group = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffd24a,
    emissive: 0xffa726,
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.3,
  })
  const geo = new THREE.OctahedronGeometry(0.08, 0)
  for (let i = 0; i < 4; i++) {
    const star = new THREE.Mesh(geo, mat)
    star.userData.phase = (i / 4) * Math.PI * 2
    group.add(star)
  }
  group.visible = false
  return group
}

function createAura() {
  const group = new THREE.Group()
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xff6b35,
    transparent: true,
    opacity: 0.7,
    side: THREE.DoubleSide,
  })
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.64, 36), ringMat)
  ring.rotation.x = -Math.PI / 2
  ring.position.y = -0.8
  group.add(ring)

  const sparkGeo = new THREE.OctahedronGeometry(0.042, 0)
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd166 })
  const sparks = []
  for (let i = 0; i < 14; i++) {
    const mesh = new THREE.Mesh(sparkGeo, sparkMat)
    const angle = (i / 14) * Math.PI * 2
    mesh.userData = { angle, speed: 0.9 + (i % 4) * 0.28, offset: i * 0.31 }
    group.add(mesh)
    sparks.push(mesh)
  }
  group.userData = { ring, sparks }
  group.visible = false
  return group
}

function createContactShadow() {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(10, 6, 14, 0.42)')
  grad.addColorStop(0.5, 'rgba(10, 6, 14, 0.18)')
  grad.addColorStop(1, 'rgba(10, 6, 14, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  const tex = new THREE.CanvasTexture(canvas)
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 0.62), mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(0, -0.84, 0)
  return mesh
}

// Map app pose names to exact embedded clip names in goku_animated.glb
const POSE_TO_CLIP = {
  idle: 'Neutral',
  fly: 'goku_skeleton|fly_idle',
  toss: 'Surprised',
  pout: 'Angry',
  play: 'Sit_Dangle',
  dance: 'Celebrate_Jump',
  phone: 'Reading',
  work: 'Typing',
  sleep: 'Sleepy',
  happy: 'Happy',
  wave: 'Wave',
  bow: 'Greeting',
  power: 'Battle_Ready',
  shy: 'Happy',
  walk: 'Walk',
  run: 'Run',
  climb: 'Climb',
  sit: 'Sit_Dangle',
  grabbed: 'Fall_Grabbed',
  fall: 'Fall_Grabbed',
  land: 'Land',
  pointing: 'Pointing_Alert',
  stretch: 'Stretch_Yawn',
  celebrate: 'Celebrate_Jump',
}

// Per-clip playback speed, cross-fade timing, and subtle vertical framing offset
const CLIP_SETTINGS = {
  Neutral:                  { speed: 1.0,  fade: 0.30, yOffset: 0 },
  'goku_skeleton|fly_idle': { speed: 1.0,  fade: 0.30, yOffset: 0.08 },
  Walk:                     { speed: 1.18, fade: 0.22, yOffset: 0.01 },
  Run:                      { speed: 1.32, fade: 0.18, yOffset: 0.02 },
  Climb:                    { speed: 1.15, fade: 0.20, yOffset: 0.02 },
  Sit_Dangle:               { speed: 1.0,  fade: 0.26, yOffset: 0 },
  Fall_Grabbed:             { speed: 1.15, fade: 0.12, yOffset: 0.04 },
  Land:                     { speed: 1.15, fade: 0.12, yOffset: -0.02 },
  Typing:                   { speed: 1.12, fade: 0.24, yOffset: 0 },
  Reading:                  { speed: 0.95, fade: 0.28, yOffset: 0 },
  Pointing_Alert:           { speed: 1.08, fade: 0.20, yOffset: 0.01 },
  Celebrate_Jump:           { speed: 1.14, fade: 0.20, yOffset: 0.03 },
  Wave:                     { speed: 1.05, fade: 0.22, yOffset: 0 },
  Stretch_Yawn:             { speed: 0.92, fade: 0.30, yOffset: 0 },
  Battle_Ready:             { speed: 1.12, fade: 0.22, yOffset: 0.02 },
  Sleepy:                   { speed: 0.72, fade: 0.45, yOffset: -0.03 },
}

export async function mount(host, motion) {
  const cfg = window.COMPANION_CONFIG || {}
  const modelPath = cfg.modelPath || '/assets/model.glb'

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })
  const canvas = renderer.domElement
  canvas.setAttribute('aria-hidden', 'true')
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.16

  const scene = new THREE.Scene()
  // Balanced anime 3-point + warm ember rim lighting
  const key = new THREE.DirectionalLight(0xfff6eb, 2.2)
  key.position.set(2.4, 3.8, 3.9)
  const fill = new THREE.DirectionalLight(0xdbeafe, 0.85)
  fill.position.set(-2.6, 1.4, 1.9)
  const rim = new THREE.DirectionalLight(0xff8c52, 1.45)
  rim.position.set(-0.6, 2.8, -3.6)
  const hemi = new THREE.HemisphereLight(0xfff8f2, 0x7c5158, 1.05)
  scene.add(key, fill, rim, hemi)

  const camera = new THREE.OrthographicCamera(-1.15, 1.15, 1.15, -1.15, 0.1, 20)
  camera.position.set(0, 0, 5)

  const pivot = new THREE.Group()
  scene.add(pivot)

  const shadow = createContactShadow()
  scene.add(shadow)

  const stars = createDizzyStars()
  scene.add(stars)

  const aura = createAura()
  scene.add(aura)

  const loader = new GLTFLoader()
  const gltf = await loader.loadAsync(modelPath)
  const model = gltf.scene

  // Auto-normalize size and center on origin (feet near bottom of stage)
  const box = new THREE.Box3().setFromObject(model)
  const size = new THREE.Vector3()
  const center = new THREE.Vector3()
  box.getSize(size)
  box.getCenter(center)
  const maxDim = Math.max(size.x, size.y, size.z) || 1
  const scale = 1.72 / maxDim
  model.scale.setScalar(scale)
  model.position.set(-center.x * scale, -box.min.y * scale - 0.86, -center.z * scale)

  model.traverse(node => {
    if (node.isMesh) {
      node.frustumCulled = false
      if (node.material) {
        const mats = Array.isArray(node.material) ? node.material : [node.material]
        for (const m of mats) {
          if ('envMapIntensity' in m) m.envMapIntensity = 0.9
        }
      }
    }
  })

  pivot.add(model)

  // AnimationMixer with per-clip cross-fade timing & playback speed
  const mixer = new THREE.AnimationMixer(model)
  const actions = new Map()
  const clipNames = []
  for (const clip of gltf.animations || []) {
    const action = mixer.clipAction(clip)
    actions.set(clip.name, action)
    clipNames.push(clip.name)
  }

  let currentAction = null
  let currentClip = ''
  let targetYOffset = 0

  function crossFadeTo(nameOrPose) {
    const resolved = actions.has(nameOrPose)
      ? nameOrPose
      : (POSE_TO_CLIP[nameOrPose] && actions.has(POSE_TO_CLIP[nameOrPose]) ? POSE_TO_CLIP[nameOrPose] : clipNames[0])
    if (!resolved || resolved === currentClip) return resolved
    const opts = CLIP_SETTINGS[resolved] || { speed: 1.0, fade: 0.26, yOffset: 0 }
    const next = actions.get(resolved)
    next.reset().setEffectiveTimeScale(opts.speed).setEffectiveWeight(1).play()
    if (currentAction && currentAction !== next) {
      currentAction.crossFadeTo(next, opts.fade, false)
    }
    currentAction = next
    currentClip = resolved
    targetYOffset = opts.yOffset
    return resolved
  }

  crossFadeTo('Neutral')

  host.append(canvas)
  host.classList.add('live')

  function resize() {
    const h = host.clientHeight || 360
    const w = host.clientWidth || h
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setSize(w, h, false)
  }
  const ro = new ResizeObserver(resize)
  ro.observe(host)
  resize()

  let visible = true
  let paused = false
  let broken = false
  let raf = 0
  let last = performance.now()
  let elapsed = 0
  let tossBoost = 0
  let spinVelocity = 0

  function schedule() {
    cancelAnimationFrame(raf)
    if (!visible || paused || document.hidden || broken) return
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }

  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    schedule()
  })
  io.observe(host)
  document.addEventListener('visibilitychange', schedule)

  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault()
    broken = true
    host.classList.remove('live')
    schedule()
  })

  function smooth(current, target, rate, dt) {
    return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-rate * dt))
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    elapsed += dt
    tossBoost = Math.max(0, tossBoost - dt * 1.4)
    spinVelocity *= Math.exp(-4.5 * dt)

    mixer.update(dt)

    const showAura = currentClip === 'Battle_Ready' || currentClip === 'Battle ready'
    aura.visible = showAura
    if (showAura) {
      const pulse = 1 + Math.sin(elapsed * 10) * 0.12
      aura.userData.ring.scale.setScalar(pulse)
      for (const s of aura.userData.sparks) {
        const t = (elapsed * s.userData.speed + s.userData.offset) % 1.4
        const r = 0.44 + Math.sin(elapsed * 3 + s.userData.angle) * 0.1
        s.position.set(
          Math.cos(s.userData.angle + elapsed * 1.4) * r,
          -0.8 + t * 1.35,
          Math.sin(s.userData.angle + elapsed * 1.4) * r * 0.7
        )
        const sc = Math.max(0.1, 1 - t / 1.4)
        s.scale.setScalar(sc)
        s.rotation.y = elapsed * 5
      }
    }

    let ty = targetYOffset
    let rx = 0
    let ry = 0
    let rz = 0

    if (motion.held) {
      rz += THREE.MathUtils.clamp(-motion.vx * 0.005, -0.22, 0.22)
      ry += THREE.MathUtils.clamp(motion.vx * 0.004, -0.32, 0.32)
      ty += 0.04
    } else if (currentClip !== 'Sleepy') {
      ry += (motion.lookX || 0) * 0.34
      rx += (motion.lookY || 0) * 0.12
    }

    if (tossBoost > 0) {
      ty += Math.sin(tossBoost * Math.PI) * 0.22
      ry += tossBoost * Math.PI * 2
    }

    if (motion.dizzy) {
      rz += Math.sin(elapsed * 12) * 0.16
      ry += elapsed * 5.0
      stars.visible = true
      stars.position.set(0, 0.9, 0)
      for (const s of stars.children) {
        const a = elapsed * 4.5 + s.userData.phase
        s.position.set(Math.cos(a) * 0.38, Math.sin(a * 2) * 0.05, Math.sin(a) * 0.24)
        s.rotation.y = a * 2
      }
    } else {
      stars.visible = false
    }

    pivot.position.y = smooth(pivot.position.y, ty, 10, dt)
    pivot.rotation.x = smooth(pivot.rotation.x, rx, 9, dt)
    pivot.rotation.y = smooth(pivot.rotation.y, ry + spinVelocity * dt * 10, 9, dt)
    pivot.rotation.z = smooth(pivot.rotation.z, rz, 9, dt)

    // Ground contact shadow softens & shrinks as BENI rises
    const lift = Math.max(0, pivot.position.y)
    const shadowScale = Math.max(0.55, 1 - lift * 0.9)
    shadow.scale.set(shadowScale, shadowScale, 1)
    shadow.material.opacity = Math.max(0.22, 0.85 - lift * 1.4)

    renderer.render(scene, camera)
    raf = requestAnimationFrame(frame)
  }

  schedule()

  return {
    clips: clipNames,
    play(nameOrPose) {
      return crossFadeTo(nameOrPose)
    },
    boost(strength = 1) {
      tossBoost = Math.min(1.2, tossBoost + strength * 0.85)
    },
    spin(vel = 2.5) {
      spinVelocity = vel
    },
    setPaused(val) {
      paused = val
      schedule()
    },
    destroy() {
      broken = true
      cancelAnimationFrame(raf)
      io.disconnect()
      ro.disconnect()
      document.removeEventListener('visibilitychange', schedule)
      renderer.dispose()
    },
  }
}
