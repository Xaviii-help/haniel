export type CoreState = 'idle' | 'listening' | 'thinking' | 'processing' | 'responding' | 'speaking'

export interface StateParams {
  /** overall activity 0..1: brightness, particle speed, ember rate */
  energy: number
  /** how tightly energy gathers at the core 0..1 */
  concentration: number
  /** multiplier for ring rotation speed */
  ringSpeed: number
  /** label shown in the HUD */
  label: string
  /** sound engine intensity 0..1 */
  sound: number
}

export const STATE_PARAMS: Record<CoreState, StateParams> = {
  idle: { energy: 0.3, concentration: 0.1, ringSpeed: 1, label: 'IDLE', sound: 0 },
  listening: { energy: 0.42, concentration: 0.15, ringSpeed: 0.8, label: 'LISTENING', sound: 0 },
  thinking: { energy: 0.75, concentration: 0.35, ringSpeed: 2.2, label: 'THINKING', sound: 0.6 },
  processing: { energy: 1, concentration: 1, ringSpeed: 3, label: 'PROCESSING', sound: 1 },
  responding: { energy: 0.5, concentration: 0.2, ringSpeed: 1.3, label: 'RESPONDING', sound: 0.2 },
  speaking: { energy: 0.55, concentration: 0.1, ringSpeed: 1.2, label: 'SPEAKING', sound: 0 },
}

/** Ease `current` toward `target`; `rate` is roughly how many times per second it closes the gap. */
export function approach(current: number, target: number, dt: number, rate: number): number {
  const k = Math.min(1, dt * rate)
  return current + (target - current) * k
}
