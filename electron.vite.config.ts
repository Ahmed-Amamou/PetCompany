import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: resolve('src/main/index.ts') },
        external: ['sharp', 'koffi']
      }
    }
  },
  preload: {
    build: {
      rollupOptions: {
        input: {
          overlay: resolve('src/preload/overlay.ts'),
          creator: resolve('src/preload/creator.ts')
        }
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    build: {
      rollupOptions: {
        input: {
          overlay: resolve('src/renderer/overlay/index.html'),
          creator: resolve('src/renderer/creator/index.html')
        }
      }
    }
  }
})
