# Quiz Drive

A minimalist **3D Visual Road-Sign & Rapid-Recall Simulator** built with **TypeScript**, **Three.js**, **Chart.js**, and **Vite**.

## Features

- **Real Open-Source 3D Ferrari 458 Italia + PBR Reflections**
  - Renders the official Three.js `ferrari.glb` model with `DRACOLoader`, `RoomEnvironment` PBR studio reflections, soft ambient-occlusion contact shadow, spinning/steering wheels, and 5 instant metallic paint finishes.
  - Falls back cleanly to a sculpted procedural GT rig and 2D Canvas renderer if WebGL or GLB loading is unavailable.
- **360° Click-and-Drag CRPG / Showcase Camera (`OrbitControls`)**
  - Drag anywhere on the canvas to rotate freely around the car (and scroll to zoom), both in the lobby and while driving.
  - Cycle presets anytime with **`C`**: **Orbit 3/4**, **Chase**, and **Hood View**.
- **Genuine Study Utility**
  - **Visual Road Rules & Signs Test**: Authentic vector SVG road signs displayed right beside each question to practice driving theory & road signs visually.
  - **Relaxed / Normal / Turbo Pace + Hold Gas (`W` / `↑` / `Space`)**: Pick `Relaxed` for calm reading, or hold Gas once you lock in your lane to blast through the gate (`+20` speed bonus).
  - **Verified Card Importer (CSV / TSV / JSON / Quick Paste)**: Paste study notes or upload `.csv`, `.tsv` (Excel / Google Sheets / Anki), or `.json` files with a live 6-rule card validation preview (schema, prompt length, 3D signboard option fit, distinct options, flexible answer keys `1–3` / `A–C` / exact text, and duplicate detection).
  - **Zero-Backend Shareable Links (`#deck=...`)**: Copy a self-contained URL hash to share custom quiz decks directly with friends or teammates.
  - **Spaced-Repetition "Retry Missed Only" + Chart.js Analytics**: Immediately re-drill only missed questions, inspect response speed per gate, review explanations, and export RFC-4180 CSV reports.
- **3 Live Highway Themes (`T`) & Minimal Automotive Glass UI**
  - Switch live between **Sunset Coast**, **Midnight Neon**, and **Canyon Day** with mathematically guaranteed zero-clipping distant terrain (`computeSceneryCenterX`).

## Development

```bash
npm install
npm run dev
```

### Scripts

- `npm run typecheck` — strict TypeScript check (`tsc --noEmit`)
- `npm run test` — run Vitest unit tests
- `npm run build` — production build (`tsc && vite build`)
- `npm run preview` — preview the production bundle locally

## Credits

- **Ferrari 458 Italia 3D Model (`ferrari.glb` & `ferrari_ao.png`)**: Originally created by [vicent091036](https://sketchfab.com/models/57bf6cc56931426e87494f554df1dab6) and distributed in the official [Three.js](https://threejs.org/) examples.
