// Shared audio engine for BENI (website + macOS desktop app).
// Plays real .mp3 files from /assets/sfx/<name>.mp3 when present,
// and gracefully falls back to synthesized Web Audio chimes if missing.

const DEFAULT_CHIMES = {
  greeting:  [523, 659],
  thinking:  [440],
  typing:    [523, 587],
  powerup:   [294, 370, 440, 587],
  alert:     [587, 784, 587],
  celebrate: [523, 659, 784, 1046],
  error:     [330, 294],
  grab:      [440, 554],
  land:      [392, 523],
  sleep:     [330, 294],
}

export function createSfx({ baseUrl = '/assets/sfx/', enabled = true, volume = 0.65 } = {}) {
  let audioCtx = null
  let isEnabled = enabled
  let masterVol = volume
  const missing = new Set()
  const cache = new Map()

  function playChime(notes) {
    if (!isEnabled || !notes?.length) return
    audioCtx ??= new AudioContext()
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
    notes.forEach((freq, i) => {
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      const t = audioCtx.currentTime + i * 0.08
      osc.type = 'triangle'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0, t)
      gain.gain.linearRampToValueAtTime(0.055 * masterVol, t + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3)
      osc.connect(gain).connect(audioCtx.destination)
      osc.start(t)
      osc.stop(t + 0.32)
    })
  }

  async function tryPlayFile(name) {
    if (!name || missing.has(name)) return false
    try {
      let audio = cache.get(name)
      if (!audio) {
        let foundUrl = null
        for (const ext of ['mp3', 'wav', 'ogg']) {
          const url = `${baseUrl}${name}.${ext}`
          const res = await fetch(url, { method: 'HEAD' })
          if (res.ok) {
            foundUrl = url
            break
          }
        }
        if (!foundUrl) {
          missing.add(name)
          return false
        }
        audio = new Audio(foundUrl)
        audio.preload = 'auto'
        cache.set(name, audio)
      }
      const inst = audio.cloneNode()
      inst.volume = Math.max(0, Math.min(1, masterVol))
      await inst.play()
      return true
    } catch {
      missing.add(name)
      return false
    }
  }

  return {
    async play(name, fallbackNotes) {
      if (!isEnabled) return
      const ok = await tryPlayFile(name)
      if (!ok) {
        playChime(fallbackNotes || DEFAULT_CHIMES[name] || [])
      }
    },
    chime(notes) {
      playChime(notes)
    },
    setEnabled(val) {
      isEnabled = Boolean(val)
      if (isEnabled && audioCtx?.state === 'suspended') {
        audioCtx.resume().catch(() => {})
      } else if (!isEnabled && audioCtx?.state === 'running') {
        audioCtx.suspend().catch(() => {})
      }
    },
    isEnabled() {
      return isEnabled
    },
    setVolume(val) {
      masterVol = Math.max(0, Math.min(1, Number(val)))
    },
  }
}
