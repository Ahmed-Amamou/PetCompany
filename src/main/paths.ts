import { app } from 'electron'
import { join } from 'node:path'

/** Bundled resources: the repo's resources/ folder in dev, <install>/resources/resources when packaged. */
export const resourcesDir = () => (app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources'))

export const petsDir = () => join(app.getPath('userData'), 'pets')

/** URL or file for a renderer page, depending on dev server vs built output. */
export function rendererPage(win: Electron.BrowserWindow, name: 'overlay' | 'creator'): Promise<void> {
  const dev = process.env.ELECTRON_RENDERER_URL
  return dev ? win.loadURL(`${dev}/${name}/index.html`) : win.loadFile(join(__dirname, `../renderer/${name}/index.html`))
}

export const preloadPath = (name: 'overlay' | 'creator') => join(__dirname, `../preload/${name}.js`)
