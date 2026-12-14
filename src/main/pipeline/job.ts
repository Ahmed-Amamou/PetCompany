import type OpenAI from 'openai'
import { ANIMATIONS, type AnimName, type PetForm, type PetProfile, type PoseResult } from '../../shared/types'
import { describePet } from './describe'
import { generateBase, generatePose, type UsageLog } from './generate'
import type { ModelConfig } from './openai'
import { assembleSheet, encode, processBase, processPoseSheet, stripPng, type Palette, type RGBAImage } from './postprocess'
import { PetStore, pngDataUrl } from './store'

const MAX_AUTO_RETRIES = 2
const CONCURRENCY = 3

/** Drives one pet from photos to a finished sprite sheet. Stateless between steps: everything is on disk. */
export class PetJob {
  readonly usage: UsageLog = { imageCalls: 0, tokens: 0 }
  private frames = new Map<AnimName, RGBAImage[]>()

  constructor(
    private store: PetStore,
    private client: OpenAI,
    private cfg: ModelConfig,
    readonly id: string
  ) {}

  static async create(store: PetStore, client: OpenAI, cfg: ModelConfig, form: PetForm, photos: Uint8Array[]): Promise<PetJob> {
    if (photos.length < 1 || photos.length > 3) throw new Error('Please add 1 to 3 photos')
    const id = await store.newId(form.name || form.species)
    await store.writeJson(id, 'form.json', form)
    await store.savePhotos(id, photos)
    return new PetJob(store, client, cfg, id)
  }

  async describe(): Promise<PetProfile> {
    const form = await this.store.readJson<PetForm>(this.id, 'form.json')
    const profile = await describePet(this.client, this.cfg, form, await this.store.loadPhotos(this.id))
    await this.store.writeJson(this.id, 'profile.json', profile)
    return profile
  }

  /** Generates (or regenerates) the base sprite. Returns the raw image and the processed pixel sprite. */
  async base(tweak?: string): Promise<{ raw: string; sprite: string }> {
    const profile = await this.store.readJson<PetProfile>(this.id, 'profile.json')
    const png = await generateBase(this.client, this.cfg, this.usage, profile, await this.store.loadPhotos(this.id), tweak)
    await this.store.writeFile(this.id, 'base.png', png)
    const { palette, sprite } = await processBase(png)
    await this.store.writeJson(this.id, 'palette.json', palette)
    return { raw: pngDataUrl(png), sprite: pngDataUrl(await encode(sprite)) }
  }

  /** Generates one pose, retrying automatically when post-processing finds problems. */
  async pose(pose: AnimName, tweak?: string): Promise<PoseResult> {
    const profile = await this.store.readJson<PetProfile>(this.id, 'profile.json')
    const palette = await this.store.readJson<Palette>(this.id, 'palette.json')
    const basePng = await this.store.readFile(this.id, 'base.png')
    let last: { frames: RGBAImage[]; problems: string[] } = { frames: [], problems: ['not generated'] }
    for (let attempt = 0; attempt <= MAX_AUTO_RETRIES; attempt++) {
      const raw = await generatePose(this.client, this.cfg, this.usage, profile, basePng, pose, tweak)
      await this.store.writeFile(this.id, `raw/${pose}.png`, raw)
      last = await processPoseSheet(raw, pose, palette)
      if (!last.problems.length) break
    }
    if (!last.frames.length) return { pose, status: 'error', message: last.problems.join(', ') }
    this.frames.set(pose, last.frames)
    const { png, cell } = await stripPng(last.frames)
    return {
      pose,
      status: last.problems.length ? 'flagged' : 'done',
      previewDataUrl: pngDataUrl(png),
      frameW: cell.w,
      frameH: cell.h,
      message: last.problems.join(', ') || undefined
    }
  }

  /** Generates every pose with limited parallelism, reporting each one as it finishes. */
  async allPoses(onUpdate: (r: PoseResult) => void): Promise<void> {
    const queue = [...ANIMATIONS]
    const worker = async () => {
      for (let pose = queue.shift(); pose; pose = queue.shift()) {
        onUpdate({ pose, status: 'working' })
        try {
          onUpdate(await this.pose(pose))
        } catch (err) {
          onUpdate({ pose, status: 'error', message: err instanceof Error ? err.message : String(err) })
          if (isFatal(err)) { queue.length = 0; throw err }
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  }

  /** Builds the final sheet + manifest from the latest frames of every pose. */
  async adopt(): Promise<void> {
    const form = await this.store.readJson<PetForm>(this.id, 'form.json')
    const palette = await this.store.readJson<Palette>(this.id, 'palette.json')
    const poses = {} as Record<AnimName, RGBAImage[]>
    for (const a of ANIMATIONS) {
      let frames = this.frames.get(a)
      if (!frames) {
        // Fall back to re-processing the saved raw sheet (e.g. after an app restart).
        const raw = await this.store.readFile(this.id, `raw/${a}.png`).catch(() => null)
        if (raw) frames = (await processPoseSheet(raw, a, palette)).frames
      }
      if (!frames?.length) throw new Error(`The "${a}" animation is missing. Regenerate it first.`)
      poses[a] = frames
    }
    const { png, manifest } = await assembleSheet(poses, {
      name: form.name || form.species,
      species: form.species,
      personality: form.personality
    })
    await this.store.writeFile(this.id, 'sheet.png', png)
    await this.store.writeJson(this.id, 'manifest.json', manifest)
    console.log(`[job ${this.id}] done: ${this.usage.imageCalls} image calls, ${this.usage.tokens} tokens`)
  }
}

function isFatal(err: unknown): boolean {
  const status = (err as { status?: number })?.status
  return status === 401 || status === 429
}

