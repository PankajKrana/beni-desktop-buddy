export function setupTasks({ onSpeak, onChime, onPose }) {
  const buttons = [...document.querySelectorAll('[data-task]')]
  const desktop = document.querySelector('.desktop')
  const folder = document.querySelector('.folder')
  const confirm = document.querySelector('.confirm')
  const compose = document.querySelector('.conversation .compose span')
  const status = document.querySelector('.desk-layout [role="status"]')

  let timer = 0
  let active = null

  function announce(msg) {
    if (status) status.textContent = msg
  }

  function clearDemo() {
    clearTimeout(timer)
    active = null
    buttons.forEach(b => b.setAttribute('aria-pressed', 'false'))
    desktop.classList.remove('chat-open', 'chat-sent', 'tidying', 'tidied', 'music-open')
    folder.hidden = true
    confirm.hidden = true
    compose.textContent = 'Message Aria'
  }

  function runChat() {
    desktop.classList.add('chat-open')
    onPose('work')
    onSpeak('Drafting…')
    announce('Opening Messages and typing a draft.')

    const text = 'hi'
    let i = 0
    compose.textContent = ''
    const typeNext = () => {
      i += 1
      compose.textContent = text.slice(0, i)
      if (i < text.length) {
        timer = setTimeout(typeNext, 180)
      } else {
        confirm.hidden = false
        onSpeak('Send this?')
        announce('Waiting for your confirmation to send hi to Aria.')
      }
    }
    timer = setTimeout(typeNext, 320)
  }

  function runTidy() {
    onPose('work')
    onSpeak('Tidy time!')
    folder.hidden = false
    desktop.classList.add('tidying')
    announce('Moving loose files into the Desktop folder.')
    onChime(440, 554, 659)
    timer = setTimeout(() => {
      desktop.classList.add('tidied')
      onSpeak('All clean!')
      announce('Desktop tidied.')
    }, 700)
  }

  function runMusic() {
    onPose('dance')
    onSpeak('Ember lo-fi!')
    desktop.classList.add('music-open')
    announce('Playing Ember lo-fi playlist.')
    onChime(523, 659, 784, 1046)
  }

  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      const task = btn.dataset.task
      if (active === task) {
        clearDemo()
        onSpeak('Cancelled.')
        onPose('work')
        return
      }
      clearDemo()
      active = task
      btn.setAttribute('aria-pressed', 'true')
      if (task === 'chat') runChat()
      if (task === 'tidy') runTidy()
      if (task === 'music') runMusic()
    })
  })

  confirm.addEventListener('click', () => {
    confirm.hidden = true
    desktop.classList.add('chat-sent')
    compose.textContent = 'Message Aria'
    onChime(587, 784)
    onSpeak('Sent!')
    onPose('happy')
    announce('Message sent to Aria.')
  })

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && active) {
      clearDemo()
      onSpeak('Stopped!')
      onPose('work')
      announce('Demo stopped.')
    }
  })

  return { clear: clearDemo }
}
