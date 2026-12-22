// The floating core's page: draws what the app tells it, and reports drags and clicks. No AI in here.
import './overlay.css'
import { bubbleText } from './bubble'
import { MiniOrb, type OrbState } from './orb'

interface View { state: OrbState; bubble: { kind: 'heard' | 'answer' | 'notice' | 'error'; text: string } | null; screen?: boolean; agents?: string[] }
interface OverlayBridge {
  onView: (cb: (v: View) => void) => void
  onLevel: (cb: (v: number) => void) => void
  onLayout: (cb: (l: { h: string; v: string }) => void) => void
  onRun: (cb: (on: boolean) => void) => void
  ready: () => void
  dragStart: () => void
  dragEnd: () => void
}
const bridge = (window as unknown as { hanielCore?: OverlayBridge }).hanielCore
const $ = (id: string) => document.getElementById(id)!
const orb = new MiniOrb($('c') as HTMLCanvasElement)
const LABELS: Record<OrbState, string> = {
  idle: '', listening: 'LISTENING', thinking: 'THINKING', processing: 'WORKING', responding: '', speaking: 'SPEAKING', error: '! PROBLEM',
}
const KIND = { heard: '《 You said 》', answer: '《 Answer 》', notice: '《 Notice 》', error: '《 Warning 》' }

bridge?.onView((v) => {
  orb.setState(v.state)
  $('label').textContent = LABELS[v.state] ?? ''
  orb.setAgents(v.agents ?? [])
  $('eye').hidden = !v.screen
  $('label').className = v.state === 'listening' ? 'mic' : v.state === 'error' ? 'error' : ''
  $('bubble').hidden = !v.bubble
  if (!v.bubble) return
  $('bubble').className = v.bubble.kind
  $('kind').textContent = KIND[v.bubble.kind]
  $('text').textContent = bubbleText(v.bubble.text)
})
bridge?.onLevel((v) => orb.setLevel(v))
bridge?.onLayout((l) => { document.body.dataset.h = l.h; document.body.dataset.v = l.v })
bridge?.onRun((on) => orb.run(on))

$('orb').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  $('orb').setPointerCapture(e.pointerId)
  bridge?.dragStart()
})
for (const ev of ['pointerup', 'pointercancel'] as const) $('orb').addEventListener(ev, () => bridge?.dragEnd())
bridge?.ready()
