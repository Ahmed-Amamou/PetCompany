import type { AnimName, Personality, Surface } from '../../shared/types'
import { AnimPlayer, ground, jumpVelocity, stepPhysics, type Body, type World } from './engine'
import type { Sprite } from './sprite'
import { Particles } from './zzz'

type State =
  | 'idle' | 'walk' | 'run' | 'sit' | 'groom' | 'stretch' | 'look_up'
  | 'chase' | 'pounce' | 'approach' | 'crouch' | 'air' | 'land'
  | 'to_edge' | 'held' | 'sleep' | 'petted'

type Choice = 'walk' | 'run' | 'sit' | 'idle' | 'groom' | 'stretch' | 'climb' | 'hop'

interface Traits extends Record<Choice, number> {
  chase: number
  /** energy drain multiplier */
  drain: number
}

const TRAITS: Record<Personality, Traits> = {
  balanced: { walk: 3, run: 0.6, sit: 2, idle: 2, groom: 1, stretch: 0.6, climb: 1.2, hop: 0.8, chase: 0.35, drain: 1 },
  lazy: { walk: 1.5, run: 0.2, sit: 3, idle: 2.5, groom: 1.5, stretch: 1, climb: 0.5, hop: 0.8, chase: 0.1, drain: 1.7 },
  playful: { walk: 3, run: 1.6, sit: 1, idle: 1, groom: 0.6, stretch: 0.4, climb: 1.8, hop: 1, chase: 0.7, drain: 1.2 },
  curious: { walk: 3, run: 0.8, sit: 1.5, idle: 1.5, groom: 0.6, stretch: 0.4, climb: 2.6, hop: 1, chase: 0.4, drain: 1 },
  grumpy: { walk: 1.5, run: 0.3, sit: 3, idle: 2, groom: 2, stretch: 0.5, climb: 0.8, hop: 0.6, chase: 0.1, drain: 1.1 }
}

const rand = (a: number, b: number) => a + Math.random() * (b - a)
/** Seconds awake before getting tired (scaled by personality and time of day). */
const AWAKE_SECONDS = 15 * 60
const SLEEP_REGEN_SECONDS = 3 * 60

/**
 * The pet: a behaviour state machine on top of simple physics.
 * States pick animations and horizontal speed; physics handles gravity, landing and riding windows.
 */
export class Pet {
  body: Body
  anim = new AnimPlayer()
  particles = new Particles()
  state: State = 'air'
  private t = 0
  private dur = 0
  private energy = 1
  private sleepReason: 'idle' | 'tired' | null = null
  private traits: Traits
  private target: { id: string; x: number } | null = null
  private takeoffX = 0
  private fromHeight = 0
  private pouncing = false
  private chaseCooldown = 0
  private climbCooldown = 5
  private zTimer = 0

  constructor(public sprite: Sprite, world: World) {
    this.traits = TRAITS[sprite.manifest.personality] ?? TRAITS.balanced
    // Drop in from the top of the screen.
    this.body = { x: rand(world.width * 0.2, world.width * 0.8), y: -20, vx: 0, vy: 0, facing: 1, surface: null, surfOx: 0, ignoreSurface: null }
    this.fromHeight = 0
  }

  halfW(world: World) {
    return this.sprite.cell.w * world.scale * 0.35
  }

  height(world: World) {
    return this.sprite.cell.h * world.scale
  }

  head(world: World) {
    return { x: this.body.x + this.body.facing * this.sprite.cell.w * world.scale * 0.25, y: this.body.y - this.height(world) * 0.7 }
  }

  private enter(state: State, dur = 0) {
    this.state = state
    this.t = 0
    this.dur = dur
  }

  private get busy(): boolean {
    return ['held', 'air', 'crouch', 'pounce', 'land', 'approach', 'chase'].includes(this.state)
  }

  // ---------------------------------------------------------------------------------- input

  grab() {
    this.enter('held')
    this.sleepReason = null
    this.pouncing = false
    this.target = null
    this.body.surface = null
    this.body.vx = this.body.vy = 0
  }

  release(world: World) {
    if (this.state !== 'held') return
    this.body.vx = Math.max(-1400, Math.min(1400, world.cursorVel.x))
    this.body.vy = Math.max(-1400, Math.min(900, world.cursorVel.y))
    this.fromHeight = this.body.y
    this.enter('air')
  }

  /** A click without dragging. */
  pet(world: World) {
    const h = this.head(world)
    if (this.state === 'sleep') {
      this.sleepReason = null
      this.particles.spawn('bang', h.x, h.y - 10, world.scale)
      this.enter('stretch')
      return
    }
    if (this.busy) return
    if (this.traits === TRAITS.grumpy && Math.random() < 0.6) {
      this.particles.spawn('bang', h.x, h.y - 10, world.scale)
      this.body.facing = this.body.facing === 1 ? -1 : 1
      this.enter('walk', rand(1, 2))
      return
    }
    for (let i = 0; i < 3; i++) this.particles.spawn('heart', h.x + rand(-6, 6) * world.scale, h.y - 4, world.scale)
    this.energy = Math.min(1, this.energy + 0.05)
    this.enter('petted', 1.6)
  }

  // ---------------------------------------------------------------------------------- update

  update(dt: number, world: World) {
    const b = this.body
    const halfW = this.halfW(world)
    this.t += dt
    this.chaseCooldown -= dt
    this.climbCooldown -= dt
    const hour = new Date().getHours()
    const night = hour >= 22 || hour < 6 ? 1.5 : 1
    if (this.state === 'sleep') this.energy = Math.min(1, this.energy + dt / SLEEP_REGEN_SECONDS)
    else this.energy -= (dt / AWAKE_SECONDS) * this.traits.drain * night * (this.state === 'run' || this.state === 'chase' ? 3 : 1)

    if (b.surface && !this.busy) this.reactToWorld(world)
    this.runState(dt, world, halfW)

    if (this.state !== 'held') {
      const ev = stepPhysics(b, world, dt, halfW)
      if (ev === 'lost-footing') {
        const h = this.head(world)
        this.particles.spawn('bang', h.x, h.y - 10, world.scale)
        this.sleepReason = null
        this.fromHeight = b.y
        this.enter('air')
      } else if (ev === 'landed') {
        this.enter('land', b.y - this.fromHeight > 300 ? 0.45 : 0.22)
      }
    }

    const spec = this.sprite.manifest.animations[this.anim.anim]
    this.anim.update(dt, spec?.fps ?? 8, spec?.frames ?? 1, spec?.loop ?? true)
    this.particles.update(dt)
  }

  /** Interrupts: falling asleep, noticing the cursor, chasing it. */
  private reactToWorld(world: World) {
    const b = this.body
    const shouldSleep = world.idleSec >= world.sleepAfterSec || this.energy <= 0
    if (shouldSleep && this.state !== 'sleep') {
      this.sleepReason = world.idleSec >= world.sleepAfterSec ? 'idle' : 'tired'
      this.enter('sleep')
      return
    }
    if (this.state === 'sleep') return

    const c = world.cursor
    const speed = Math.hypot(world.cursorVel.x, world.cursorVel.y)
    const dx = c.x - b.x
    if (
      this.chaseCooldown <= 0 && speed > 1100 && Math.abs(dx) < 600 &&
      c.y > b.y - 300 && c.y < b.y + 40
    ) {
      this.chaseCooldown = 3
      if (Math.random() < this.traits.chase) {
        this.chaseCooldown = 10
        this.enter('chase', 5)
        return
      }
    }

    const h = this.head(world)
    const near = Math.hypot(c.x - h.x, c.y - h.y) < 180
    if (near && speed < 600 && ['idle', 'sit', 'walk'].includes(this.state) && Math.random() < 0.03) {
      b.facing = dx >= 0 ? 1 : -1
      this.enter('look_up', rand(2, 5))
    }
  }

  private decide(world: World) {
    const tr = this.traits
    const onWindow = this.body.surface?.kind === 'window'
    const options: [Choice, number][] = [
      ['walk', tr.walk], ['run', tr.run * this.energy], ['sit', tr.sit], ['idle', tr.idle],
      ['groom', tr.groom], ['stretch', tr.stretch],
      ['climb', this.climbCooldown <= 0 ? tr.climb : 0],
      ['hop', onWindow ? tr.hop : 0]
    ]
    // Tired pets sit more and run less.
    if (this.energy < 0.3) options.forEach((o) => { if (o[0] === 'sit' || o[0] === 'idle') o[1] *= 2 })
    let r = Math.random() * options.reduce((s, o) => s + o[1], 0)
    const choice = options.find((o) => (r -= o[1]) <= 0)?.[0] ?? 'idle'
    const b = this.body
    switch (choice) {
      case 'walk':
        if (Math.random() < 0.5) b.facing = b.facing === 1 ? -1 : 1
        return this.enter('walk', rand(2, 7))
      case 'run':
        return this.enter('run', rand(1, 3))
      case 'sit':
        return this.enter('sit', rand(4, 12))
      case 'idle':
        return this.enter('idle', rand(1.5, 4))
      case 'groom':
        return this.enter('groom', rand(2.5, 5))
      case 'stretch':
        return this.enter('stretch')
      case 'climb':
        this.climbCooldown = rand(8, 20)
        return this.pickClimbTarget(world) ? this.enter('approach', 8) : this.enter('idle', 2)
      case 'hop': {
        const s = b.surface!
        b.facing = b.x - s.x1 < s.x2 - b.x ? -1 : 1
        return this.enter('to_edge', 6)
      }
    }
  }

  private pickClimbTarget(world: World): boolean {
    const b = this.body
    const halfW = this.halfW(world)
    const maxRise = Math.min(world.height * 0.75, 700)
    const options = world.surfaces.filter(
      (s) => s.kind === 'window' && s.id !== b.surface?.id && s.y < b.y - 40 && b.y - s.y < maxRise && s.x2 - s.x1 >= halfW * 2 + 20
    )
    if (!options.length) return false
    const weights = options.map((s) => 1 / (1 + Math.abs((s.x1 + s.x2) / 2 - b.x) / 400))
    let r = Math.random() * weights.reduce((a, w) => a + w, 0)
    const s = options[weights.findIndex((w) => (r -= w) <= 0)] ?? options[0]
    const x = Math.max(s.x1 + halfW + 10, Math.min(s.x2 - halfW - 10, b.x))
    this.target = { id: s.id, x: x - s.ox }
    const dir = Math.sign(x - b.x) || 1
    this.takeoffX = x - dir * Math.min(Math.abs(x - b.x), 160)
    return true
  }

  private targetSurface(world: World): { s: Surface; x: number } | null {
    if (!this.target) return null
    const t = this.target
    for (const s of world.surfaces) {
      const x = t.x + s.ox
      if (s.id === t.id && x >= s.x1 && x <= s.x2) return { s, x }
    }
    return null
  }

  private walkLimits(world: World, halfW: number): [number, number] {
    const s = this.body.surface ?? ground(world)
    return [Math.max(halfW, s.x1 + halfW * 0.6), Math.min(world.width - halfW, s.x2 - halfW * 0.6)]
  }

  private runState(dt: number, world: World, halfW: number) {
    const b = this.body
    const s = world.scale
    const walkSpeed = 22 * s
    const runSpeed = 75 * s
    const play = (a: AnimName) => this.anim.play(a)
    const [lo, hi] = this.walkLimits(world, halfW)
    const timeUp = this.dur > 0 && this.t >= this.dur

    switch (this.state) {
      case 'idle':
      case 'sit':
      case 'groom':
      case 'look_up':
        b.vx = 0
        play(this.state)
        if (this.state === 'look_up') {
          const h = this.head(world)
          if (Math.hypot(world.cursor.x - h.x, world.cursor.y - h.y) > 280) return this.enter('sit', rand(2, 5))
        }
        if (timeUp) this.decide(world)
        return

      case 'petted':
        b.vx = 0
        play('look_up')
        if (timeUp) this.enter('sit', rand(3, 6))
        return

      case 'walk':
      case 'run': {
        play(this.state)
        const nx = b.x + b.facing * (this.state === 'run' ? runSpeed : walkSpeed) * dt
        if (nx < lo || nx > hi) b.facing = nx < lo ? 1 : -1
        b.vx = b.facing * (this.state === 'run' ? runSpeed : walkSpeed)
        if (timeUp) this.decide(world)
        return
      }

      case 'to_edge': {
        play('walk')
        b.vx = b.facing * walkSpeed
        const atEdge = b.facing === 1 ? b.x >= hi - 2 : b.x <= lo + 2
        if (atEdge || timeUp) {
          // hop off the window
          b.ignoreSurface = b.surface?.id ?? null
          b.surface = null
          b.vx = b.facing * 90 * s
          b.vy = -380
          this.fromHeight = b.y
          this.enter('air')
        }
        return
      }

      case 'stretch':
        b.vx = 0
        play('stretch')
        if (this.anim.finished) this.enter('idle', rand(1, 3))
        return

      case 'sleep': {
        b.vx = 0
        play('sleep')
        this.zTimer -= dt
        if (this.zTimer <= 0) {
          this.zTimer = 1.3
          const h = this.head(world)
          this.particles.spawn('z', h.x, h.y - 6 * s, s * 0.8)
        }
        const wake = (this.sleepReason === 'idle' && world.idleSec < 1.5 && this.energy > 0.2) || (this.sleepReason === 'tired' && this.energy >= 1)
        if (wake) {
          this.sleepReason = null
          this.enter('stretch')
        }
        return
      }

      case 'chase': {
        play('run')
        const dx = world.cursor.x - b.x
        b.facing = dx >= 0 ? 1 : -1
        b.vx = b.facing * runSpeed
        if (b.x + b.vx * dt < lo || b.x + b.vx * dt > hi) b.vx = 0
        if (Math.abs(dx) < 30 * s && world.cursor.y > b.y - 150) return this.enter('pounce')
        if (Math.abs(dx) > 800 || timeUp) this.enter('sit', rand(2, 4))
        return
      }

      case 'pounce':
        b.vx = 0
        this.anim.play('pounce')
        this.anim.hold = Math.floor(this.t / 0.12) % 2 // butt wiggle
        if (this.t > 0.6) {
          this.anim.hold = 2
          this.pouncing = true
          b.surface = null
          b.vx = b.facing * 180 * s
          b.vy = -520
          this.fromHeight = b.y
          this.state = 'air'
        }
        return

      case 'approach': {
        const target = this.targetSurface(world)
        if (!target || timeUp) return this.enter('idle', 1)
        play('walk')
        const tx = Math.max(lo, Math.min(hi, this.takeoffX))
        const dx = tx - b.x
        if (Math.abs(dx) < 6) return this.enter('crouch', 0.28)
        b.facing = dx > 0 ? 1 : -1
        b.vx = b.facing * walkSpeed * 1.5
        return
      }

      case 'crouch': {
        b.vx = 0
        this.anim.play('jump')
        this.anim.hold = 0
        const target = this.targetSurface(world)
        if (!target) return this.enter('idle', 1)
        b.facing = target.x >= b.x ? 1 : -1
        if (timeUp) {
          const v = jumpVelocity(b.x, b.y, target.x, target.s.y, 50)
          b.surface = null
          b.vx = v.vx
          b.vy = v.vy
          this.fromHeight = b.y
          this.target = null
          this.enter('air')
        }
        return
      }

      case 'air':
        if (this.pouncing) {
          this.anim.play('pounce')
          this.anim.hold = 2
        } else {
          this.anim.play('jump')
          this.anim.hold = b.vy < -150 ? 1 : b.vy < 150 ? 2 : 3
        }
        if (Math.abs(b.vx) > 20) b.facing = b.vx > 0 ? 1 : -1
        return

      case 'land':
        b.vx = 0
        if (this.pouncing) {
          this.anim.play('pounce')
          this.anim.hold = 3
        } else {
          this.anim.play('jump')
          this.anim.hold = 3
        }
        if (timeUp) {
          const wasPounce = this.pouncing
          this.pouncing = false
          this.anim.hold = null
          if (wasPounce) this.enter('sit', rand(2, 4))
          else if (b.surface?.kind === 'window' && Math.random() < 0.6) this.enter('sit', rand(4, 10))
          else this.enter('idle', rand(0.5, 2))
        }
        return

      case 'held': {
        this.anim.play('held')
        const h = this.height(world)
        b.x = world.cursor.x
        b.y = world.cursor.y + h * 0.8
        b.facing = world.cursorVel.x > 200 ? -1 : world.cursorVel.x < -200 ? 1 : b.facing
        return
      }
    }
  }

  /** Screen-space box covering the pet, for dirty-rect clearing and hit tests. */
  bounds(world: World) {
    const w = this.sprite.cell.w * world.scale
    const h = this.height(world)
    return { x1: this.body.x - w, y1: this.body.y - h - 4, x2: this.body.x + w, y2: this.body.y + 4 }
  }
}
