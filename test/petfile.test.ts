import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exportPet, importPet, parsePet } from '../src/main/pipeline/petfile'
import { PetStore } from '../src/main/pipeline/store'

const placeholder = join(__dirname, '..', 'resources', 'placeholder')

test('a pet survives export and import', async () => {
  const data = await exportPet(placeholder)
  const store = new PetStore(mkdtempSync(join(tmpdir(), 'pets-')))
  const id = await importPet(store, data)
  const list = await store.list()
  assert.deepEqual(list, [{ id, name: 'Mochi', species: 'cat' }])
  assert.deepEqual(readFileSync(join(store.dir(id), 'sheet.png')), readFileSync(join(placeholder, 'sheet.png')))
})

test('garbage and tampered files are rejected', async () => {
  await assert.rejects(parsePet(Buffer.from('hello')), /not a PetCompany pet/)
  const good = JSON.parse((await exportPet(placeholder)).toString())
  await assert.rejects(parsePet(Buffer.from(JSON.stringify({ ...good, sheet: 'aGVsbG8=' }))), /sprite sheet/)
  delete good.manifest.animations.sleep
  await assert.rejects(parsePet(Buffer.from(JSON.stringify(good))), /animation "sleep"/)
})
