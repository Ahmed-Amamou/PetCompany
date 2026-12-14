import { BrowserWindow, ipcMain } from 'electron'
import type { CreatorStatus, Result } from '../shared/api'
import type { AnimName, PetForm } from '../shared/types'
import { PetJob } from './pipeline/job'
import { explainError, makeClient, modelConfigFromEnv } from './pipeline/openai'
import type { PetStore } from './pipeline/store'
import { preloadPath, rendererPage } from './paths'
import { getApiKey, saveApiKey } from './settings'

async function safe<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (err) {
    console.error('[creator]', err)
    return { ok: false, error: explainError(err) }
  }
}

/** The "create your pet" window and the IPC handlers that drive the generation pipeline. */
export class Creator {
  private win: BrowserWindow | null = null
  private job: PetJob | null = null
  private cfg = modelConfigFromEnv()

  constructor(private store: PetStore, private onAdopt: (petId: string) => void) {
    const currentJob = () => {
      if (!this.job) throw new Error('Start a new pet first')
      return this.job
    }
    ipcMain.handle('creator:status', (): CreatorStatus => {
      const { key, fromEnv } = getApiKey()
      return { hasKey: !!key, keyFromEnv: fromEnv, imageModel: this.cfg.imageModel, textModel: this.cfg.textModel }
    })
    ipcMain.handle('creator:setKey', (_e, key: string) =>
      safe(async () => {
        if (!/^sk-[\w-]{20,}$/.test(key.trim())) throw new Error('That does not look like an OpenAI API key (it starts with sk-)')
        saveApiKey(key)
      })
    )
    ipcMain.handle('creator:start', (_e, form: PetForm, photos: { name: string; data: Uint8Array }[]) =>
      safe(async () => {
        const { key } = getApiKey()
        if (!key) throw new Error('Add your OpenAI API key first')
        this.job = await PetJob.create(this.store, makeClient(key), this.cfg, form, photos.map((p) => p.data))
        return this.job.id
      })
    )
    ipcMain.handle('creator:describe', () => safe(() => currentJob().describe()))
    ipcMain.handle('creator:base', (_e, tweak?: string) => safe(() => currentJob().base(tweak)))
    ipcMain.handle('creator:allPoses', (e) =>
      safe(() => currentJob().allPoses((r) => !e.sender.isDestroyed() && e.sender.send('creator:pose-update', r)))
    )
    ipcMain.handle('creator:pose', (_e, pose: AnimName, tweak?: string) => safe(() => currentJob().pose(pose, tweak)))
    ipcMain.handle('creator:adopt', () =>
      safe(async () => {
        const job = currentJob()
        await job.adopt()
        this.onAdopt(job.id)
        return { ...job.usage }
      })
    )
  }

  open() {
    if (this.win && !this.win.isDestroyed()) {
      this.win.show()
      this.win.focus()
      return
    }
    this.win = new BrowserWindow({
      width: 1040,
      height: 800,
      minWidth: 760,
      minHeight: 600,
      title: 'PetCompany: create your pet',
      autoHideMenuBar: true,
      backgroundColor: '#1d1726',
      webPreferences: { preload: preloadPath('creator'), contextIsolation: true, sandbox: true }
    })
    void rendererPage(this.win, 'creator')
  }
}
