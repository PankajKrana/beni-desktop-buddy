export function setupWaitlist({ onChime, onModalChange }) {
  const dialog = document.getElementById('waitlist-dialog')
  const form = dialog.querySelector('.waitlist-form')
  const welcome = dialog.querySelector('.welcome')
  const errorBox = dialog.querySelector('.error')
  const closeBtn = dialog.querySelector('.close')
  const shareBtn = dialog.querySelector('.share')
  const openers = [...document.querySelectorAll('.join[aria-haspopup="dialog"]')]

  const storageKey = 'beni_waitlist_entries_v1'

  function open() {
    errorBox.textContent = ''
    form.hidden = false
    welcome.hidden = true
    dialog.showModal()
    onModalChange?.(true)
    form.querySelector('input[name="email"]')?.focus()
  }

  function close() {
    dialog.close()
    onModalChange?.(false)
  }

  openers.forEach(btn => btn.addEventListener('click', open))
  closeBtn.addEventListener('click', close)
  dialog.addEventListener('cancel', () => onModalChange?.(false))
  dialog.addEventListener('click', e => {
    if (e.target === dialog) close()
  })

  async function saveEntry(payload) {
    const cfg = window.COMPANION_CONFIG || {}
    if (cfg.supabaseUrl && cfg.supabaseAnonKey) {
      const res = await fetch(`${cfg.supabaseUrl.replace(/\/$/, '')}/rest/v1/waitlist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.supabaseAnonKey,
          Authorization: `Bearer ${cfg.supabaseAnonKey}`,
          Prefer: 'return=minimal',
        },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error('Could not save your spot right now. Please try again.')
      return
    }
    // Local fallback so the app works immediately without backend setup.
    const existing = JSON.parse(localStorage.getItem(storageKey) || '[]')
    existing.push(payload)
    localStorage.setItem(storageKey, JSON.stringify(existing))
  }

  form.addEventListener('submit', async e => {
    e.preventDefault()
    errorBox.textContent = ''

    const data = new FormData(form)
    // Honeypot check
    if (String(data.get('website') || '').trim()) {
      form.hidden = true
      welcome.hidden = false
      return
    }

    const email = String(data.get('email') || '').trim()
    const consent = data.get('consent') === 'on'
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errorBox.textContent = 'Please enter a valid email address.'
      return
    }
    if (!consent) {
      errorBox.textContent = 'Please check the box to receive updates.'
      return
    }

    const payload = {
      email,
      name: String(data.get('name') || '').trim() || null,
      wish: String(data.get('wish') || '').trim() || null,
      heard_from: String(data.get('heard_from') || '').trim() || null,
      created_at: new Date().toISOString(),
    }

    try {
      await saveEntry(payload)
      form.reset()
      form.hidden = true
      welcome.hidden = false
      welcome.querySelector('h2')?.focus()
      onChime?.(523, 659, 784)
    } catch (err) {
      errorBox.textContent = err.message || 'Something went wrong.'
    }
  })

  shareBtn.addEventListener('click', async () => {
    const shareData = {
      title: 'BENI — Your tiny 3D desktop buddy',
      text: 'Check out this tiny 3D desktop companion!',
      url: location.href,
    }
    if (navigator.share) {
      try { await navigator.share(shareData) } catch {}
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(location.href)
      shareBtn.textContent = 'Link copied!'
      setTimeout(() => { shareBtn.textContent = 'Share with a friend' }, 2000)
    }
  })
}
