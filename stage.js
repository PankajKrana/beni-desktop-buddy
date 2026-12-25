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
    opacity: 0.65,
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

// Map app pose names to exact embedded clip names in Benimaru gestures (1).glb
const POSE_TO_CLIP = {
  idle: 'Neutral',
  toss: 'Surprised',
  pout: 'Angry',
  play: 'Sit',
  dance: 'Celebrate',
  phone: 'Reading',
  work: 'Typing',
  sleep: 'Sleepy',
  happy: 'Happy',
  wave: 'Greeting',
  bow: 'Respect bow',
  power: 'Battle ready',
  shy: 'Shy',
  walk: 'Walk',
  run: 'Run',
  climb: 'Climb',
  grabbed: 'Grabbed',
  fall: 'Fall',
  land: 'Land',
  pointing: 'Pointing',
  stretch: 'Stretch',
}

export async function mount(host, motion) {
  const cfg = window.COMPANION_CONFIG || {}
  const modelPath = cfg.modelPath || './assets/model.glb'

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })
  const canvas = renderer.domElement
  canvas.setAttribute('aria-hidden', 'true')
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12

  const scene = new THREE.Scene()
  const key = new THREE.DirectionalLight(0xfff7f0, 2.0)
  key.position.set(2.2, 3.6, 3.8)
  const fill = new THREE.DirectionalLight(0xffd5cc, 0.95)
  fill.position.set(-2.5, 1.5, 1.8)
  const rim = new THREE.DirectionalLight(0xffffff, 1.0)
  rim.position.set(0, 2.5, -3.5)
  const hemi = new THREE.HemisphereLight(0xfff8f2, 0xd8a898, 1.15)
  scene.add(key, fill, rim, hemi)

  const camera = new THREE.OrthographicCamera(-1.15, 1.15, 1.15, -1.15, 0.1, 20)
  camera.position.set(0, 0, 5)

  const pivot = new THREE.Group()
  scene.add(pivot)

  const stars = createDizzyStars()
  scene.add(stars)

  const aura = createAura()
  scene.add(aura)

  const loader = new GLTFLoader()
  const gltf = await loader.loadAsync(modelPath)
  const model = gltf.scene

  // Auto-normalize size and center on origin (feet at bottom of stage)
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

  // AnimationMixer with cross-fade support for all embedded clips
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

  function crossFadeTo(nameOrPose) {
    const resolved = actions.has(nameOrPose)
      ? nameOrPose
      : (POSE_TO_CLIP[nameOrPose] && actions.has(POSE_TO_CLIP[nameOrPose]) ? POSE_TO_CLIP[nameOrPose] : clipNames[0])
    if (!resolved || resolved === currentClip) return resolved
    const next = actions.get(resolved)
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play()
    if (currentAction && currentAction !== next) {
      currentAction.crossFadeTo(next, 0.28, false)
    }
    currentAction = next
    currentClip = resolved
    return resolved
  }

  crossFadeTo('Neutral')

  host.append(canvas)
  host.classList.add('live')

  function resize() {
    const h = host.clientHeight || 360
    const w = host.clientWidth || h
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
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

    const showAura = currentClip === 'Battle ready'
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

    let ty = 0
    let rx = 0
    let ry = 0
    let rz = 0

    if (motion.held) {
      rz += THREE.MathUtils.clamp(-motion.vx * 0.008, -0.32, 0.32)
      ry += THREE.MathUtils.clamp(motion.vx * 0.006, -0.45, 0.45)
      ty += 0.05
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
