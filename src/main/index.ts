import { app, dialog, Menu, nativeImage, Notification, Tray, type MenuItemConstructorOptions } from 'electron'
import { config as loadEnv } from 'dotenv'
import { promises as fs } from 'node:fs'
import { basename, join } from 'node:path'
import type { PetAssets } from '../shared/types'
import { Creator } from './creator'
import { Overlay } from './overlay'
import { petsDir, resourcesDir } from './paths'
import { exportPet, importPet, PET_EXT } from './pipeline/petfile'
import { loadAssetsFromDir, PetStore } from './pipeline/store'
import { BUILTIN_PET, getSettings, updateSettings } from './settings'

// override: a project .env must win over a stale system-wide OPENAI_API_KEY
loadEnv({ path: join(app.getAppPath(), '.env'), quiet: true, override: true })

if (!app.requestSingleInstanceLock()) app.quit()

let tray: Tray | null = null
let overlay: Overlay
let creator: Creator
const store = new PetStore(petsDir())

async function loadPet(id: string): Promise<PetAssets> {
  try {
    return await loadAssetsFromDir(petDir(id))
  } catch (err) {
    console.warn(`[app] could not load pet ${id}, using the built-in one`, err)
    updateSettings({ activePetId: BUILTIN_PET })
    return loadAssetsFromDir(join(resourcesDir(), 'placeholder'))
  }
}

async function activatePet(id: string) {
  updateSettings({ activePetId: id })
  overlay.setAssets(await loadPet(id))
  await rebuildTray()
}

function petDir(id: string) {
  return id === BUILTIN_PET ? join(resourcesDir(), 'placeholder') : store.dir(id)
}

/** Pets shipped with the app (resources/pets/*.pet) are (re)installed on every start under a fixed id. */
async function installBundledPets(): Promise<string[]> {
  const dir = join(resourcesDir(), 'pets')
  const files = (await fs.readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(`.${PET_EXT}`)).sort()
  const ids: string[] = []
  for (const f of files) {
    const id = `bundled-${basename(f, `.${PET_EXT}`).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
    try {
      await importPet(store, await fs.readFile(join(dir, f)), id)
      ids.push(id)
    } catch (err) {
      console.warn(`[app] bundled pet ${f} is invalid`, err)
    }
  }
  return ids
}

function notify(title: string, body: string) {
  if (Notification.isSupported()) new Notification({ title, body, icon: join(resourcesDir(), 'icon.png') }).show()
}

/** Imports a .pet file (from the tray, a double-click or drag onto the app icon) and shows it. */
async function openPetFile(path: string) {
  try {
    const id = await importPet(store, await fs.readFile(path))
    await activatePet(id)
    if (!getSettings().visible) {
      updateSettings({ visible: true })
      overlay.setVisible(true)
    }
    const { manifest } = await loadAssetsFromDir(store.dir(id))
    notify(`${manifest.name} moved in!`, 'Look at the bottom of your screen. Switch pets any time from the tray icon.')
  } catch (err) {
    dialog.showErrorBox('Could not open this pet', err instanceof Error ? err.message : String(err))
  }
}

async function importFromDialog() {
  const r = await dialog.showOpenDialog({ title: 'Import a pet', filters: [{ name: 'PetCompany pet', extensions: [PET_EXT] }], properties: ['openFile'] })
  if (!r.canceled && r.filePaths[0]) await openPetFile(r.filePaths[0])
}

async function exportActivePet() {
  const id = getSettings().activePetId
  const { manifest } = await loadPet(id)
  const r = await dialog.showSaveDialog({
    title: `Export ${manifest.name}`,
    defaultPath: join(app.getPath('desktop'), `${manifest.name.replace(/[^\w -]+/g, '') || 'pet'}.${PET_EXT}`),
    filters: [{ name: 'PetCompany pet', extensions: [PET_EXT] }]
  })
  if (r.canceled || !r.filePath) return
  await fs.writeFile(r.filePath, await exportPet(petDir(id)))
  notify(`${manifest.name} is ready to share`, `Send ${basename(r.filePath)} to a friend: they double-click it (or use Import pet…) to adopt.`)
}

const petFileArg = (argv: string[]) => argv.find((a) => a.toLowerCase().endsWith(`.${PET_EXT}`))

function pushSettings() {
  const s = getSettings()
  overlay.setSettings({ scale: s.scale, sleepAfterSec: s.sleepAfterSec })
}

async function rebuildTray() {
  const s = getSettings()
  const pets = [{ id: BUILTIN_PET, name: 'Mochi (demo cat)' }, ...(await store.list())]
  const template: MenuItemConstructorOptions[] = [
    {
      label: s.visible ? 'Hide pet' : 'Show pet',
      click: () => {
        const visible = !getSettings().visible
        updateSettings({ visible })
        overlay.setVisible(visible)
        void rebuildTray()
      }
    },
    { label: 'Create a new pet…', click: () => creator.open() },
    { label: 'Import pet…', click: () => void importFromDialog() },
    { label: 'Export current pet…', click: () => void exportActivePet() },
    { type: 'separator' },
    {
      label: 'Choose pet',
      submenu: pets.map((p) => ({ label: p.name, type: 'radio', checked: p.id === s.activePetId, click: () => void activatePet(p.id) }))
    },
    {
      label: 'Size',
      submenu: [1, 2, 3, 4].map((n) => ({
        label: `${n}×`, type: 'radio', checked: s.scale === n,
        click: () => { updateSettings({ scale: n }); pushSettings() }
      }))
    },
    {
      label: 'Fall asleep after',
      submenu: [30, 60, 120, 300, 600].map((sec) => ({
        label: sec < 60 ? `${sec} seconds` : `${sec / 60} minute${sec > 60 ? 's' : ''}`,
        type: 'radio', checked: s.sleepAfterSec === sec,
        click: () => { updateSettings({ sleepAfterSec: sec }); pushSettings() }
      }))
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]
  tray?.setContextMenu(Menu.buildFromTemplate(template))
}

app.whenReady().then(async () => {
  overlay = new Overlay()
  creator = new Creator(store, (id) => void activatePet(id))

  const icon = nativeImage.createFromPath(join(resourcesDir(), 'tray.png'))
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon)
  tray.setToolTip('PetCompany')
  tray.on('click', () => tray?.popUpContextMenu())

  const bundled = await installBundledPets()
  const firstRun = !getSettings().firstRunDone
  // Early users get the bundled pet straight away; the creator only opens first when there is none.
  if (firstRun) updateSettings({ firstRunDone: true, ...(bundled.length ? { activePetId: bundled[0] } : {}) })
  const s = getSettings()
  pushSettings()
  overlay.setAssets(await loadPet(s.activePetId))
  overlay.setVisible(s.visible)
  await rebuildTray()

  const fileArg = petFileArg(process.argv)
  if (fileArg) await openPetFile(fileArg)
  else if (firstRun && !bundled.length) creator.open()
})

app.on('second-instance', (_e, argv) => {
  const fileArg = petFileArg(argv)
  if (fileArg) void openPetFile(fileArg)
  else creator?.open()
})
// A tray app keeps running when the creator window closes.
app.on('window-all-closed', () => {})
