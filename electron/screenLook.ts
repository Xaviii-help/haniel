// One still picture of the screen, taken only on request. It is kept in memory and never saved.
import { desktopCapturer, screen, type BrowserWindow } from 'electron'

const MAX_SIDE = 1920

export function fitSize(width: number, height: number): { width: number; height: number } {
  const k = Math.min(1, MAX_SIDE / Math.max(width, height))
  return { width: Math.round(width * k), height: Math.round(height * k) }
}

/** True when practically every pixel is black: the program on screen does not allow being captured. */
export function looksBlank(bgra: Uint8Array): boolean {
  let lit = 0, seen = 0
  for (let i = 0; i + 2 < bgra.length; i += 4 * 37) {
    seen++
    if (bgra[i] > 12 || bgra[i + 1] > 12 || bgra[i + 2] > 12) lit++
  }
  return seen === 0 || lit / seen < 0.002
}

export type Look = { ok: true; image: string } | { ok: false; why: string }

/** Captures the screen the mouse is on, without HANIEL's own windows in the picture. */
export async function lookAtScreen(own: (BrowserWindow | null)[]): Promise<Look> {
  const windows = own.filter((w): w is BrowserWindow => !!w && !w.isDestroyed() && w.isVisible())
  try {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    for (const w of windows) w.setContentProtection(true)
    if (windows.length) await new Promise((r) => setTimeout(r, 120)) // let Windows redraw without them
    const px = display.scaleFactor
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: fitSize(display.size.width * px, display.size.height * px) })
    const mine = sources.find((s) => s.display_id === String(display.id)) ?? (sources.length === 1 ? sources[0] : undefined)
    if (!mine || mine.thumbnail.isEmpty()) return { ok: false, why: 'I could not capture the screen.' }
    if (looksBlank(mine.thumbnail.toBitmap())) return { ok: false, why: 'The screen came out black. This program does not allow capturing; borderless windowed mode may help.' }
    return { ok: true, image: mine.thumbnail.toJPEG(85).toString('base64') }
  } catch {
    return { ok: false, why: 'I could not capture the screen.' }
  } finally {
    for (const w of windows) if (!w.isDestroyed()) w.setContentProtection(false)
  }
}
