import OpenAI from 'openai'

export interface ModelConfig {
  imageModel: string
  textModel: string
  imageQuality: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
}

/** Newest first. If a model is not available on the account we fall back to the next one. */
export const IMAGE_MODEL_FALLBACKS = ['gpt-image-2.6-sunburst', 'gpt-image-2.5-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2', 'gpt-image-1.5']
export const TEXT_MODEL_FALLBACKS = ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-5.5', 'gpt-5.4']

export function modelConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ModelConfig {
  return {
    imageModel: env.OPENAI_IMAGE_MODEL || IMAGE_MODEL_FALLBACKS[0],
    textModel: env.OPENAI_TEXT_MODEL || TEXT_MODEL_FALLBACKS[0],
    imageQuality: (env.OPENAI_IMAGE_QUALITY as ModelConfig['imageQuality']) || 'high'
  }
}

export function makeClient(apiKey: string): OpenAI {
  return new OpenAI({ apiKey, timeout: 5 * 60_000, maxRetries: 2 })
}

function isModelMissing(err: unknown): boolean {
  if (!(err instanceof OpenAI.APIError)) return false
  const msg = String(err.message).toLowerCase()
  return err.status === 404 || (err.status === 400 && msg.includes('model')) || msg.includes('does not exist')
}

/**
 * Runs `fn` with the preferred model and walks down the fallback list when the model is unavailable.
 * Remembers the model that worked so later calls skip the dead ones.
 */
export async function withModelFallback<T>(
  preferred: string,
  fallbacks: string[],
  remember: (model: string) => void,
  fn: (model: string) => Promise<T>
): Promise<T> {
  const chain = [preferred, ...fallbacks.filter((m) => m !== preferred)]
  let lastErr: unknown
  for (const model of chain) {
    try {
      const out = await fn(model)
      remember(model)
      return out
    } catch (err) {
      if (!isModelMissing(err)) throw err
      lastErr = err
      console.warn(`[openai] model ${model} unavailable, trying next`)
    }
  }
  throw lastErr
}

/** Short, user-facing error text. */
export function explainError(err: unknown): string {
  if (err instanceof OpenAI.APIError) {
    if (err.status === 401) return 'Your OpenAI API key was rejected. Check it in the creator settings.'
    if (err.status === 429) return 'OpenAI rate limit or quota reached. Wait a bit or check your billing.'
    if (err.status === 400 && /safety|moderation/i.test(err.message)) return 'OpenAI refused this image (safety filter). Try other photos.'
    return `OpenAI error ${err.status ?? ''}: ${err.message}`
  }
  return err instanceof Error ? err.message : String(err)
}
