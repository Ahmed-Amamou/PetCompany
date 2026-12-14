import type { AnimName, PetAssets, SpriteManifest } from '../../shared/types'

/** A loaded sprite sheet with per-pixel alpha for hit testing. */
export class Sprite {
  private constructor(
    readonly manifest: SpriteManifest,
    readonly img: HTMLImageElement,
    private alpha: Uint8Array
  ) {}

  static async load(assets: PetAssets): Promise<Sprite> {
    const img = new Image()
    img.src = assets.sheetDataUrl
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    const data = ctx.getImageData(0, 0, img.width, img.height).data
    const alpha = new Uint8Array(img.width * img.height)
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]
    return new Sprite(assets.manifest, img, alpha)
  }

  get cell() { return this.manifest.cell }

  frames(anim: AnimName): number {
    return this.manifest.animations[anim]?.frames ?? 1
  }

  /** Top-left of the drawn sprite on screen, given the feet position. */
  origin(x: number, y: number, scale: number) {
    const { anchor } = this.manifest
    return { left: Math.round(x - anchor.x * scale), top: Math.round(y - anchor.y * scale) }
  }

  draw(ctx: CanvasRenderingContext2D, anim: AnimName, frame: number, x: number, y: number, facing: 1 | -1, scale: number) {
    const { cell } = this
    const row = this.manifest.animations[anim]?.row ?? 0
    const f = Math.min(frame, this.frames(anim) - 1)
    const { left, top } = this.origin(x, y, scale)
    const w = cell.w * scale
    const h = cell.h * scale
    ctx.save()
    if (facing === -1) {
      ctx.translate(left + w, top)
      ctx.scale(-1, 1)
      ctx.drawImage(this.img, f * cell.w, row * cell.h, cell.w, cell.h, 0, 0, w, h)
    } else {
      ctx.drawImage(this.img, f * cell.w, row * cell.h, cell.w, cell.h, left, top, w, h)
    }
    ctx.restore()
  }

  /** True if (px,py) is on (or within `slack` sprite pixels of) an opaque pixel of the drawn frame. */
  hit(anim: AnimName, frame: number, x: number, y: number, facing: 1 | -1, scale: number, px: number, py: number, slack = 1): boolean {
    const { cell } = this
    const { left, top } = this.origin(x, y, scale)
    let sx = Math.floor((px - left) / scale)
    const sy = Math.floor((py - top) / scale)
    if (facing === -1) sx = cell.w - 1 - sx
    const row = this.manifest.animations[anim]?.row ?? 0
    const f = Math.min(frame, this.frames(anim) - 1)
    for (let dy = -slack; dy <= slack; dy++)
      for (let dx = -slack; dx <= slack; dx++) {
        const cx = sx + dx
        const cy = sy + dy
        if (cx < 0 || cy < 0 || cx >= cell.w || cy >= cell.h) continue
        if (this.alpha[(row * cell.h + cy) * this.img.width + f * cell.w + cx] > 0) return true
      }
    return false
  }
}
