import OpenAI, { toFile } from 'openai'
import type { AnimName, PetProfile } from '../../shared/types'
import { baseSpritePrompt, poseSheetPrompt } from './prompts'
import { IMAGE_MODEL_FALLBACKS, withModelFallback, type ModelConfig } from './openai'

export interface UsageLog {
  imageCalls: number
  tokens: number
}

async function editImage(
  client: OpenAI,
  cfg: ModelConfig,
  usage: UsageLog,
  images: { name: string; data: Buffer; type: string }[],
  prompt: string
): Promise<Buffer> {
  const files = await Promise.all(images.map((i) => toFile(i.data, i.name, { type: i.type })))
  const res = await withModelFallback(cfg.imageModel, IMAGE_MODEL_FALLBACKS, (m) => (cfg.imageModel = m), (model) =>
    client.images.edit({
      model,
      image: files,
      prompt,
      background: 'transparent',
      output_format: 'png',
      size: '1024x1024',
      quality: cfg.imageQuality,
      // only gpt-image-1.5 understands input_fidelity; newer models match references by default
      ...(model.startsWith('gpt-image-1.5') ? { input_fidelity: 'high' as const } : {})
    })
  )
  usage.imageCalls++
  usage.tokens += (res as any).usage?.total_tokens ?? 0
  const b64 = res.data?.[0]?.b64_json
  if (!b64) throw new Error('The image model returned no image')
  return Buffer.from(b64, 'base64')
}

/** Photos -> one canonical pixel-art sprite (side view, facing right). */
export function generateBase(
  client: OpenAI, cfg: ModelConfig, usage: UsageLog, profile: PetProfile, photosJpeg: Buffer[], tweak?: string
): Promise<Buffer> {
  return editImage(
    client, cfg, usage,
    photosJpeg.map((data, i) => ({ name: `photo${i + 1}.jpg`, data, type: 'image/jpeg' })),
    baseSpritePrompt(profile, tweak)
  )
}

/** Approved base sprite -> 2x2 grid of 4 animation frames for one pose. */
export function generatePose(
  client: OpenAI, cfg: ModelConfig, usage: UsageLog, profile: PetProfile, basePng: Buffer, pose: AnimName, tweak?: string
): Promise<Buffer> {
  return editImage(
    client, cfg, usage,
    [{ name: 'reference_sprite.png', data: basePng, type: 'image/png' }],
    poseSheetPrompt(profile, pose, tweak)
  )
}
