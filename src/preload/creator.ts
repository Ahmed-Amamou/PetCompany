import { contextBridge, ipcRenderer } from 'electron'
import type { CreatorApi } from '../shared/api'

const api: CreatorApi = {
  status: () => ipcRenderer.invoke('creator:status'),
  setKey: (key) => ipcRenderer.invoke('creator:setKey', key),
  start: (form, photos) => ipcRenderer.invoke('creator:start', form, photos),
  describe: () => ipcRenderer.invoke('creator:describe'),
  base: (tweak) => ipcRenderer.invoke('creator:base', tweak),
  allPoses: () => ipcRenderer.invoke('creator:allPoses'),
  pose: (pose, tweak) => ipcRenderer.invoke('creator:pose', pose, tweak),
  adopt: () => ipcRenderer.invoke('creator:adopt'),
  onPose: (cb) => {
    ipcRenderer.on('creator:pose-update', (_e, r) => cb(r))
  }
}

contextBridge.exposeInMainWorld('creatorApi', api)
