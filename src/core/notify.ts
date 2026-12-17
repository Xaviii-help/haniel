export type NoticeKind = 'Notice' | 'Answer' | 'Warning'

const MAX = 4

/** Great Sage style message at the top of the screen; fades out on its own. */
export function notify(kind: NoticeKind, text: string, ms = 4200): void {
  const host = document.getElementById('notices')
  if (!host) return
  const el = document.createElement('div')
  el.className = 'notice'
  const k = document.createElement('span')
  k.className = 'kind'
  k.textContent = `《${kind}》`
  el.append(k, document.createTextNode(text))
  host.append(el)
  while (host.children.length > MAX) host.firstElementChild?.remove()
  setTimeout(() => {
    el.classList.add('out')
    setTimeout(() => el.remove(), 650)
  }, ms)
}
