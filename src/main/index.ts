import { app, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron'
import { config as loadEnv } from 'dotenv'
import { join } from 'node:path'
import type { PetAssets } from '../shared/types'
import { Creator } from './creator'
import { Overlay } from './overlay'
import { petsDir, resourcesDir } from './paths'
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
  const dir = id === BUILTIN_PET ? join(resourcesDir(), 'placeholder') : store.dir(id)
  try {
    return await loadAssetsFromDir(dir)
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

  const s = getSettings()
  pushSettings()
  overlay.setAssets(await loadPet(s.activePetId))
  overlay.setVisible(s.visible)
  await rebuildTray()

  if (!s.firstRunDone) {
    updateSettings({ firstRunDone: true })
    creator.open()
  }
})

app.on('second-instance', () => creator?.open())
// A tray app keeps running when the creator window closes.
app.on('window-all-closed', () => {})
