import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSurfaces } from '../src/main/surfaces'

const display = { x: 0, y: 0, w: 1920, h: 1080 }

test('ground is always present at the taskbar line', () => {
  const s = computeSurfaces([], display, 1040)
  assert.deepEqual(s, [{ id: 'ground', kind: 'ground', x1: 0, x2: 1920, y: 1040, ox: 0 }])
})

test('a window in front cuts the top edge of a window behind it', () => {
  const s = computeSurfaces(
    [
      { id: 'front', x: 400, y: 100, w: 300, h: 600 },
      { id: 'back', x: 200, y: 300, w: 800, h: 400 }
    ],
    display,
    1040
  )
  const back = s.filter((x) => x.id === 'back').map((x) => [x.x1, x.x2])
  assert.deepEqual(back, [[200, 400], [700, 1000]])
})

test('maximised windows and tiny slivers are not perchable', () => {
  const s = computeSurfaces(
    [
      { id: 'front', x: 230, y: 100, w: 500, h: 600 },
      { id: 'max', x: 0, y: 0, w: 1920, h: 1040 },
      { id: 'sliver', x: 200, y: 300, w: 560, h: 200 }
    ],
    display,
    1040
  )
  assert.equal(s.some((x) => x.id === 'max'), false)
  // sliver: [200,230] is 30px (dropped), [730,760] is 30px (dropped)
  assert.equal(s.some((x) => x.id === 'sliver'), false)
})
