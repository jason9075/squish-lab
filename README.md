# Squish Lab

**Try it: https://jason9075.github.io/squish-lab/**

Learn the Material Point Method by squishing jelly, scooping snow and splashing water.
An interactive 2D explicit MLS-MPM simulation that shows how particles and the background grid trade mass, momentum and stress.
The page opens on **seven short lessons** (English / 繁體中文). Each sets up its own scene, shows only the controls it needs,
and notices when you have done its task. Link to one with `#lesson-3`. The **Playground** tab has everything:
you can step one phase at a time (P2G → Grid → G2P), inspect a single particle's B-spline weights and deformation gradient,
color the material by speed, volume ratio J or plastic Jp, drop it onto obstacle presets,
and push it around with rigid utensils (rod, spatula, fork, spoon).
Switch the look to **Realistic** (V) to melt the particles into water, jelly and snow. Press 💡 for all the math.

```sh
direnv allow        # or: nix develop
just install
just dev            # http://localhost:8080
just test           # headless checks of the MPM core and the lessons
just build          # → dist/
```

Pushing to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`.
In the repo settings, set Pages → Source to **GitHub Actions**. If the repo is not named `squish-lab`, change `base` in `vite.config.js`.

| File | What it does |
|---|---|
| `src/mpm.js` | Simulation core: P2G / grid update / G2P on flat typed arrays, no dependencies |
| `src/scenes.js` | Preset initial conditions |
| `src/colliders.js` | Utensil and obstacle shapes (signed distance fields) |
| `src/main.js` | Wiring: creates the simulator, the views and the UI, runs the frame loop |
| `src/render/` | Renderer, camera and ruler (`stage.js`), palette, point and line layers |
| `src/views/` | One module per thing drawn: particles, realistic surface, grid, selection, colliders |
| `src/ui/` | Pointer input, side panel and keyboard, lesson panel, stats and inspector, the 💡 modal, saved preferences |
| `src/lessons.js` | The guided lessons: text, scene setup, task checks, live figures (no DOM) |
| `src/explain.js` | Content of the 💡 math modal |

Each view exports `create…View(ctx)` returning `{ update() }`, which refills its GPU buffers from the
simulator on frames where something changed. To add a visualization, add a module there and list it in `main.js`.
