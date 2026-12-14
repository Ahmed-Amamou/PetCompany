import { contextBridge, ipcRenderer } from 'electron'
import type { PetApi } from '../shared/api'

const on = (channel: string) => (cb: (v: any) => void) => {
  ipcRenderer.on(channel, (_e, v) => cb(v))
}

const api: PetApi = {
  ready: () => ipcRenderer.send('overlay:ready'),
  setInteractive: (interactive) => ipcRenderer.send('overlay:interactive', interactive),
  onAssets: on('overlay:assets'),
  onSettings: on('overlay:settings'),
  onCursor: on('sensor:cursor'),
  onSurfaces: on('sensor:surfaces'),
  onIdle: on('sensor:idle')
}

contextBridge.exposeInMainWorld('petApi', api)
