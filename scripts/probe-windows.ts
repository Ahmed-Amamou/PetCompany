/**
 * Prints the windows the pet can see and the perchable edges, without starting Electron.
 * Run on Windows: npx tsx scripts/probe-windows.ts
 */
import { listWindows } from '../src/main/win32/windows'

const wins = listWindows(new Set())
console.log(`${wins.length} windows (front-most first):`)
for (const w of wins) console.log(`  ${String(w.x).padStart(6)},${String(w.y).padStart(5)}  ${w.w}x${w.h}  ${w.title.slice(0, 60)}`)
