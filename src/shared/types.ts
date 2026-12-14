// Types shared by main, preload and renderers.

export const ANIMATIONS = [
  'idle', 'walk', 'run', 'sit', 'groom', 'stretch', 'sleep', 'jump', 'pounce', 'held', 'look_up'
] as const
export type AnimName = (typeof ANIMATIONS)[number]

export type Personality = 'lazy' | 'playful' | 'curious' | 'grumpy' | 'balanced'

export interface AnimSpec {
  row: number
  frames: number
  fps: number
  loop: boolean
}

/** Describes sheet.png: one row per animation, one column per frame, all frames face right. */
export interface SpriteManifest {
  version: 1
  name: string
  species: string
  personality: Personality
  sheet: string
  cell: { w: number; h: number }
  /** Feet position inside a cell (bottom centre), in sheet pixels. */
  anchor: { x: number; y: number }
  animations: Record<AnimName, AnimSpec>
}

export interface PetForm {
  species: string
  name?: string
  breed?: string
  age?: 'baby' | 'adult' | 'senior' | ''
  colors?: string
  eyeColor?: string
  features?: string
  personality: Personality
}

export interface PhotoInput {
  name: string
  data: Uint8Array
}

export interface PetProfile {
  species: string
  breed: string
  body_build: string
  coat_length: string
  colors: { name: string; hex: string; where: string }[]
  markings: string[]
  face: string
  eye_color: string
  ears: string
  tail: string
  accessories: string[]
  must_keep: string[]
  summary: string
}

/** A horizontal surface the pet can stand on, in overlay (DIP) coordinates. */
export interface Surface {
  id: string
  x1: number
  x2: number
  y: number
  /** Left edge of the owning window, used to carry a perched pet along when the window moves. */
  ox: number
  kind: 'ground' | 'window'
}


export interface PetAssets {
  manifest: SpriteManifest
  sheetDataUrl: string
}

export interface OverlaySettings {
  scale: number
  sleepAfterSec: number
}

export type PoseStatus = 'pending' | 'working' | 'done' | 'flagged' | 'error'

export interface PoseResult {
  pose: AnimName
  status: PoseStatus
  /** Horizontal strip preview of processed frames. */
  previewDataUrl?: string
  frameW?: number
  frameH?: number
  message?: string
}

export interface PetSummary {
  id: string
  name: string
  species: string
  builtin?: boolean
}
