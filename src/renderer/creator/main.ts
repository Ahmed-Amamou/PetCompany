import { ANIMATIONS, type AnimName, type PetForm, type Personality, type PetProfile, type PoseResult } from '../../shared/types'
import type { Result } from '../../shared/api'

const api = window.creatorApi
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

const MAX_PHOTOS = 3
const MAX_BYTES = 20 * 1024 * 1024
let photos: File[] = []
let species = 'cat'
let personality: Personality = 'balanced'
let petName = ''

// --------------------------------------------------------------------------------------- helpers

function show(step: 'form' | 'base' | 'poses' | 'done') {
  for (const s of ['form', 'base', 'poses', 'done']) $(s).hidden = s !== step
  const order = ['form', 'base', 'poses', 'done']
  document.querySelectorAll<HTMLElement>('.steps li').forEach((li) => {
    const i = order.indexOf(li.dataset.step!)
    li.classList.toggle('on', i === order.indexOf(step))
    li.classList.toggle('past', i < order.indexOf(step))
  })
  window.scrollTo({ top: 0 })
}

async function call<T>(p: Promise<Result<T>>, errorEl: HTMLElement): Promise<T | null> {
  errorEl.textContent = ''
  const r = await p
  if (!r.ok) {
    errorEl.textContent = r.error
    return null
  }
  return r.value
}

function chips(id: string, onPick: (v: string) => void) {
  const root = $(id)
  root.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button')
    if (!btn) return
    root.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === btn))
    onPick(btn.dataset.v!)
  })
}

// --------------------------------------------------------------------------------------- api key

async function refreshStatus() {
  const s = await api.status()
  $('key').hidden = s.hasKey
  $('models').textContent = `Using ${s.textModel} + ${s.imageModel}`
  ;($('go') as HTMLButtonElement).disabled = !s.hasKey
}

$('key-save').addEventListener('click', async () => {
  const input = $<HTMLInputElement>('key-input')
  if ((await call(api.setKey(input.value), $('key-error'))) !== null) {
    input.value = ''
    await refreshStatus()
  }
})

// --------------------------------------------------------------------------------------- step 1: form

function renderThumbs() {
  const thumbs = $('thumbs')
  thumbs.replaceChildren(
    ...photos.map((f, i) => {
      const div = document.createElement('div')
      div.className = 'thumb'
      const img = document.createElement('img')
      img.src = URL.createObjectURL(f)
      const rm = document.createElement('button')
      rm.textContent = '×'
      rm.title = 'Remove'
      rm.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        photos.splice(i, 1)
        renderThumbs()
      })
      div.append(img, rm)
      return div
    })
  )
  $('drop').querySelector<HTMLElement>('.drop-hint')!.hidden = photos.length >= MAX_PHOTOS
}

function addPhotos(files: FileList | File[]) {
  const errors: string[] = []
  for (const f of Array.from(files)) {
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { errors.push(`${f.name}: use JPG, PNG or WebP`); continue }
    if (f.size > MAX_BYTES) { errors.push(`${f.name}: larger than 20 MB`); continue }
    if (photos.length >= MAX_PHOTOS) { errors.push(`Only ${MAX_PHOTOS} photos are used`); break }
    photos.push(f)
  }
  $('form-error').textContent = errors.join(' · ')
  renderThumbs()
}

const drop = $('drop')
$<HTMLInputElement>('photos').addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement
  if (input.files) addPhotos(input.files)
  input.value = ''
})
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over') })
drop.addEventListener('dragleave', () => drop.classList.remove('over'))
drop.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.classList.remove('over')
  if (e.dataTransfer?.files) addPhotos(e.dataTransfer.files)
})

chips('species', (v) => {
  species = v
  $('species-other').hidden = v !== 'other'
})
chips('personality', (v) => (personality = v as Personality))

function readForm(): PetForm | string {
  if (!photos.length) return 'Add at least one photo of your pet'
  const val = (id: string) => $<HTMLInputElement>(id).value.trim()
  const sp = species === 'other' ? val('species-other') : species
  if (!sp) return 'Tell us what kind of animal it is'
  return {
    species: sp,
    name: val('name') || undefined,
    breed: val('breed') || undefined,
    age: $<HTMLSelectElement>('age').value as PetForm['age'],
    colors: val('colors') || undefined,
    eyeColor: val('eyes') || undefined,
    features: val('features') || undefined,
    personality
  }
}

$('go').addEventListener('click', async () => {
  const form = readForm()
  if (typeof form === 'string') { $('form-error').textContent = form; return }
  const go = $<HTMLButtonElement>('go')
  go.disabled = true
  const payload = await Promise.all(photos.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })))
  const id = await call(api.start(form, payload), $('form-error'))
  go.disabled = false
  if (!id) return
  petName = form.name || `your ${form.species}`
  show('base')
  await describeAndDraw()
})

// --------------------------------------------------------------------------------------- step 2: base sprite

function setBaseLoading(text: string | null) {
  $('base-loader').hidden = text === null
  if (text) $('base-status').textContent = text
  $('base-actions').hidden = text !== null
}

function renderProfile(p: PetProfile) {
  const el = $('profile')
  el.hidden = false
  el.replaceChildren()
  const summary = document.createElement('div')
  summary.textContent = p.summary
  const tags = document.createElement('div')
  for (const k of p.must_keep) {
    const t = document.createElement('span')
    t.className = 'tag'
    t.textContent = k
    tags.append(t)
  }
  const sw = document.createElement('div')
  sw.className = 'swatches'
  for (const c of p.colors) {
    const s = document.createElement('span')
    s.className = 'swatch'
    const i = document.createElement('i')
    i.style.background = /^#[0-9a-f]{3,8}$/i.test(c.hex) ? c.hex : 'transparent'
    s.append(i, c.name)
    sw.append(s)
  }
  el.append(summary, tags, sw)
}

async function describeAndDraw() {
  $('base-title').textContent = 'Studying your photos…'
  $('base-view').hidden = true
  $('profile').hidden = true
  setBaseLoading('Looking closely at every whisker…')
  const profile = await call(api.describe(), $('base-error'))
  if (!profile) return setBaseLoading(null)
  renderProfile(profile)
  await drawBase()
}

async function drawBase(tweak?: string) {
  $('base-title').textContent = `Drawing ${petName}…`
  setBaseLoading('Painting pixels (this takes about a minute)…')
  $<HTMLButtonElement>('base-ok').disabled = true
  const base = await call(api.base(tweak), $('base-error'))
  setBaseLoading(null)
  if (!base) return
  $('base-title').textContent = `Is this ${petName}?`
  $<HTMLImageElement>('base-raw').src = base.raw
  $<HTMLImageElement>('base-sprite').src = base.sprite
  $('base-view').hidden = false
  $<HTMLButtonElement>('base-ok').disabled = false
}

$('base-retry').addEventListener('click', () => {
  const tweak = $<HTMLInputElement>('base-tweak').value.trim() || undefined
  void drawBase(tweak)
})

$('base-ok').addEventListener('click', async () => {
  show('poses')
  buildPoseGrid()
  $('poses-status').textContent = 'Drawing 11 animations, 3 at a time…'
  const ok = await call(api.allPoses(), $('poses-error'))
  $('poses-status').textContent = ok === null ? '' : 'All drawn. Redraw anything that looks off, then adopt!'
  updateAdopt()
})

// --------------------------------------------------------------------------------------- step 3: poses

interface PoseCard {
  el: HTMLElement
  canvas: HTMLCanvasElement
  status: HTMLElement
  msg: HTMLElement
  result: PoseResult
  strip?: HTMLImageElement
}
const cards = new Map<AnimName, PoseCard>()
const STATUS_ICON = { pending: '⏳', working: '🎨', done: '✅', flagged: '⚠️', error: '❌' }

function buildPoseGrid() {
  const grid = $('pose-grid')
  grid.replaceChildren()
  cards.clear()
  for (const pose of ANIMATIONS) {
    const el = document.createElement('div')
    el.className = 'pose'
    const head = document.createElement('header')
    const title = document.createElement('span')
    title.textContent = pose.replace('_', ' ')
    const status = document.createElement('span')
    head.append(title, status)
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 64
    const msg = document.createElement('div')
    msg.className = 'msg'
    const row = document.createElement('div')
    row.className = 'row'
    const tweak = document.createElement('input')
    tweak.placeholder = 'Hint for a redraw…'
    const redo = document.createElement('button')
    redo.textContent = '↻'
    redo.title = 'Redraw this animation'
    redo.addEventListener('click', async () => {
      update({ pose, status: 'working' })
      const r = await call(api.pose(pose, tweak.value.trim() || undefined), $('poses-error'))
      update(r ?? { pose, status: 'error', message: 'Redraw failed' })
    })
    row.append(tweak, redo)
    el.append(head, canvas, msg, row)
    grid.append(el)
    cards.set(pose, { el, canvas, status, msg, result: { pose, status: 'pending' } })
    update({ pose, status: 'pending' })
  }
}

function update(r: PoseResult) {
  const card = cards.get(r.pose)
  if (!card) return
  card.result = { ...card.result, ...r }
  card.el.className = `pose ${r.status}`
  card.status.textContent = STATUS_ICON[r.status]
  card.msg.textContent = r.status === 'working' ? 'Drawing…' : r.message ?? ''
  if (r.previewDataUrl) {
    const img = new Image()
    img.src = r.previewDataUrl
    card.strip = img
  }
  updateAdopt()
}
api.onPose(update)

function updateAdopt() {
  const all = [...cards.values()]
  const ready = all.length > 0 && all.every((c) => c.result.status === 'done' || c.result.status === 'flagged')
  $<HTMLButtonElement>('adopt').disabled = !ready
}

// Animate every preview strip at its own fps.
const FPS: Partial<Record<AnimName, number>> = { walk: 8, run: 12, jump: 8, pounce: 8, sleep: 2, sit: 3, idle: 4 }
function animatePreviews(now: number) {
  for (const [pose, c] of cards) {
    const img = c.strip
    const { frameW, frameH } = c.result
    if (!img?.complete || !frameW || !frameH) continue
    const frames = Math.round(img.width / frameW)
    const f = Math.floor((now / 1000) * (FPS[pose] ?? 6)) % frames
    const ctx = c.canvas.getContext('2d')!
    const scale = Math.max(1, Math.floor(Math.min(c.canvas.width / frameW, c.canvas.height / frameH)))
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, c.canvas.width, c.canvas.height)
    ctx.drawImage(img, f * frameW, 0, frameW, frameH,
      Math.floor((c.canvas.width - frameW * scale) / 2), c.canvas.height - frameH * scale, frameW * scale, frameH * scale)
  }
  requestAnimationFrame(animatePreviews)
}
requestAnimationFrame(animatePreviews)

// --------------------------------------------------------------------------------------- step 4: adopt

$('adopt').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('adopt')
  btn.disabled = true
  const usage = await call(api.adopt(), $('poses-error'))
  btn.disabled = false
  if (!usage) return
  $('done-title').textContent = `Welcome home, ${petName}!`
  $('usage').textContent = `Made with ${usage.imageCalls} image generations${usage.tokens ? ` (${usage.tokens.toLocaleString()} tokens)` : ''}.`
  show('done')
})

$('again').addEventListener('click', () => {
  photos = []
  renderThumbs()
  show('form')
})

show('form')
void refreshStatus()
