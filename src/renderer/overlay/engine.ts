import type { AnimName, Surface } from '../../shared/types'

/** Everything the pet can perceive. Updated from main-process sensors. */
export interface World {
  width: number
  height: number
  surfaces: Surface[]
  cursor: { x: number; y: number }
  cursorVel: { x: number; y: number }
  idleSec: number
  scale: number
  sleepAfterSec: number
}

export const GRAVITY = 2600 // px/s²

/** Physical state of the pet. x,y = feet position in overlay pixels. */
export interface Body {
  x: number
  y: number
  vx: number
  vy: number
  facing: 1 | -1
  surface: Surface | null
  /** Window left edge last time we looked, to ride along when a window moves. */
  surfOx: number
  /** Surface id to fall through (when hopping down from a window). */
  ignoreSurface: string | null
}

export function ground(world: World): Surface {
  return world.surfaces.find((s) => s.kind === 'ground') ?? { id: 'ground', kind: 'ground', x1: 0, x2: world.width, y: world.height - 48, ox: 0 }
}

export type PhysicsEvent = 'landed' | 'lost-footing' | null

/**
 * Moves the body one step. Airborne bodies follow gravity and land on the first surface they cross
 * from above; grounded bodies stick to their surface and ride along with moving windows.
 */
export function stepPhysics(b: Body, world: World, dt: number, halfW: number): PhysicsEvent {
  if (b.surface) {
    const s = b.surface
    if (s.kind === 'ground') {
      b.surface = ground(world)
      b.y = b.surface.y
    } else {
      const moved = world.surfaces
        .filter((c) => c.id === s.id)
        .map((c) => ({ c, x: b.x + (c.ox - b.surfOx) }))
        .find(({ c, x }) => x >= c.x1 - 4 && x <= c.x2 + 4)
      if (!moved) {
        b.surface = null
        b.vy = 0
        return 'lost-footing'
      }
      b.x = moved.x
      b.y = moved.c.y
      b.surface = moved.c
      b.surfOx = moved.c.ox
    }
    b.x += b.vx * dt
    b.x = Math.max(halfW, Math.min(world.width - halfW, b.x))
    return null
  }

  const prevY = b.y
  b.vy += GRAVITY * dt
  b.x += b.vx * dt
  b.y += b.vy * dt
  if (b.x < halfW || b.x > world.width - halfW) {
    b.x = Math.max(halfW, Math.min(world.width - halfW, b.x))
    b.vx = -b.vx * 0.4
    b.facing = b.vx >= 0 ? 1 : -1
  }
  if (b.vy <= 0) return null
  const g = ground(world)
  const candidates = world.surfaces
    .filter((s) => s.id !== b.ignoreSurface && b.x >= s.x1 && b.x <= s.x2 && prevY <= s.y + 1 && b.y >= s.y)
    .sort((p, q) => p.y - q.y)
  const landOn = candidates[0] ?? (b.y >= g.y ? g : null)
  if (!landOn) return null
  b.surface = landOn
  b.surfOx = landOn.ox
  b.y = landOn.y
  b.vx = 0
  b.vy = 0
  b.ignoreSurface = null
  return 'landed'
}

/** Initial velocity for a ballistic jump from (x0,y0) landing at (x1,y1), peaking `arc` px above the higher point. */
export function jumpVelocity(x0: number, y0: number, x1: number, y1: number, arc: number): { vx: number; vy: number } {
  const apex = Math.min(y0, y1) - arc
  const up = y0 - apex
  const down = y1 - apex
  const vy = -Math.sqrt(2 * GRAVITY * up)
  const t = Math.sqrt((2 * up) / GRAVITY) + Math.sqrt((2 * Math.max(down, 1)) / GRAVITY)
  return { vx: (x1 - x0) / t, vy }
}

/** Frame-based animation player. */
export class AnimPlayer {
  anim: AnimName = 'idle'
  frame = 0
  private t = 0
  /** When set, shows this frame instead of advancing. */
  hold: number | null = null
  private frames = 4
  private fps = 8

  play(anim: AnimName, restart = false) {
    if (anim === this.anim && !restart) return
    this.anim = anim
    this.frame = 0
    this.t = 0
    this.hold = null
  }

  update(dt: number, fps: number, frames: number, loop: boolean) {
    this.frames = frames
    this.fps = fps
    if (this.hold !== null) {
      this.frame = Math.min(this.hold, frames - 1)
      return
    }
    this.t += dt
    const step = 1 / fps
    // A finished one-shot animation rests on its last frame and keeps counting time.
    if (!loop && this.frame >= frames - 1) return
    while (this.t >= step) {
      this.t -= step
      if (this.frame < frames - 1) this.frame++
      else if (loop) this.frame = 0
    }
  }

  get finished(): boolean {
    // True once a one-shot animation has shown its last frame for a full frame time.
    return this.hold === null && this.frame >= this.frames - 1 && this.t >= 1 / this.fps
  }
}
