import type { Surface } from '../shared/types'

export interface Rect { x: number; y: number; w: number; h: number }

/** Window tops closer than this to the top of the screen (maximised windows) are not perchable. */
export const MIN_TOP = 40
const MIN_SEGMENT = 40

/**
 * Turns the z-ordered window list into standable top edges: the part of each window's top edge
 * that is not covered by a window in front of it.
 */
export function computeSurfaces(wins: (Rect & { id: string })[], display: Rect, workBottom: number): Surface[] {
  const surfaces: Surface[] = [{ id: 'ground', kind: 'ground', x1: 0, x2: display.w, y: workBottom, ox: 0 }]
  wins.forEach((win, i) => {
    const y = win.y
    if (y < MIN_TOP || y >= workBottom - 20) return
    let segs: [number, number][] = [[Math.max(0, win.x), Math.min(display.w, win.x + win.w)]]
    for (let j = 0; j < i && segs.length; j++) {
      const f = wins[j]
      if (!(f.y < y && f.y + f.h > y)) continue // front window does not cover this edge line
      const c1 = f.x
      const c2 = f.x + f.w
      segs = segs.flatMap(([a, b]): [number, number][] => {
        if (c2 <= a || c1 >= b) return [[a, b]]
        const parts: [number, number][] = []
        if (c1 > a) parts.push([a, c1])
        if (c2 < b) parts.push([c2, b])
        return parts
      })
    }
    for (const [x1, x2] of segs)
      if (x2 - x1 >= MIN_SEGMENT) surfaces.push({ id: win.id, kind: 'window', x1, x2, y, ox: win.x })
  })
  return surfaces
}

