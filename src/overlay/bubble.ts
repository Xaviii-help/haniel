/** Answer text for the small bubble: plain, and short enough to read at a glance. */
export function bubbleText(raw: string, max = 260): string {
  const t = raw
    .replace(/```[\s\S]*?(```|$)/g, ' [code: see the main interface] ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`|^#{1,6}\s+/gm, '')
    .replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40)).trimEnd() + '…'
}
