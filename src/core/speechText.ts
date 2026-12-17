const MAX_CHUNK = 260
const ENDS = /[.!?:;,)]$/

/** Turn a Markdown answer into plain sentences worth saying out loud. */
export function toSpeakable(markdown: string): string {
  let s = markdown.replace(/\r/g, '')
  s = s.replace(/```[\s\S]*?(```|$)/g, '\n(code shown on screen.)\n')
  // a run of table lines becomes one mention
  s = s.replace(/(^\|.*\|[ \t]*$\n?)+/gm, '(table shown on screen.)\n')
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  s = s.replace(/`([^`]+)`/g, '$1')
  s = s.replace(/https?:\/\/\S+/g, 'a link')
  // in capitals the voice spells the name out letter by letter
  s = s.replace(/\bHANIEL\b/g, 'Haniel')

  const lines = s
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*([-*+]|\d+[.)])\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(/(\*{1,3}|_{1,3})(\S(?:.*?\S)?)\1/g, '$2')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .map((line) => (ENDS.test(line) ? line : `${line}.`))
  return lines.join(' ')
}

function hardSplit(sentence: string, out: string[]) {
  let s = sentence
  while (s.length > MAX_CHUNK) {
    let cut = s.lastIndexOf(', ', MAX_CHUNK)
    cut = cut > MAX_CHUNK / 2 ? cut + 1 : s.lastIndexOf(' ', MAX_CHUNK)
    if (cut <= 0) cut = MAX_CHUNK
    out.push(s.slice(0, cut).trim())
    s = s.slice(cut).trim()
  }
  if (s) out.push(s)
}

/** Split text into chunks for speech: a short first one so HANIEL starts talking quickly. */
export function splitSentences(text: string): string[] {
  const sentences = (text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? []).map((x) => x.trim()).filter(Boolean)
  const chunks: string[] = []
  for (const sentence of sentences) {
    const last = chunks.length > 1 ? chunks[chunks.length - 1] : null
    if (last !== null && last.length + 1 + sentence.length <= MAX_CHUNK) {
      chunks[chunks.length - 1] = `${last} ${sentence}`
    } else if (chunks.length === 1 && sentence.length <= MAX_CHUNK) {
      chunks.push(sentence)
    } else {
      hardSplit(sentence, chunks)
    }
  }
  return chunks
}
