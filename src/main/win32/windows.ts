import koffi from 'koffi'

/** A visible top-level window, in physical screen pixels. */
export interface NativeWindow {
  id: string
  title: string
  x: number
  y: number
  w: number
  h: number
}

const GW_HWNDNEXT = 2
const GWL_EXSTYLE = -20
const WS_EX_TOOLWINDOW = 0x80
const DWMWA_EXTENDED_FRAME_BOUNDS = 9
const DWMWA_CLOAKED = 14
/** Shell windows that are never something a pet should stand on. */
const IGNORED_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'NotifyIconOverflowWindow'])

type Fn = (...args: any[]) => any
interface Api {
  GetTopWindow: Fn
  GetWindow: Fn
  IsWindowVisible: Fn
  IsIconic: Fn
  GetWindowRect: Fn
  GetWindowTextLengthW: Fn
  GetWindowTextW: Fn
  GetClassNameW: Fn
  GetWindowLongPtrW: Fn
  DwmGetWindowAttribute: Fn
}

let api: Api | null | undefined

function load(): Api | null {
  if (api !== undefined) return api
  if (process.platform !== 'win32') return (api = null)
  try {
    const user32 = koffi.load('user32.dll')
    const dwm = koffi.load('dwmapi.dll')
    koffi.pointer('HWND', koffi.opaque())
    koffi.struct('RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' })
    api = {
      GetTopWindow: user32.func('HWND __stdcall GetTopWindow(HWND hWnd)'),
      GetWindow: user32.func('HWND __stdcall GetWindow(HWND hWnd, uint32_t uCmd)'),
      IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(HWND hWnd)'),
      IsIconic: user32.func('bool __stdcall IsIconic(HWND hWnd)'),
      GetWindowRect: user32.func('bool __stdcall GetWindowRect(HWND hWnd, _Out_ RECT *lpRect)'),
      GetWindowTextLengthW: user32.func('int __stdcall GetWindowTextLengthW(HWND hWnd)'),
      GetWindowTextW: user32.func('int __stdcall GetWindowTextW(HWND hWnd, void *lpString, int nMaxCount)'),
      GetClassNameW: user32.func('int __stdcall GetClassNameW(HWND hWnd, void *lpClassName, int nMaxCount)'),
      GetWindowLongPtrW: user32.func('intptr_t __stdcall GetWindowLongPtrW(HWND hWnd, int nIndex)'),
      DwmGetWindowAttribute: dwm.func('int32_t __stdcall DwmGetWindowAttribute(HWND hwnd, uint32_t attr, void *pv, uint32_t cb)')
    }
  } catch (err) {
    console.warn('[win32] could not load user32/dwmapi, window climbing disabled', err)
    api = null
  }
  return api
}

function readWide(fn: Fn, hwnd: unknown, max: number): string {
  const buf = Buffer.alloc(max * 2)
  const n = fn(hwnd, buf, max)
  return buf.toString('utf16le', 0, Math.max(0, n) * 2)
}

/**
 * Lists visible, non-minimised, titled top-level windows, front-most first (z-order).
 * Returns [] on non-Windows platforms.
 */
export function listWindows(excludeIds: Set<string>): NativeWindow[] {
  const a = load()
  if (!a) return []
  const out: NativeWindow[] = []
  const rectBuf = Buffer.alloc(16)
  const cloakBuf = Buffer.alloc(4)
  let hwnd = a.GetTopWindow(null)
  for (let guard = 0; hwnd && guard < 1000; guard++, hwnd = a.GetWindow(hwnd, GW_HWNDNEXT)) {
    const id = koffi.address(hwnd).toString()
    if (excludeIds.has(id)) continue
    if (!a.IsWindowVisible(hwnd) || a.IsIconic(hwnd)) continue
    if (a.GetWindowTextLengthW(hwnd) === 0) continue
    const exStyle = Number(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE))
    if (exStyle & WS_EX_TOOLWINDOW) continue
    if (IGNORED_CLASSES.has(readWide(a.GetClassNameW, hwnd, 256))) continue
    if (a.DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, cloakBuf, 4) === 0 && cloakBuf.readInt32LE(0) !== 0) continue

    let left: number, top: number, right: number, bottom: number
    // Extended frame bounds exclude the invisible resize borders Windows 10/11 add around windows.
    if (a.DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, rectBuf, 16) === 0) {
      left = rectBuf.readInt32LE(0); top = rectBuf.readInt32LE(4); right = rectBuf.readInt32LE(8); bottom = rectBuf.readInt32LE(12)
    } else {
      const r: { left: number; top: number; right: number; bottom: number } = { left: 0, top: 0, right: 0, bottom: 0 }
      if (!a.GetWindowRect(hwnd, r)) continue
      ;({ left, top, right, bottom } = r)
    }
    if (right - left < 50 || bottom - top < 30) continue
    out.push({ id, title: readWide(a.GetWindowTextW, hwnd, 256), x: left, y: top, w: right - left, h: bottom - top })
  }
  return out
}

/** Converts Electron's native window handle buffer to the same id format as listWindows(). */
export function handleToId(handle: Buffer): string {
  return (handle.length >= 8 ? handle.readBigUInt64LE(0) : BigInt(handle.readUInt32LE(0))).toString()
}
