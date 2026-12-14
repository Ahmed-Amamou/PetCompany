import { powerMonitor, screen, type BrowserWindow, type Display } from 'electron'
import { handleToId, listWindows, type NativeWindow } from './win32/windows'
import { computeSurfaces, type Rect } from './surfaces'

const CURSOR_MS = 33
const WINDOWS_MS = 250
const IDLE_MS = 1000

function toOverlay(w: NativeWindow, d: Display): Rect & { id: string } {
  // Win32 gives physical pixels; the overlay works in DIPs relative to the display origin.
  const r = process.platform === 'win32' ? screen.screenToDipRect(null, { x: w.x, y: w.y, width: w.w, height: w.h }) : { x: w.x, y: w.y, width: w.w, height: w.h }
  return { id: w.id, x: r.x - d.bounds.x, y: r.y - d.bounds.y, w: r.width, h: r.height }
}

/** Streams cursor, window surfaces and user-idle time to the overlay renderer. */
export function startSensors(win: BrowserWindow, getDisplay: () => Display): () => void {
  const selfId = handleToId(win.getNativeWindowHandle())
  let lastCursor = ''
  let lastSurfaces = ''
  const send = (ch: string, v: unknown) => !win.isDestroyed() && win.webContents.send(ch, v)

  const cursorTimer = setInterval(() => {
    const d = getDisplay()
    const p = screen.getCursorScreenPoint()
    const key = `${p.x},${p.y}`
    if (key === lastCursor) return
    lastCursor = key
    send('sensor:cursor', { x: p.x - d.bounds.x, y: p.y - d.bounds.y })
  }, CURSOR_MS)

  const windowsTimer = setInterval(() => {
    const d = getDisplay()
    let wins: NativeWindow[] = []
    try { wins = listWindows(new Set([selfId])) } catch (err) { console.warn('[sensors] listWindows failed', err) }
    const rel = wins.map((w) => toOverlay(w, d))
    const surfaces = computeSurfaces(rel, { x: 0, y: 0, w: d.bounds.width, h: d.bounds.height }, d.workArea.y + d.workArea.height - d.bounds.y)
    const key = JSON.stringify(surfaces)
    if (key === lastSurfaces) return
    lastSurfaces = key
    send('sensor:surfaces', surfaces)
  }, WINDOWS_MS)

  const idleTimer = setInterval(() => send('sensor:idle', powerMonitor.getSystemIdleTime()), IDLE_MS)

  return () => {
    clearInterval(cursorTimer)
    clearInterval(windowsTimer)
    clearInterval(idleTimer)
  }
}
