/**
 * Draws a procedural pixel-art orange cat for every animation so the overlay works before any AI generation.
 * Writes resources/placeholder/{sheet.png,manifest.json}, resources/tray.png and resources/icon.png.
 * Run: npm run placeholder
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { ANIMATIONS, type AnimName } from '../src/shared/types'
import { POSES } from '../src/main/pipeline/prompts'
import { assembleSheet, encode, type RGBAImage } from '../src/main/pipeline/postprocess'

const W = 44
const H = 34
type RGB = [number, number, number]
const FUR: RGB = [235, 150, 60]
const STRIPE: RGB = [200, 105, 35]
const BELLY: RGB = [255, 214, 160]
const OUTLINE: RGB = [90, 45, 20]
const EYE: RGB = [60, 160, 80]
const NOSE: RGB = [240, 120, 140]

class Canvas {
  px: (RGB | null)[] = Array(W * H).fill(null)
  set(x: number, y: number, c: RGB) {
    x = Math.round(x); y = Math.round(y)
    if (x >= 0 && y >= 0 && x < W && y < H) this.px[y * W + x] = c
  }
  get(x: number, y: number) {
    return x >= 0 && y >= 0 && x < W && y < H ? this.px[y * W + x] : null
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++)
        if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) this.set(x, y, c)
  }
  rect(x: number, y: number, w: number, h: number, c: RGB) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c)
  }
  /** Thick line used for legs and tail. */
  line(x1: number, y1: number, x2: number, y2: number, c: RGB, t = 1) {
    const n = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1)
    for (let i = 0; i <= n; i++) {
      const x = x1 + ((x2 - x1) * i) / n
      const y = y1 + ((y2 - y1) * i) / n
      this.rect(Math.round(x - t / 2), Math.round(y - t / 2), t, t, c)
    }
  }
  /** Adds a 1px outline around everything drawn so far. */
  outline() {
    const add: number[] = []
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (!this.get(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => this.get(x + dx, y + dy) && this.get(x + dx, y + dy) !== OUTLINE))
          add.push(y * W + x)
    for (const i of add) this.px[i] = OUTLINE
  }
  image(): RGBAImage {
    const data = Buffer.alloc(W * H * 4)
    this.px.forEach((c, i) => { if (c) { data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = 255 } })
    return { w: W, h: H, data }
  }
}

interface Pose {
  /** body centre, radii */
  body: [number, number, number, number]
  head: [number, number]
  /** leg segments [x1,y1,x2,y2] */
  legs: [number, number, number, number][]
  /** tail polyline */
  tail: [number, number][]
  eyesClosed?: boolean
  lookUp?: boolean
  paw?: [number, number]
}

const G = H - 2 // ground line

function head(c: Canvas, hx: number, hy: number, p: Pose) {
  c.ellipse(hx, hy, 6, 5, FUR)
  // ears
  c.line(hx - 4, hy - 4, hx - 3, hy - 8, FUR, 2)
  c.line(hx + 3, hy - 4, hx + 4, hy - 8, FUR, 2)
  c.ellipse(hx + 1, hy + 2, 3, 2, BELLY) // muzzle
}

function headDetails(c: Canvas, hx: number, hy: number, p: Pose) {
  const ey = p.lookUp ? hy - 2 : hy - 1
  if (p.eyesClosed) { c.set(hx + 1, ey, OUTLINE); c.set(hx + 2, ey, OUTLINE) }
  else { c.set(hx + 2, ey, EYE); c.set(hx + 2, ey - 1, EYE); c.set(hx + 3, ey, OUTLINE) }
  c.set(hx + 5, hy + 1, NOSE)
  c.set(hx - 1, hy - 4, STRIPE); c.set(hx, hy - 5, STRIPE)
}

function draw(p: Pose): RGBAImage {
  const c = new Canvas()
  for (let i = 0; i < p.tail.length - 1; i++) c.line(...p.tail[i], ...p.tail[i + 1], FUR, 2)
  for (const l of p.legs) c.line(l[0], l[1], l[2], l[3], FUR, 3)
  const [bx, by, rx, ry] = p.body
  c.ellipse(bx, by, rx, ry, FUR)
  c.ellipse(bx + 1, by + ry * 0.45, rx * 0.7, ry * 0.45, BELLY)
  for (let s = -1; s <= 1; s++) c.line(bx + s * 4, by - ry + 1, bx + s * 4 - 1, by - ry + 3, STRIPE)
  if (p.paw) c.line(p.head[0] - 2, p.head[1] + 6, ...p.paw, FUR, 3)
  head(c, ...p.head, p)
  c.outline()
  headDetails(c, ...p.head, p)
  return c.image()
}

const sin = (i: number, a: number) => Math.round(Math.sin((i / 4) * Math.PI * 2) * a)

function standing(i: number, stride: number, bob: number, opts: Partial<Pose> = {}): Pose {
  const by = G - 9 + (i % 2 ? -bob : 0)
  const s = sin(i, stride)
  return {
    body: [20, by, 11, 6],
    head: [33, by - 6],
    legs: [
      [13, by + 3, 13 - s, G], [27, by + 3, 27 + s, G],
      [15, by + 3, 15 + s, G], [29, by + 3, 29 - s, G]
    ],
    tail: [[9, by - 1], [5, by - 5], [5 + sin(i, 1), by - 11]],
    ...opts
  }
}

function sitting(i: number, opts: Partial<Pose> = {}): Pose {
  const tailTip = sin(i, 2)
  return {
    body: [21, G - 9, 7, 9],
    head: [25, G - 20],
    legs: [[24, G - 6, 25, G], [27, G - 6, 28, G], [16, G - 2, 21, G]],
    tail: [[15, G - 1], [10, G], [6, G - 2 + tailTip]],
    ...opts
  }
}

const frames: Record<AnimName, (i: number) => Pose> = {
  idle: (i) => standing(i, 0, 0, { eyesClosed: i === 3, tail: [[9, G - 10], [5, G - 14], [6 + sin(i, 1), G - 20]] }),
  walk: (i) => standing(i, 3, 1),
  run: (i) => {
    const p = standing(i, 6, 2)
    p.body = [20, G - 10 + (i % 2 ? -2 : 0), 13, 5]
    p.tail = [[7, p.body[1]], [2, p.body[1] - 2], [0, p.body[1] - 5]]
    return p
  },
  sit: (i) => sitting(i, { eyesClosed: i === 3 }),
  groom: (i) => sitting(i, { eyesClosed: i % 2 === 1, paw: [30, G - 18 + (i % 2 ? 1 : -1)], head: [25 - (i % 2), G - 20] }),
  stretch: (i) => {
    if (i === 0 || i === 3) return standing(0, 0, 0)
    return {
      body: [20, G - 7, 12, 5],
      head: [33, G - 6],
      legs: [[28, G - 4, 38, G], [26, G - 4, 36, G], [12, G - 9, 11, G], [15, G - 9, 14, G]],
      tail: [[9, G - 11], [7, G - 18], [9, G - 24]],
      eyesClosed: i === 2
    }
  },
  sleep: (i) => {
    const b = i === 0 ? 1 : i === 2 ? -1 : 0
    return {
      body: [21, G - 6, 13, 6 + b * 0.5],
      head: [31, G - 6],
      legs: [],
      tail: [[9, G - 3], [14, G], [24 + (i === 3 ? 2 : 0), G]],
      eyesClosed: true
    }
  },
  jump: (i) => {
    if (i === 0) { const p = standing(0, 0, 0); p.body = [20, G - 7, 11, 5]; p.head = [33, G - 11]; p.legs = p.legs.map(([a, , c]) => [a, G - 4, c, G]); return p }
    if (i === 1) return { body: [20, G - 12, 10, 6], head: [31, G - 20], legs: [[27, G - 10, 33, G - 15], [13, G - 9, 8, G - 2]], tail: [[10, G - 10], [4, G - 6], [0, G - 4]] }
    if (i === 2) return { body: [20, G - 12, 11, 6], head: [33, G - 17], legs: [[16, G - 8, 19, G - 6], [26, G - 8, 29, G - 6]], tail: [[9, G - 13], [4, G - 16], [2, G - 21]] }
    return { body: [20, G - 10, 10, 6], head: [32, G - 10], legs: [[27, G - 6, 31, G], [13, G - 13, 9, G - 17]], tail: [[10, G - 14], [5, G - 20], [3, G - 25]] }
  },
  pounce: (i) => {
    if (i < 2) {
      const p = standing(0, 0, 0)
      p.body = [19, G - 6, 11, 5]; p.head = [33, G - 7]
      p.legs = [[13, G - 3, 12, G], [27, G - 3, 30, G]]
      p.tail = [[8, G - 7], [3 + (i ? 2 : -1), G - 12], [2 + (i ? 3 : -1), G - 18]]
      return p
    }
    if (i === 2) return { body: [20, G - 12, 12, 5], head: [34, G - 15], legs: [[29, G - 10, 38, G - 10], [10, G - 10, 3, G - 9]], tail: [[8, G - 12], [3, G - 13], [0, G - 11]] }
    return { body: [20, G - 7, 12, 5], head: [33, G - 6], legs: [[30, G - 4, 37, G], [13, G - 4, 10, G]], tail: [[8, G - 9], [3, G - 14], [4, G - 20]] }
  },
  held: (i) => {
    const sw = i === 1 ? -2 : i === 2 ? 2 : 0
    return {
      body: [22, 17, 6, 9],
      head: [22, 5],
      legs: [[19, 13, 17 + sw, 18], [25, 13, 27 + sw, 18], [19, 24, 18 + sw, 31], [25, 24, 26 + sw, 31]],
      tail: [[22, 25], [22 + sw, 30], [23 + sw * 2, 33]],
      eyesClosed: i === 3
    }
  },
  look_up: (i) => sitting(i, { lookUp: true, head: [25 + (i === 1 ? -1 : i === 2 ? 1 : 0), G - 21] })
}

async function main() {
  const poses = Object.fromEntries(ANIMATIONS.map((a) => [a, [0, 1, 2, 3].map((i) => draw(frames[a](i)))])) as Record<AnimName, RGBAImage[]>
  const { png, manifest } = await assembleSheet(poses, { name: 'Mochi', species: 'cat', personality: 'playful' })
  mkdirSync('resources/placeholder', { recursive: true })
  writeFileSync('resources/placeholder/sheet.png', png)
  writeFileSync('resources/placeholder/manifest.json', JSON.stringify(manifest, null, 2))
  const sit = await encode(poses.sit[0])
  writeFileSync('resources/tray.png', await sharp(sit).resize(32, 32, { fit: 'contain', kernel: 'nearest', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer())
  writeFileSync('resources/icon.png', await sharp(sit).resize(256, 256, { fit: 'contain', kernel: 'nearest', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer())
  // Big preview for eyeballing the sheet.
  writeFileSync('resources/placeholder/preview-x4.png', await sharp(png).resize(manifest.cell.w * 16, manifest.cell.h * ANIMATIONS.length * 4, { kernel: 'nearest' }).png().toBuffer())
  console.log('placeholder written', manifest.cell, Object.keys(POSES).length, 'animations')
}

main()
