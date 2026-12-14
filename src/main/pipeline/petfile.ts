import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { ANIMATIONS, type SpriteManifest } from '../../shared/types'
import type { PetStore } from './store'

/**
 * A shareable pet: one JSON file with the manifest and the sprite sheet.
 * It holds no photos, no profile and no API key, only what the overlay needs to play the pet.
 */
export interface PetFile {
  format: 'petcompany-pet'
  version: 1
  manifest: SpriteManifest
  /** base64 PNG */
  sheet: string
}

export const PET_EXT = 'pet'
const MAX_BYTES = 10 * 1024 * 1024
const PERSONALITIES = ['lazy', 'playful', 'curious', 'grumpy', 'balanced']

export async function exportPet(dir: string): Promise<Buffer> {
  const manifest = JSON.parse(await fs.readFile(join(dir, 'manifest.json'), 'utf8')) as SpriteManifest
  const sheet = await fs.readFile(join(dir, manifest.sheet))
  const file: PetFile = { format: 'petcompany-pet', version: 1, manifest: { ...manifest, sheet: 'sheet.png' }, sheet: sheet.toString('base64') }
  return Buffer.from(JSON.stringify(file))
}

/** Validates an untrusted .pet file. Throws a user-readable error when it is not a valid pet. */
export async function parsePet(data: Buffer): Promise<{ manifest: SpriteManifest; sheet: Buffer }> {
  if (data.length > MAX_BYTES) throw new Error('This file is too big to be a pet')
  let file: PetFile
  try { file = JSON.parse(data.toString('utf8')) } catch { throw new Error('This is not a PetCompany pet file') }
  if (file?.format !== 'petcompany-pet') throw new Error('This is not a PetCompany pet file')
  if (file.version !== 1) throw new Error('This pet was made with a newer version of PetCompany. Please update.')

  const m = file.manifest
  const int = (v: unknown, max: number) => Number.isInteger(v) && (v as number) > 0 && (v as number) <= max
  if (!m || typeof m.name !== 'string' || typeof m.species !== 'string' || !int(m.cell?.w, 512) || !int(m.cell?.h, 512))
    throw new Error('This pet file is damaged (bad manifest)')
  for (const a of ANIMATIONS) {
    const s = m.animations?.[a]
    if (!s || !Number.isInteger(s.row) || !int(s.frames, 16) || !(s.fps > 0 && s.fps <= 60)) throw new Error(`This pet file is damaged (animation "${a}")`)
  }

  const sheet = Buffer.from(file.sheet ?? '', 'base64')
  const meta = await sharp(sheet).metadata().catch(() => null)
  if (meta?.format !== 'png') throw new Error('This pet file is damaged (sprite sheet)')
  const rows = Math.max(...ANIMATIONS.map((a) => m.animations[a].row)) + 1
  const cols = Math.max(...ANIMATIONS.map((a) => m.animations[a].frames))
  if (meta.width! < cols * m.cell.w || meta.height! < rows * m.cell.h) throw new Error('This pet file is damaged (sheet size)')

  const manifest: SpriteManifest = {
    version: 1,
    name: m.name.slice(0, 40),
    species: m.species.slice(0, 40),
    personality: PERSONALITIES.includes(m.personality) ? m.personality : 'balanced',
    sheet: 'sheet.png',
    cell: { w: m.cell.w, h: m.cell.h },
    anchor: { x: Number(m.anchor?.x) || Math.floor(m.cell.w / 2), y: Number(m.anchor?.y) || m.cell.h },
    animations: m.animations
  }
  return { manifest, sheet }
}

/** Installs a .pet into the store. Pass `id` to install under a fixed id (bundled pets). */
export async function importPet(store: PetStore, data: Buffer, id?: string): Promise<string> {
  const { manifest, sheet } = await parsePet(data)
  const petId = id ?? (await store.newId(manifest.name))
  await fs.mkdir(store.dir(petId), { recursive: true })
  await store.writeFile(petId, 'sheet.png', sheet)
  await store.writeJson(petId, 'manifest.json', manifest)
  return petId
}
