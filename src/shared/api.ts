import type { AnimName, OverlaySettings, PetAssets, PetForm, PetProfile, PoseResult, Surface } from './types'

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

/** Exposed to the overlay renderer as window.petApi */
export interface PetApi {
  ready(): void
  setInteractive(interactive: boolean): void
  onAssets(cb: (a: PetAssets) => void): void
  onSettings(cb: (s: OverlaySettings) => void): void
  onCursor(cb: (p: { x: number; y: number }) => void): void
  onSurfaces(cb: (s: Surface[]) => void): void
  onIdle(cb: (idleSec: number) => void): void
}

export interface CreatorStatus {
  hasKey: boolean
  keyFromEnv: boolean
  imageModel: string
  textModel: string
}

/** Exposed to the creator renderer as window.creatorApi */
export interface CreatorApi {
  status(): Promise<CreatorStatus>
  setKey(key: string): Promise<Result<void>>
  start(form: PetForm, photos: { name: string; data: Uint8Array }[]): Promise<Result<string>>
  describe(): Promise<Result<PetProfile>>
  base(tweak?: string): Promise<Result<{ raw: string; sprite: string }>>
  allPoses(): Promise<Result<void>>
  pose(pose: AnimName, tweak?: string): Promise<Result<PoseResult>>
  adopt(): Promise<Result<{ imageCalls: number; tokens: number }>>
  onPose(cb: (r: PoseResult) => void): void
}

declare global {
  interface Window {
    petApi: PetApi
    creatorApi: CreatorApi
  }
}
