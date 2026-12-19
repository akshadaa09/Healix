import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const tag = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0)
  return Buffer.concat([len, tag, data, crc])
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1)
    raw[rowStart] = 0
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const idat = zlib.deflateSync(raw, { level: 9 })
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

function blendPixel(buf, idx, r, g, b, alpha) {
  const a = Math.max(0, Math.min(1, alpha))
  const inv = 1 - a
  buf[idx] = Math.round(buf[idx] * inv + r * a)
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * a)
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * a)
  buf[idx + 3] = 255
}

// Distance from point (px,py) to cubic bezier sampled into segments
function minBezierDist(px, py, pts) {
  let minD2 = Infinity
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[i + 1]
    const dx = x2 - x1
    const dy = y2 - y1
    const len2 = dx * dx + dy * dy || 1
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2))
    const cx = x1 + t * dx
    const cy = y1 + t * dy
    const d2 = (px - cx) ** 2 + (py - cy) ** 2
    if (d2 < minD2) minD2 = d2
  }
  return Math.sqrt(minD2)
}

function sampleCubic(p0, p1, p2, p3, steps = 48) {
  const out = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    const x = u ** 3 * p0[0] + 3 * u ** 2 * t * p1[0] + 3 * u * t ** 2 * p2[0] + t ** 3 * p3[0]
    const y = u ** 3 * p0[1] + 3 * u ** 2 * t * p1[1] + 3 * u * t ** 2 * p2[1] + t ** 3 * p3[1]
    out.push([x, y])
  }
  return out
}

function renderHealixEmblem({ width, height, bg, transparentBg = false, circleBg = true, badgeRatio = 0.78 }) {
  const buf = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4
    buf[idx] = bg[0]
    buf[idx + 1] = bg[1]
    buf[idx + 2] = bg[2]
    buf[idx + 3] = transparentBg ? 0 : 255
  }

  const cx = width / 2
  const cy = height / 2
  const baseDim = Math.min(width, height)
  const radius = (baseDim * badgeRatio) / 2
  const scale = (radius * 2) / 32

  const mapPt = ([x, y]) => [cx + (x - 16) * scale, cy + (y - 16) * scale]
  const strand1A = sampleCubic(mapPt([11, 8.5]), mapPt([11, 13.5]), mapPt([21, 13.5]), mapPt([21, 16]))
  const strand1B = sampleCubic(mapPt([21, 16]), mapPt([21, 18.5]), mapPt([11, 18.5]), mapPt([11, 23.5]))
  const strand2A = sampleCubic(mapPt([21, 8.5]), mapPt([21, 13.5]), mapPt([11, 13.5]), mapPt([11, 16]))
  const strand2B = sampleCubic(mapPt([11, 16]), mapPt([11, 18.5]), mapPt([21, 18.5]), mapPt([21, 23.5]))
  const strokeR = 1.05 * scale
  const dotR = 2.1 * scale

  const FOREST = [37, 76, 59]
  const IVORY = [250, 249, 246]
  const CORAL = [216, 161, 138]

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x + 0.5
      const py = y + 0.5
      const idx = (y * width + x) * 4
      const distCenter = Math.hypot(px - cx, py - cy)

      if (circleBg) {
        const edge = radius - distCenter
        if (edge > -1) {
          const alpha = Math.max(0, Math.min(1, edge + 0.5))
          if (transparentBg) {
            buf[idx] = FOREST[0]
            buf[idx + 1] = FOREST[1]
            buf[idx + 2] = FOREST[2]
            buf[idx + 3] = Math.round(alpha * 255)
          } else {
            blendPixel(buf, idx, FOREST[0], FOREST[1], FOREST[2], alpha)
          }
        } else if (transparentBg) {
          continue
        }
      }

      if (!circleBg || distCenter <= radius + 1) {
        const dStrand = Math.min(
          minBezierDist(px, py, strand1A),
          minBezierDist(px, py, strand1B),
          minBezierDist(px, py, strand2A),
          minBezierDist(px, py, strand2B),
        )
        const strandEdge = strokeR - dStrand
        if (strandEdge > -0.8) {
          const a = Math.max(0, Math.min(1, strandEdge + 0.5))
          if (transparentBg && !circleBg) {
            buf[idx] = IVORY[0]
            buf[idx + 1] = IVORY[1]
            buf[idx + 2] = IVORY[2]
            buf[idx + 3] = Math.round(a * 255)
          } else {
            blendPixel(buf, idx, IVORY[0], IVORY[1], IVORY[2], a)
          }
        }

        const dotEdge = dotR - distCenter
        if (dotEdge > -0.8) {
          const a = Math.max(0, Math.min(1, dotEdge + 0.5))
          if (transparentBg && !circleBg) {
            buf[idx] = CORAL[0]
            buf[idx + 1] = CORAL[1]
            buf[idx + 2] = CORAL[2]
            buf[idx + 3] = Math.round(a * 255)
          } else {
            blendPixel(buf, idx, CORAL[0], CORAL[1], CORAL[2], a)
          }
        }
      }
    }
  }

  return encodePng(width, height, buf)
}

const resDir = path.resolve(process.cwd(), 'android/app/src/main/res')
const FOREST = [37, 76, 59]
const IVORY = [250, 249, 246]

const densities = [
  { folder: 'mipmap-mdpi', icon: 48, fg: 108 },
  { folder: 'mipmap-hdpi', icon: 72, fg: 162 },
  { folder: 'mipmap-xhdpi', icon: 96, fg: 216 },
  { folder: 'mipmap-xxhdpi', icon: 144, fg: 324 },
  { folder: 'mipmap-xxxhdpi', icon: 192, fg: 432 },
]

for (const d of densities) {
  const dir = path.join(resDir, d.folder)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), renderHealixEmblem({ width: d.icon, height: d.icon, bg: FOREST, circleBg: true, badgeRatio: 0.92 }))
  fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), renderHealixEmblem({ width: d.icon, height: d.icon, bg: IVORY, transparentBg: true, circleBg: true, badgeRatio: 0.94 }))
  fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), renderHealixEmblem({ width: d.fg, height: d.fg, bg: FOREST, transparentBg: true, circleBg: false, badgeRatio: 0.62 }))
}

const splashes = [
  { folder: 'drawable', w: 480, h: 320 },
  { folder: 'drawable-port-mdpi', w: 320, h: 480 },
  { folder: 'drawable-port-hdpi', w: 480, h: 800 },
  { folder: 'drawable-port-xhdpi', w: 720, h: 1280 },
  { folder: 'drawable-port-xxhdpi', w: 960, h: 1600 },
  { folder: 'drawable-port-xxxhdpi', w: 1280, h: 1920 },
  { folder: 'drawable-land-mdpi', w: 480, h: 320 },
  { folder: 'drawable-land-hdpi', w: 800, h: 480 },
  { folder: 'drawable-land-xhdpi', w: 1280, h: 720 },
  { folder: 'drawable-land-xxhdpi', w: 1600, h: 960 },
  { folder: 'drawable-land-xxxhdpi', w: 1920, h: 1280 },
]

for (const s of splashes) {
  const dir = path.join(resDir, s.folder)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'splash.png'),
    renderHealixEmblem({ width: s.w, height: s.h, bg: IVORY, circleBg: true, badgeRatio: 0.28 }),
  )
}

console.log('Generated HEALIX Android mipmap icons and splash PNGs.')
