// A small glowing gold orb, drawn in code so the app needs no image files.
import { deflateSync } from 'node:zlib'

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

export type TrayLook = 'idle' | 'busy' | 'listening'

/** What the tray shows for a state the page reports; null for anything it doesn't know. */
/** `awake`: keep the window un-throttled, since a throttled hidden window records nothing. */
export function trayLook(state: unknown): { look: TrayLook; tip: string; awake: boolean } | null {
  switch (state) {
    case 'listening': return { look: 'listening', tip: 'HANIEL · listening', awake: true }
    case 'thinking': return { look: 'busy', tip: 'HANIEL · thinking', awake: true }
    case 'processing': return { look: 'busy', tip: 'HANIEL · working', awake: true }
    case 'speaking': return { look: 'busy', tip: 'HANIEL · speaking', awake: true }
    case 'idle': case 'responding': return { look: 'idle', tip: 'HANIEL', awake: false }
    default: return null
  }
}

/**
 * PNG (RGBA) of a gold orb: white-hot centre, amber body, soft glow, thin ring, transparent outside.
 * "busy" glows brighter; "listening" adds a red recording dot in the lower-right corner.
 */
export function orbPng(size: number, look: TrayLook = 'idle'): Buffer {
  const dotX = size * 0.78, dotY = size * 0.78, dotR = size * 0.2
  const rows: Buffer[] = []
  const c = (size - 1) / 2
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4) // filter byte 0 = none
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c) / (size / 2) // 0 centre … 1 edge
      let r = 0, g = 0, b = 0, a = 0
      if (d < 0.62) {
        const t = d / 0.62
        r = 255; g = Math.round(244 - 90 * t); b = Math.round(214 - 190 * t); a = 255
      } else if (d < 1) {
        const glow = Math.pow(1 - (d - 0.62) / 0.38, 2)
        r = 255; g = 170; b = 40; a = Math.round(200 * glow)
        if (Math.abs(d - 0.84) < 0.05) { g = 205; b = 90; a = Math.max(a, 220) } // thin ring
        if (look === 'busy') a = Math.min(255, Math.round(a * 1.6 + 30))
      }
      if (look === 'listening') {
        const dd = Math.hypot(x - dotX, y - dotY)
        if (dd <= dotR) { r = 235; g = 40; b = 40; a = 255 }
        else if (dd <= dotR + 1.2) { r = 20; g = 0; b = 0; a = 255 } // dark rim so it reads on any taskbar
      }
      row.set([r, g, b, a], 1 + x * 4)
    }
    rows.push(row)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Windows .ico holding one PNG orb (Windows Vista and later read PNG inside .ico). */
export function orbIco(size: number): Buffer {
  const png = orbPng(size)
  const head = Buffer.alloc(22)
  head.writeUInt16LE(0, 0) // reserved
  head.writeUInt16LE(1, 2) // icon
  head.writeUInt16LE(1, 4) // one image
  head[6] = size >= 256 ? 0 : size // width (0 means 256)
  head[7] = size >= 256 ? 0 : size // height
  head[8] = 0 // no palette
  head[9] = 0 // reserved
  head.writeUInt16LE(1, 10) // colour planes
  head.writeUInt16LE(32, 12) // bits per pixel
  head.writeUInt32LE(png.length, 14)
  head.writeUInt32LE(22, 18) // image data starts right after this header
  return Buffer.concat([head, png])
}
