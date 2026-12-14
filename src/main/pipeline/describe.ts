import type OpenAI from 'openai'
import type { PetForm, PetProfile } from '../../shared/types'
import { describeInstructions, PROFILE_JSON_SCHEMA } from './prompts'
import { TEXT_MODEL_FALLBACKS, withModelFallback, type ModelConfig } from './openai'

/** Vision step: photos + owner notes -> structured description reused by every image prompt. */
export async function describePet(
  client: OpenAI,
  cfg: ModelConfig,
  form: PetForm,
  photosJpeg: Buffer[]
): Promise<PetProfile> {
  const content = [
    { type: 'input_text' as const, text: describeInstructions(form) },
    ...photosJpeg.map((p) => ({
      type: 'input_image' as const,
      image_url: `data:image/jpeg;base64,${p.toString('base64')}`,
      detail: 'high' as const
    }))
  ]
  const res = await withModelFallback(cfg.textModel, TEXT_MODEL_FALLBACKS, (m) => (cfg.textModel = m), (model) =>
    client.responses.create({
      model,
      input: [{ role: 'user', content }],
      text: {
        format: { type: 'json_schema', name: 'pet_profile', strict: true, schema: PROFILE_JSON_SCHEMA as any }
      }
    })
  )
  const profile = JSON.parse(res.output_text) as PetProfile
  if (!profile.species) profile.species = form.species
  return profile
}
