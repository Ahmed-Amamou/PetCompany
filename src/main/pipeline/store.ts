import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import type { PetAssets, PetSummary, SpriteManifest } from '../../shared/types'

/**
 * On-disk layout of one pet (no Electron imports, so this can move to a server later):
 *   <root>/<id>/form.json, photos/1.jpg.., profile.json, base.png, palette.json,
 *   raw/<pose>.png, poses.json, sheet.png, manifest.json
 */
export class PetStore {
  constructor(readonly root: string) {}

  dir(id: string): string {
    return join(this.root, id)
  }

  async newId(name: string): Promise<string> {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'pet'
    const id = `${slug}-${Date.now().toString(36)}`
    await fs.mkdir(join(this.dir(id), 'photos'), { recursive: true })
    await fs.mkdir(join(this.dir(id), 'raw'), { recursive: true })
    return id
  }

  async writeJson(id: string, file: string, value: unknown): Promise<void> {
    await fs.writeFile(join(this.dir(id), file), JSON.stringify(value, null, 2))
  }

  async readJson<T>(id: string, file: string): Promise<T> {
    return JSON.parse(await fs.readFile(join(this.dir(id), file), 'utf8')) as T
  }

  async writeFile(id: string, file: string, data: Buffer): Promise<void> {
    await fs.writeFile(join(this.dir(id), file), data)
  }

  async readFile(id: string, file: string): Promise<Buffer> {
    return fs.readFile(join(this.dir(id), file))
  }

  /** Fix phone EXIF rotation, cap size and convert to JPEG before anything is sent to OpenAI. */
  async savePhotos(id: string, photos: Uint8Array[]): Promise<Buffer[]> {
    const out: Buffer[] = []
    for (const [i, p] of photos.entries()) {
      const jpg = await sharp(Buffer.from(p)).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer()
      await this.writeFile(id, `photos/${i + 1}.jpg`, jpg)
      out.push(jpg)
    }
    return out
  }

  async loadPhotos(id: string): Promise<Buffer[]> {
    const files = (await fs.readdir(join(this.dir(id), 'photos'))).filter((f) => f.endsWith('.jpg')).sort()
    return Promise.all(files.map((f) => this.readFile(id, `photos/${f}`)))
  }

  /** Pets that finished generation (have a manifest). */
  async list(): Promise<PetSummary[]> {
    let ids: string[] = []
    try { ids = await fs.readdir(this.root) } catch { return [] }
    const pets: PetSummary[] = []
    for (const id of ids) {
      try {
        const m = await this.readJson<SpriteManifest>(id, 'manifest.json')
        pets.push({ id, name: m.name, species: m.species })
      } catch { /* unfinished pet */ }
    }
    return pets
  }
}

export async function loadAssetsFromDir(dir: string): Promise<PetAssets> {
  const manifest = JSON.parse(await fs.readFile(join(dir, 'manifest.json'), 'utf8')) as SpriteManifest
  const sheet = await fs.readFile(join(dir, manifest.sheet))
  return { manifest, sheetDataUrl: `data:image/png;base64,${sheet.toString('base64')}` }
}

export const pngDataUrl = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`
