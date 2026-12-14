import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { processBase, processPoseSheet, assembleSheet, BASE_SPRITE_HEIGHT, removeBackground, decode } from '../src/main/pipeline/postprocess'
import { ANIMATIONS } from '../src/shared/types'

/** Draws "pets" (two-colour rectangles) on an opaque white canvas, like a model that ignored transparency. */
async function fakeImage(size: number, rects: { x: number; y: number; w: number; h: number }[]): Promise<Buffer> {
  const data = Buffer.alloc(size * size * 4, 255)
  for (const r of rects)
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        const i = (y * size + x) * 4
        const edge = x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1
        data[i] = edge ? 60 : 230; data[i + 1] = edge ? 30 : 140; data[i + 2] = edge ? 10 : 40
      }
  return sharp(data, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer()
}

test('removeBackground clears an opaque white background', async () => {
  const img = removeBackground(await decode(await fakeImage(64, [{ x: 20, y: 20, w: 10, h: 10 }])))
  assert.equal(img.data[3], 0)
  assert.equal(img.data[(25 * 64 + 25) * 4 + 3], 255)
})

test('base sprite is scaled to the standard height with a small palette', async () => {
  const base = await processBase(await fakeImage(512, [{ x: 100, y: 150, w: 300, h: 220 }]))
  assert.equal(base.sprite.h, BASE_SPRITE_HEIGHT)
  assert.ok(base.palette.length >= 2 && base.palette.length <= 24)
})

test('2x2 pose sheet yields 4 frames sharing one scale', async () => {
  const base = await processBase(await fakeImage(512, [{ x: 100, y: 150, w: 300, h: 220 }]))
  const sheet = await fakeImage(1024, [
    { x: 80, y: 120, w: 300, h: 220 }, { x: 600, y: 110, w: 300, h: 230 },
    { x: 90, y: 640, w: 300, h: 220 }, { x: 590, y: 650, w: 300, h: 210 }
  ])
  const res = await processPoseSheet(sheet, 'walk', base.palette)
  assert.equal(res.frames.length, 4)
  assert.deepEqual(res.problems, [])
  assert.equal(Math.max(...res.frames.map((f) => f.h)), BASE_SPRITE_HEIGHT)

  const poses = Object.fromEntries(ANIMATIONS.map((a) => [a, res.frames])) as any
  const { png, manifest } = await assembleSheet(poses, { name: 'Test', species: 'cat', personality: 'playful' })
  const meta = await sharp(png).metadata()
  assert.equal(meta.width, manifest.cell.w * 4)
  assert.equal(meta.height, manifest.cell.h * ANIMATIONS.length)
})

test('missing frames are flagged', async () => {
  const base = await processBase(await fakeImage(512, [{ x: 100, y: 150, w: 300, h: 220 }]))
  const res = await processPoseSheet(await fakeImage(1024, [{ x: 80, y: 120, w: 300, h: 220 }]), 'idle', base.palette)
  assert.equal(res.frames.length, 4)
  assert.match(res.problems.join(), /1\/4 frames/)
})
