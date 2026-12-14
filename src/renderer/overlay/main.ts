import type { OverlaySettings, PetAssets } from '../../shared/types'
import { Pet } from './brain'
import type { World } from './engine'
import { Sprite } from './sprite'

const api = window.petApi
const canvas = document.getElementById('stage') as HTMLCanvasElement
const ctx = canvas.getContext('2d')!

const world: World = {
  width: window.innerWidth,
  height: window.innerHeight,
  surfaces: [],
  cursor: { x: -1000, y: -1000 },
  cursorVel: { x: 0, y: 0 },
  idleSec: 0,
  scale: 2,
  sleepAfterSec: 120
}

let pet: Pet | null = null
let interactive = false
let pointerDown: { x: number; y: number; t: number } | null = null
let lastCursor = { x: 0, y: 0, t: performance.now() }

function resize() {
  const dpr = window.devicePixelRatio || 1
  world.width = window.innerWidth
  world.height = window.innerHeight
  canvas.width = Math.round(world.width * dpr)
  canvas.height = Math.round(world.height * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.imageSmoothingEnabled = false
}
window.addEventListener('resize', resize)
resize()

function setInteractive(on: boolean) {
  if (on === interactive) return
  interactive = on
  api.setInteractive(on)
  document.body.classList.toggle('grab', on)
}

function overPet(x: number, y: number): boolean {
  if (!pet) return false
  const b = pet.body
  return pet.sprite.hit(pet.anim.anim, pet.anim.frame, b.x, b.y, b.facing, world.scale, x, y, 2)
}

api.onCursor((p) => {
  const now = performance.now()
  const dt = Math.max(1, now - lastCursor.t) / 1000
  // Smoothed cursor velocity, used for chasing and throwing.
  world.cursorVel.x = world.cursorVel.x * 0.5 + ((p.x - lastCursor.x) / dt) * 0.5
  world.cursorVel.y = world.cursorVel.y * 0.5 + ((p.y - lastCursor.y) / dt) * 0.5
  lastCursor = { ...p, t: now }
  world.cursor = p
  if (pointerDown && pet && pet.state !== 'held' && Math.hypot(p.x - pointerDown.x, p.y - pointerDown.y) > 6) {
    pet.grab()
    document.body.classList.add('grabbing')
  }
  setInteractive(!!pointerDown || overPet(p.x, p.y))
})
api.onSurfaces((s) => (world.surfaces = s))
api.onIdle((sec) => (world.idleSec = sec))
api.onSettings((s: OverlaySettings) => {
  world.scale = s.scale
  world.sleepAfterSec = s.sleepAfterSec
})
api.onAssets(async (assets: PetAssets) => {
  const sprite = await Sprite.load(assets)
  pet = new Pet(sprite, world)
})

window.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || !overPet(e.clientX, e.clientY)) return
  pointerDown = { x: e.clientX, y: e.clientY, t: performance.now() }
})
window.addEventListener('mouseup', () => {
  if (!pointerDown || !pet) return
  if (pet.state === 'held') pet.release(world)
  else pet.pet(world)
  pointerDown = null
  document.body.classList.remove('grabbing')
  setInteractive(overPet(world.cursor.x, world.cursor.y))
})

// The cursor stream stops when the mouse is still, so decay velocity over time.
setInterval(() => {
  if (performance.now() - lastCursor.t > 100) {
    world.cursorVel.x *= 0.5
    world.cursorVel.y *= 0.5
  }
}, 50)

let prevDirty: { x1: number; y1: number; x2: number; y2: number } | null = null
let last = performance.now()

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  if (pet) {
    pet.update(dt, world)
    // Only clear what we drew last frame: much cheaper than clearing a 4K canvas.
    const box = pet.bounds(world)
    const pb = pet.particles.bounds(world.scale)
    const dirty = pb ? { x1: Math.min(box.x1, pb.x1), y1: Math.min(box.y1, pb.y1), x2: Math.max(box.x2, pb.x2), y2: Math.max(box.y2, pb.y2) } : box
    const clear = prevDirty
      ? { x1: Math.min(prevDirty.x1, dirty.x1), y1: Math.min(prevDirty.y1, dirty.y1), x2: Math.max(prevDirty.x2, dirty.x2), y2: Math.max(prevDirty.y2, dirty.y2) }
      : { x1: 0, y1: 0, x2: world.width, y2: world.height }
    ctx.clearRect(clear.x1 - 2, clear.y1 - 2, clear.x2 - clear.x1 + 4, clear.y2 - clear.y1 + 4)
    prevDirty = dirty
    const b = pet.body
    pet.sprite.draw(ctx, pet.anim.anim, pet.anim.frame, b.x, b.y, b.facing, world.scale)
    pet.particles.draw(ctx, world.scale)
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
api.ready()
