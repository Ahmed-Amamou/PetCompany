/** Tiny pixel particles: sleeping Zzz, hearts when petted, "!" when startled. */

type Kind = 'z' | 'heart' | 'bang'

const BITMAPS: Record<Kind, { rows: string[]; color: string }> = {
  z: { rows: ['11111', '00010', '00100', '01000', '11111'], color: '#e8f0ff' },
  heart: { rows: ['01010', '11111', '11111', '01110', '00100'], color: '#ff5f8a' },
  bang: { rows: ['1', '1', '1', '0', '1'], color: '#ffd84a' }
}

interface Particle {
  kind: Kind
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  size: number
}

export class Particles {
  private list: Particle[] = []

  spawn(kind: Kind, x: number, y: number, size = 1) {
    const base = { x, y, age: 0, size }
    if (kind === 'z') this.list.push({ ...base, kind, vx: 12 + Math.random() * 8, vy: -22, life: 2.4 })
    if (kind === 'heart') this.list.push({ ...base, kind, vx: (Math.random() - 0.5) * 40, vy: -45 - Math.random() * 20, life: 1.4 })
    if (kind === 'bang') this.list.push({ ...base, kind, vx: 0, vy: -20, life: 0.9 })
  }

  update(dt: number) {
    for (const p of this.list) {
      p.age += dt
      p.x += p.vx * dt + (p.kind === 'z' ? Math.sin(p.age * 3) * 0.4 : 0)
      p.y += p.vy * dt
    }
    this.list = this.list.filter((p) => p.age < p.life)
  }

  draw(ctx: CanvasRenderingContext2D, scale: number) {
    for (const p of this.list) {
      const bmp = BITMAPS[p.kind]
      const px = Math.max(1, Math.round(scale * p.size * (p.kind === 'z' ? 0.5 + Math.min(p.age, 1) * 0.5 : 1)))
      ctx.globalAlpha = Math.max(0, 1 - p.age / p.life)
      ctx.fillStyle = '#2a1a10'
      // dark outline pass then colour pass
      for (const [ox, oy, color] of [[1, 1, '#2a1a10'], [0, 0, bmp.color]] as const) {
        ctx.fillStyle = color
        bmp.rows.forEach((row, ry) =>
          [...row].forEach((c, rx) => {
            if (c === '1') ctx.fillRect(Math.round(p.x + (rx + ox * 0.5) * px), Math.round(p.y + (ry + oy * 0.5) * px), px, px)
          })
        )
      }
    }
    ctx.globalAlpha = 1
  }

  /** Bounding box of all particles, for dirty-rect clearing. */
  bounds(scale: number): { x1: number; y1: number; x2: number; y2: number } | null {
    if (!this.list.length) return null
    const pad = 8 * scale
    return {
      x1: Math.min(...this.list.map((p) => p.x)) - pad,
      y1: Math.min(...this.list.map((p) => p.y)) - pad,
      x2: Math.max(...this.list.map((p) => p.x)) + pad * 2,
      y2: Math.max(...this.list.map((p) => p.y)) + pad * 2
    }
  }
}
