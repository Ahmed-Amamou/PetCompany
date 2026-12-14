# PetCompany

Turn 1 to 3 photos of your real pet into a pixel-art desktop buddy that lives on the bottom of your Windows screen.
It walks along the taskbar, climbs onto your windows, chases your cursor, can be picked up and thrown, and curls
up to sleep when you step away.

## Quick start (Windows)

The overlay is a native Windows app. If you code in WSL, mirror the repo to Windows first:

```bash
scripts/sync-windows.sh          # copies to C:\Users\<you>\PetCompany (skips node_modules/.git)
```

Then in **PowerShell**:

```powershell
cd "$env:USERPROFILE\PetCompany"
npm install
# if node_modules\electron\dist\electron.exe is missing:  node node_modules\electron\install.js
copy .env.example .env           # then put your OPENAI_API_KEY in it (or paste the key in the app)
npm run dev
```

A demo cat (Mochi) appears right away. On first launch the creator window opens; later you open it from the
tray icon → **Create a new pet…**

### Tray menu
Show/hide the pet · create a new pet · choose pet · size 1×–4× · fall asleep after 30 s – 10 min · quit.

### Interacting
- **Click** the pet to pet it (hearts; grumpy pets may not appreciate it).
- **Drag** it to pick it up by the scruff, then let go: it falls with gravity (throwing works too).
- Move the mouse fast near it: playful pets chase and pounce on the cursor.
- Clicks anywhere else go straight through to your apps.

## How a pet is made

```
photos + form ─► describe (vision model, JSON profile)
              ─► base sprite (image edit with the photos)        ◄─ owner approves or gives a hint
              ─► 11 pose sheets, 2×2 frames each (image edit with the base sprite as reference)
              ─► post-process: bg removal → frame detection → shared scale → 24-colour shared palette
              ─► sheet.png + manifest.json
```

- Prompts: `src/main/pipeline/prompts.ts` (style rules, pose table, species overrides such as dogs wagging instead of grooming).
- Consistency comes from repeating the same profile text in every prompt, using the approved base sprite as the only
  reference, and forcing every frame onto the base sprite's palette and scale.
- Models: `OPENAI_IMAGE_MODEL` (default `gpt-image-2.6-sunburst`), `OPENAI_TEXT_MODEL` (default `gpt-6.3-astra`).
  If one is unavailable the next one in `src/main/pipeline/openai.ts` is used.
- About 12 image calls per pet, plus auto-retries for sheets that fail validation.

Headless, for prompt tuning:

```bash
npx tsx scripts/generate-pet.ts cat1.jpg cat2.jpg --species cat --name Mochi --personality playful
npx tsx scripts/generate-pet.ts cat1.jpg --species cat --only base     # just the base sprite
```

## Layout

| Path | What |
| --- | --- |
| `src/main/index.ts` | app lifecycle, tray |
| `src/main/overlay.ts` | transparent, click-through, always-on-top window |
| `src/main/sensors.ts`, `surfaces.ts` | cursor, idle time, window top edges (with occlusion) |
| `src/main/win32/windows.ts` | Win32 window list through koffi (no native build) |
| `src/main/pipeline/*` | generation pipeline, no Electron imports (can move to a server) |
| `src/renderer/overlay/*` | sprite player, physics, behaviour brain, particles |
| `src/renderer/creator/*` | create-your-pet UI |
| `scripts/make-placeholder.ts` | draws the demo cat procedurally |

Pets are stored in `%APPDATA%\petcompany\pets\<id>\`.

## Development

```bash
npm run typecheck
npm test                 # post-processing and surface tests
npm run placeholder      # regenerate the demo cat
npm run dist             # Windows installer (electron-builder)
npx tsx scripts/probe-windows.ts   # (Windows) list the windows the pet can see
```

## Roadmap

- Accounts: Google / GitHub / email+password sign-in (Supabase Auth or Clerk) and a web version of the creator.
- Hosted generation backend (queue + storage) so users don't need their own OpenAI key; usage limits, payments.
- Sync pets across devices, multiple monitors, several pets at once, macOS build.
