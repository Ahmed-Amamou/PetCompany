import { BrowserWindow, ipcMain, screen, type Display } from 'electron'
import type { OverlaySettings, PetAssets } from '../shared/types'
import { preloadPath, rendererPage } from './paths'
import { startSensors } from './sensors'

/**
 * A transparent, click-through, always-on-top window covering the primary display.
 * Clicks pass through everywhere except on the pet's own pixels (the renderer toggles that).
 */
export class Overlay {
  win: BrowserWindow
  private ready = false
  private wantVisible = true
  private loaded = false
  private pending: { assets?: PetAssets; settings?: OverlaySettings } = {}
  private stopSensors: () => void = () => {}

  constructor() {
    const d = screen.getPrimaryDisplay()
    this.win = new BrowserWindow({
      ...d.bounds,
      transparent: true,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      alwaysOnTop: true,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: preloadPath('overlay'),
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false
      }
    })
    this.win.setAlwaysOnTop(true, 'screen-saver')
    this.win.setIgnoreMouseEvents(true, { forward: true })

    ipcMain.on('overlay:interactive', (e, interactive: boolean) => {
      if (e.sender !== this.win.webContents) return
      this.win.setIgnoreMouseEvents(!interactive, { forward: true })
    })
    ipcMain.on('overlay:ready', (e) => {
      if (e.sender !== this.win.webContents) return
      this.ready = true
      if (this.pending.settings) this.win.webContents.send('overlay:settings', this.pending.settings)
      if (this.pending.assets) this.win.webContents.send('overlay:assets', this.pending.assets)
    })

    // The taskbar can pop above us when clicked; keep re-asserting our z-order.
    const keepOnTop = setInterval(() => !this.win.isDestroyed() && this.win.isVisible() && this.win.moveTop(), 2000)
    const fit = () => this.fitToDisplay()
    screen.on('display-metrics-changed', fit)
    screen.on('display-added', fit)
    screen.on('display-removed', fit)
    this.win.on('closed', () => { clearInterval(keepOnTop); this.stopSensors() })

    this.stopSensors = startSensors(this.win, () => screen.getPrimaryDisplay())
    void rendererPage(this.win, 'overlay').then(() => {
      this.loaded = true
      if (this.wantVisible) this.win.showInactive()
    })
  }

  display(): Display {
    return screen.getPrimaryDisplay()
  }

  private fitToDisplay() {
    if (!this.win.isDestroyed()) this.win.setBounds(this.display().bounds)
  }

  setAssets(assets: PetAssets) {
    this.pending.assets = assets
    if (this.ready) this.win.webContents.send('overlay:assets', assets)
  }

  setSettings(settings: OverlaySettings) {
    this.pending.settings = settings
    if (this.ready) this.win.webContents.send('overlay:settings', settings)
  }

  setVisible(visible: boolean) {
    this.wantVisible = visible
    if (!this.loaded) return
    if (visible) this.win.showInactive()
    else this.win.hide()
  }
}
