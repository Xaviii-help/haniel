/** Agent positions: a curve on each side of the core, clear of the chat below and the buttons above. */
export function placeAgents(count: number, cx: number, cy: number, R: number, width: number): { x: number; y: number }[] {
  const half = Math.ceil(count / 2)
  const side = Math.max(402, R * 1.5) // the chat reaches 350 px to each side
  const top = Math.max(215, cy - R * 0.72)
  const gap = Math.max(100, R * 0.6)
  return Array.from({ length: count }, (_, i) => {
    const left = i < half
    const row = left ? i : i - half
    const bulge = row === 1 ? 30 : 0
    const x = cx + (left ? -1 : 1) * (side + bulge)
    return { x: Math.min(width - 40, Math.max(40, x)), y: top + row * gap }
  })
}
