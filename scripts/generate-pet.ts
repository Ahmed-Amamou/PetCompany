/**
 * Runs the full photo -> sprite sheet pipeline from the command line (handy for tuning prompts).
 *
 *   npx tsx scripts/generate-pet.ts photo1.jpg [photo2.jpg photo3.jpg] --species cat --name Mochi \
 *       [--personality playful] [--breed "..."] [--colors "..."] [--features "..."] [--only base]
 *
 * Output goes where the desktop app looks for pets (%APPDATA%/petcompany/pets on Windows),
 * or ./pets-dev elsewhere. Restart the app (or pick it from the tray) to see the new pet.
 */
import { config } from 'dotenv'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PetForm, Personality } from '../src/shared/types'
import { PetJob } from '../src/main/pipeline/job'
import { makeClient, modelConfigFromEnv } from '../src/main/pipeline/openai'
import { PetStore } from '../src/main/pipeline/store'

config({ quiet: true, override: true })

const args = process.argv.slice(2)
const photos: string[] = []
const opts: Record<string, string> = {}
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) opts[args[i].slice(2)] = args[++i]
  else photos.push(args[i])
}
if (!photos.length || !opts.species) {
  console.error('usage: generate-pet.ts <photos...> --species cat [--name X] [--personality playful] [--only base]')
  process.exit(1)
}
const key = process.env.OPENAI_API_KEY
if (!key) { console.error('OPENAI_API_KEY missing (put it in .env)'); process.exit(1) }

const root = process.env.APPDATA ? join(process.env.APPDATA, 'petcompany', 'pets') : join(process.cwd(), 'pets-dev')
const form: PetForm = {
  species: opts.species,
  name: opts.name,
  breed: opts.breed,
  colors: opts.colors,
  eyeColor: opts.eyes,
  features: opts.features,
  personality: (opts.personality as Personality) || 'balanced'
}

async function main() {
  const t0 = Date.now()
  const step = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s] ${s}`)
  const cfg = modelConfigFromEnv()
  const store = new PetStore(root)
  const job = await PetJob.create(store, makeClient(key!), cfg, form, photos.map((p) => readFileSync(p)))
  step(`pet ${job.id} in ${store.dir(job.id)}`)
  const profile = await job.describe()
  step(`described with ${cfg.textModel}: ${profile.summary}`)
  await job.base()
  step(`base sprite drawn with ${cfg.imageModel} -> base.png`)
  if (opts.only === 'base') return
  await job.allPoses((r) => r.status !== 'working' && step(`${r.pose.padEnd(8)} ${r.status}${r.message ? ` (${r.message})` : ''}`))
  await job.adopt()
  step(`done: sheet.png + manifest.json, ${job.usage.imageCalls} image calls`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
