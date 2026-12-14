import sharp from 'sharp'
import { ANIMATIONS, type AnimName, type SpriteManifest, type Personality } from '../../shared/types'
import { POSES } from './prompts'

/**
 * Turns raw model output (1024px "pixel art" with imperfect grids) into clean, consistent sprite frames:
 * background removal -> frame detection -> shared scale -> downscale -> shared palette -> baseline align.
 */

/** Height in sprite pixels of the standing base pose. Every pose is scaled relative to this. */
export const BASE_SPRITE_HEIGHT = 44
export const PALETTE_SIZE = 24
const ALPHA_CUT = 128

export interface RGBAImage {
  w: number
  h: number
  data: Buffer // RGBA, 4 bytes per pixel
}

export interface BBox {
  x: number
  y: number
  w: number
  h: number
}

export type Palette = [number, number, number][]

export async function decode(png: Buffer): Promise<RGBAImage> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { w: info.width, h: info.height, data }
}

export async function encode(img: RGBAImage): Promise<Buffer> {
  return sharp(img.data, { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer()
}

// -------------------------------------------------------------------------------------------
// Background removal (only needed when the model ignored background:"transparent")
// -------------------------------------------------------------------------------------------

export function removeBackground(img: RGBAImage, tolerance = 40): RGBAImage {
  const { w, h, data } = img
  const border: number[] = []
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x)
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1)
  const opaqueBorder = border.filter((i) => data[i * 4 + 3] >= ALPHA_CUT)
  if (opaqueBorder.length < border.length * 0.5) return img // already transparent

  // Background colour = median of opaque border pixels per channel.
  const med = [0, 1, 2].map((c) => {
    const v = opaqueBorder.map((i) => data[i * 4 + c]).sort((a, b) => a - b)
    return v[v.length >> 1]
  })
  const out = Buffer.from(data)
  const seen = new Uint8Array(w * h)
  const stack = opaqueBorder.slice()
  const near = (i: number) =>
    Math.abs(out[i * 4] - med[0]) + Math.abs(out[i * 4 + 1] - med[1]) + Math.abs(out[i * 4 + 2] - med[2]) <=
    tolerance * 3
  while (stack.length) {
    const i = stack.pop()!
    if (seen[i]) continue
    seen[i] = 1
    if (out[i * 4 + 3] >= ALPHA_CUT && !near(i)) continue
    out[i * 4 + 3] = 0
    const x = i % w
    const y = (i / w) | 0
    if (x > 0) stack.push(i - 1)
    if (x < w - 1) stack.push(i + 1)
    if (y > 0) stack.push(i - w)
    if (y < h - 1) stack.push(i + w)
  }
  return { w, h, data: out }
}

// -------------------------------------------------------------------------------------------
// Frame detection via connected components
// -------------------------------------------------------------------------------------------

interface Component {
  label: number
  area: number
  box: BBox
  cx: number
  cy: number
}

function labelComponents(img: RGBAImage): { labels: Int32Array; comps: Component[] } {
  const { w, h, data } = img
  const labels = new Int32Array(w * h).fill(-1)
  const comps: Component[] = []
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (labels[start] !== -1 || data[start * 4 + 3] < ALPHA_CUT) continue
    const label = comps.length
    let area = 0, minX = w, minY = h, maxX = 0, maxY = 0, sx = 0, sy = 0
    stack.push(start)
    labels[start] = label
    while (stack.length) {
      const i = stack.pop()!
      const x = i % w
      const y = (i / w) | 0
      area++; sx += x; sy += y
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      // 8-connectivity keeps thin diagonal outlines together
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          const j = ny * w + nx
          if (labels[j] === -1 && data[j * 4 + 3] >= ALPHA_CUT) {
            labels[j] = label
            stack.push(j)
          }
        }
      }
    }
    comps.push({ label, area, box: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }, cx: sx / area, cy: sy / area })
  }
  return { labels, comps }
}

export interface DetectedFrame {
  box: BBox
  /** Component labels belonging to this frame. */
  labels: Set<number>
}

/**
 * Finds the character(s) in an image. mode "single" returns 1 frame (everything significant);
 * mode "grid4" assigns components to the 4 quadrants of a 2x2 grid by centroid.
 */
export function detectFrames(img: RGBAImage, mode: 'single' | 'grid4'): { frames: (DetectedFrame | null)[]; labels: Int32Array } {
  const { labels, comps } = labelComponents(img)
  const minArea = img.w * img.h * 0.0004
  const big = comps.filter((c) => c.area >= minArea)
  const groups: Component[][] = mode === 'single' ? [[]] : [[], [], [], []]
  for (const c of big) {
    const q = mode === 'single' ? 0 : (c.cy < img.h / 2 ? 0 : 2) + (c.cx < img.w / 2 ? 0 : 1)
    groups[q].push(c)
  }
  const frames = groups.map((g) => {
    if (!g.length) return null
    const x1 = Math.min(...g.map((c) => c.box.x))
    const y1 = Math.min(...g.map((c) => c.box.y))
    const x2 = Math.max(...g.map((c) => c.box.x + c.box.w))
    const y2 = Math.max(...g.map((c) => c.box.y + c.box.h))
    return { box: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, labels: new Set(g.map((c) => c.label)) }
  })
  return { frames, labels }
}

function cropFrame(img: RGBAImage, f: DetectedFrame, labels: Int32Array): RGBAImage {
  const { box } = f
  const out = Buffer.alloc(box.w * box.h * 4)
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      const si = (box.y + y) * img.w + box.x + x
      const lab = labels[si]
      // Keep pixels of this frame's components, plus semi-transparent edge pixels (label -1).
      if (lab !== -1 && !f.labels.has(lab)) continue
      img.data.copy(out, (y * box.w + x) * 4, si * 4, si * 4 + 4)
    }
  }
  return { w: box.w, h: box.h, data: out }
}

// -------------------------------------------------------------------------------------------
// Scaling and palette
// -------------------------------------------------------------------------------------------

async function downscale(img: RGBAImage, scale: number): Promise<RGBAImage> {
  const w = Math.max(1, Math.round(img.w * scale))
  const h = Math.max(1, Math.round(img.h * scale))
  const { data, info } = await sharp(img.data, { raw: { width: img.w, height: img.h, channels: 4 } })
    .resize(w, h, { kernel: 'mitchell', fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true })
  // Hard alpha: pixel art has no partial transparency.
  for (let i = 3; i < data.length; i += 4) data[i] = data[i] >= ALPHA_CUT ? 255 : 0
  return trim({ w: info.width, h: info.height, data })
}

/** Crop away fully transparent rows/columns. */
export function trim(img: RGBAImage): RGBAImage {
  let x1 = img.w, y1 = img.h, x2 = -1, y2 = -1
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++)
      if (img.data[(y * img.w + x) * 4 + 3]) {
        if (x < x1) x1 = x
        if (x > x2) x2 = x
        if (y < y1) y1 = y
        if (y > y2) y2 = y
      }
  if (x2 < 0) return { w: 1, h: 1, data: Buffer.alloc(4) }
  const w = x2 - x1 + 1
  const h = y2 - y1 + 1
  const out = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) img.data.copy(out, y * w * 4, ((y + y1) * img.w + x1) * 4, ((y + y1) * img.w + x2 + 1) * 4)
  return { w, h, data: out }
}

/** Median-cut palette from all opaque pixels. */
export function medianCut(img: RGBAImage, k = PALETTE_SIZE): Palette {
  const px: [number, number, number][] = []
  for (let i = 0; i < img.data.length; i += 4)
    if (img.data[i + 3]) px.push([img.data[i], img.data[i + 1], img.data[i + 2]])
  if (!px.length) return [[0, 0, 0]]
  let boxes = [px]
  while (boxes.length < k) {
    // split the box with the widest channel range
    let best = -1, bestRange = 0, bestCh = 0
    boxes.forEach((b, bi) => {
      if (b.length < 2) return
      for (let c = 0; c < 3; c++) {
        let lo = 255, hi = 0
        for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c] }
        if (hi - lo > bestRange) { bestRange = hi - lo; best = bi; bestCh = c }
      }
    })
    if (best < 0 || bestRange < 6) break
    const b = boxes[best].sort((p, q) => p[bestCh] - q[bestCh])
    const mid = b.length >> 1
    boxes = [...boxes.slice(0, best), b.slice(0, mid), b.slice(mid), ...boxes.slice(best + 1)]
  }
  return boxes.map((b) => {
    const s = [0, 0, 0]
    for (const p of b) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2] }
    return [Math.round(s[0] / b.length), Math.round(s[1] / b.length), Math.round(s[2] / b.length)]
  })
}

export function quantize(img: RGBAImage, palette: Palette): RGBAImage {
  const out = Buffer.from(img.data)
  const cache = new Map<number, number>()
  for (let i = 0; i < out.length; i += 4) {
    if (!out[i + 3]) continue
    const key = (out[i] << 16) | (out[i + 1] << 8) | out[i + 2]
    let pi = cache.get(key)
    if (pi === undefined) {
      let bd = Infinity
      pi = 0
      for (let j = 0; j < palette.length; j++) {
        const [r, g, b] = palette[j]
        const d = 2 * (out[i] - r) ** 2 + 4 * (out[i + 1] - g) ** 2 + 3 * (out[i + 2] - b) ** 2
        if (d < bd) { bd = d; pi = j }
      }
      cache.set(key, pi)
    }
    ;[out[i], out[i + 1], out[i + 2]] = palette[pi]
  }
  return { w: img.w, h: img.h, data: out }
}

// -------------------------------------------------------------------------------------------
// High-level steps
// -------------------------------------------------------------------------------------------

export interface BaseResult {
  palette: Palette
  sprite: RGBAImage
}

/** Process the approved base sprite: gives the shared palette and a small preview sprite. */
export async function processBase(png: Buffer): Promise<BaseResult> {
  const img = removeBackground(await decode(png))
  const { frames, labels } = detectFrames(img, 'single')
  const f = frames[0]
  if (!f) throw new Error('No character found in the base sprite')
  const crop = cropFrame(img, f, labels)
  const small = await downscale(crop, BASE_SPRITE_HEIGHT / crop.h)
  const palette = medianCut(small)
  return { palette, sprite: quantize(small, palette) }
}

export interface PoseFrames {
  frames: RGBAImage[]
  problems: string[]
}

/** Process one 2x2 pose sheet into 4 clean frames on the shared palette and scale. */
export async function processPoseSheet(png: Buffer, pose: AnimName, palette: Palette): Promise<PoseFrames> {
  const img = removeBackground(await decode(png))
  const { frames, labels } = detectFrames(img, 'grid4')
  const problems: string[] = []
  const found = frames.filter((f): f is DetectedFrame => !!f)
  if (found.length < 4) problems.push(`found ${found.length}/4 frames`)
  if (!found.length) return { frames: [], problems }

  const opaque = countOpaque(img) / (img.w * img.h)
  if (opaque > 0.6) problems.push('background was not removed cleanly')

  const tallest = Math.max(...found.map((f) => f.box.h))
  const scale = (POSES[pose].heightRatio * BASE_SPRITE_HEIGHT) / tallest
  const areas = found.map((f) => f.box.w * f.box.h)
  if (Math.min(...areas) < Math.max(...areas) * 0.25) problems.push('frame sizes are inconsistent')

  const out: RGBAImage[] = []
  for (const f of frames) {
    // A missing frame is filled by repeating the previous one so the animation still plays.
    if (!f) { if (out.length) out.push(out[out.length - 1]); continue }
    out.push(quantize(await downscale(cropFrame(img, f, labels), scale), palette))
  }
  while (out.length < 4) out.push(out[0])
  return { frames: out, problems }
}

function countOpaque(img: RGBAImage): number {
  let n = 0
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] >= ALPHA_CUT) n++
  return n
}

/** Lay out frames bottom-aligned and centred into a sheet: one row per animation. */
export function layoutSheet(rows: RGBAImage[][], cellPad = 2): { sheet: RGBAImage; cell: { w: number; h: number } } {
  const all = rows.flat()
  const cw = Math.max(...all.map((f) => f.w)) + cellPad * 2
  const ch = Math.max(...all.map((f) => f.h)) + cellPad
  const cols = Math.max(...rows.map((r) => r.length))
  const W = cw * cols
  const H = ch * rows.length
  const data = Buffer.alloc(W * H * 4)
  rows.forEach((row, r) =>
    row.forEach((f, c) => {
      const ox = c * cw + Math.floor((cw - f.w) / 2)
      const oy = r * ch + (ch - f.h) // feet on the bottom edge of the cell
      for (let y = 0; y < f.h; y++) f.data.copy(data, ((oy + y) * W + ox) * 4, y * f.w * 4, (y + 1) * f.w * 4)
    })
  )
  return { sheet: { w: W, h: H, data }, cell: { w: cw, h: ch } }
}

export async function assembleSheet(
  poses: Record<AnimName, RGBAImage[]>,
  meta: { name: string; species: string; personality: Personality }
): Promise<{ png: Buffer; manifest: SpriteManifest }> {
  const { sheet, cell } = layoutSheet(ANIMATIONS.map((a) => poses[a]))
  const animations = Object.fromEntries(
    ANIMATIONS.map((a, row) => [a, { row, frames: poses[a].length, fps: POSES[a].fps, loop: POSES[a].loop }])
  ) as SpriteManifest['animations']
  return {
    png: await encode(sheet),
    manifest: {
      version: 1,
      ...meta,
      sheet: 'sheet.png',
      cell,
      anchor: { x: Math.floor(cell.w / 2), y: cell.h },
      animations
    }
  }
}

/** Single-row strip used for previews in the creator. */
export async function stripPng(frames: RGBAImage[]): Promise<{ png: Buffer; cell: { w: number; h: number } }> {
  const { sheet, cell } = layoutSheet([frames])
  return { png: await encode(sheet), cell }
}
