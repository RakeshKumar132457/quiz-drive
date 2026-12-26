# Quiz Drive

A minimalist **3D Visual Road-Sign & Rapid-Recall Simulator** built with **TypeScript**, **Three.js**, **Chart.js**, and **Vite**.

## Features

- **Answers Live on the 3D Highway**
  - High-DPI (`1024×512`, `fog: false`, `toneMapped: false`) 3D answer billboards hang from highway gantries directly over each lane (positioned cleanly below the top Question Card), paired with lane-coloured asphalt guide carpets and a synchronized bottom thumb-zone lane dock.
  - **Reading-time-scaled gate distance**: Gate spawn distance adapts automatically to prompt + option word count and your chosen pace (`Relaxed`, `Normal`, `Turbo`).
  - **Physical gate consequences**: Crossing the right lane triggers emerald bursts, turbo exhaust flames, and a `+20` speed bonus when holding Gas; hitting a wrong lane swings the struck barrier plate open on its 3D hinge with red edge flash, wobble, and camera shake.
- **Open-Source 3D Ferrari 458 Italia + Free-Orbit Camera (`OrbitControls`)**
  - Official Three.js `ferrari.glb` model with bundled Draco WASM decoding, `RoomEnvironment` PBR clearcoat reflections, ambient-occlusion contact shadow, spinning/steering wheels, and 5 metallic paint finishes.
  - **Chase** and **Orbit** camera presets (`C`), both freely drag-rotatable 360° with aspect-adaptive portrait framing for phones.
- **Fixed-Timestep Simulation & Offline-Ready Assets**
  - Deterministic **60 Hz fixed-timestep** game loop so driving speed stays identical regardless of monitor refresh rate or device FPS, plus automatic WebGL idle while any modal `<dialog>` is open.
  - Self-hosted `Plus Jakarta Sans` & `JetBrains Mono` variable `.woff2` fonts — zero external font requests.
- **Study & Practice Tools**
  - **Visual Road Rules & Signs**: Vector SVG road signs rendered alongside driving-theory questions.
  - **Verified Multi-Format Card Importer**: Paste notes or upload `.csv`, `.tsv` (Excel / Sheets / Anki), or `.json` files with a live 6-rule card verification preview.
  - **Zero-Backend Shareable Links (`#deck=...`)**, **"Retry Missed Only"** drill, **Chart.js** response-speed breakdown, and safe RFC-4180 CSV export.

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

- **Ferrari 458 Italia 3D Model (`ferrari.glb` & `ferrari_ao.png`)**: Created by [vicent091036](https://sketchfab.com/models/57bf6cc56931426e87494f554df1dab6) and distributed in the official [Three.js](https://threejs.org/) examples.
