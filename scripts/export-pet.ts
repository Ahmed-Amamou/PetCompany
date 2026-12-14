/**
 * Packs a generated pet folder into a shareable .pet file.
 *   npx tsx scripts/export-pet.ts "%APPDATA%/petcompany/pets/lilly-xxxx" lilly.pet
 * Put .pet files in resources/pets/ to ship them inside the installer.
 */
import { writeFileSync } from 'node:fs'
import { exportPet, parsePet } from '../src/main/pipeline/petfile'

const [dir, out] = process.argv.slice(2)
if (!dir || !out) {
  console.error('usage: export-pet.ts <pet folder> <out.pet>')
  process.exit(1)
}
exportPet(dir)
  .then(async (data) => {
    const { manifest } = await parsePet(data) // same validation users will hit on import
    writeFileSync(out, data)
    console.log(`${manifest.name} (${manifest.species}, ${manifest.personality}) -> ${out}  ${(data.length / 1024).toFixed(0)} KB`)
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
