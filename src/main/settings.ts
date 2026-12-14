import { app, safeStorage } from 'electron'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const BUILTIN_PET = 'builtin'

export interface Settings {
  activePetId: string
  scale: number
  sleepAfterSec: number
  visible: boolean
  firstRunDone: boolean
  apiKeyEnc?: string
}

const DEFAULTS: Settings = { activePetId: BUILTIN_PET, scale: 2, sleepAfterSec: 120, visible: true, firstRunDone: false }

const file = () => join(app.getPath('userData'), 'settings.json')

let cache: Settings | null = null

export function getSettings(): Settings {
  if (!cache) {
    try { cache = { ...DEFAULTS, ...JSON.parse(readFileSync(file(), 'utf8')) } } catch { cache = { ...DEFAULTS } }
  }
  return cache!
}

export function updateSettings(patch: Partial<Settings>): Settings {
  cache = { ...getSettings(), ...patch }
  writeFileSync(file(), JSON.stringify(cache, null, 2))
  return cache
}

/** The .env key wins (developer mode); otherwise the key the user typed into the creator, encrypted with the OS keychain. */
export function getApiKey(): { key: string | null; fromEnv: boolean } {
  if (process.env.OPENAI_API_KEY) return { key: process.env.OPENAI_API_KEY, fromEnv: true }
  const enc = getSettings().apiKeyEnc
  if (!enc || !safeStorage.isEncryptionAvailable()) return { key: null, fromEnv: false }
  try { return { key: safeStorage.decryptString(Buffer.from(enc, 'base64')), fromEnv: false } } catch { return { key: null, fromEnv: false } }
}

export function saveApiKey(key: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this system; put the key in .env instead')
  updateSettings({ apiKeyEnc: safeStorage.encryptString(key.trim()).toString('base64') })
}
