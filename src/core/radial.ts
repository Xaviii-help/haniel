import { SKILLS, type Skill } from './skills'

const STATUS_LABEL: Record<Skill['status'], string> = { equipped: 'EQUIPPED', available: 'AVAILABLE', sealed: 'SEALED' }

export interface RadialMenu {
  open(cx: number, cy: number, R: number): void
  close(): void
  readonly isOpen: boolean
}

/** Holographic radial menu of skills around the core. Buttons are real, focusable elements. */
export function createRadial(host: HTMLElement, onSelect: (s: Skill) => void, onHover: () => void): RadialMenu {
  let open = false

  const close = () => {
    open = false
    host.hidden = true
    host.replaceChildren()
  }

  const show = (cx: number, cy: number, R: number) => {
    open = true
    host.hidden = false
    host.replaceChildren()
    const radius = R * 1.25

    for (const [i, scale] of [[0, 1.05], [1, 1.45]] as const) {
      const ring = document.createElement('div')
      ring.className = 'radial-ring'
      const d = radius * 2 * scale - (i ? 0 : 40)
      Object.assign(ring.style, { width: `${d}px`, height: `${d}px`, left: `${cx - d / 2}px`, top: `${cy - d / 2}px`, animationDelay: `${i * 80}ms` })
      host.append(ring)
    }

    const center = document.createElement('div')
    center.className = 'radial-center'
    center.style.left = `${cx}px`
    center.style.top = `${cy - 62}px`
    const describe = (s: Skill | null) => {
      center.replaceChildren()
      const t = document.createElement('div')
      t.className = 't'
      t.textContent = s ? `${s.jp} (${s.name})` : '《 SKILL 》'
      const d = document.createElement('div')
      d.textContent = s ? s.description : 'Choose a skill to activate.'
      const st = document.createElement('div')
      st.className = 'st'
      st.textContent = s ? STATUS_LABEL[s.status] : 'ESC TO CLOSE'
      center.append(t, d, st)
    }
    describe(null)
    host.append(center)

    SKILLS.forEach((s, i) => {
      const ang = (i / SKILLS.length) * Math.PI * 2 // 0 = top, clockwise
      const b = document.createElement('button')
      b.type = 'button'
      b.className = `radial-skill ${s.status}`
      b.style.left = `${cx + Math.sin(ang) * radius}px`
      b.style.top = `${cy - Math.cos(ang) * radius}px`
      b.style.animationDelay = `${60 + i * 45}ms`
      b.setAttribute('aria-label', `${s.name}: ${s.description} (${STATUS_LABEL[s.status].toLowerCase()})`)
      const sym = document.createElement('span')
      sym.className = 'sym'
      sym.textContent = s.symbol
      const nm = document.createElement('span')
      nm.className = 'nm'
      nm.textContent = s.name
      b.append(sym, nm)
      b.addEventListener('mouseenter', () => { describe(s); onHover() })
      b.addEventListener('focus', () => describe(s))
      b.addEventListener('mouseleave', () => describe(null))
      b.addEventListener('click', () => {
        host.querySelectorAll('.radial-skill').forEach((x) => x.classList.remove('chosen'))
        b.classList.add('chosen')
        onSelect(s)
      })
      host.append(b)
    })
    ;(host.querySelector('.radial-skill') as HTMLButtonElement | null)?.focus({ preventScroll: true })
  }

  // clicking empty space closes the menu
  host.addEventListener('click', (e) => { if (e.target === host) close() })

  return {
    open: show,
    close,
    get isOpen() { return open },
  }
}
