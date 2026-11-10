# mpm-vis

An interactive 2D explicit MLS-MPM playground. It shows how particles and the background grid trade mass, momentum and stress.
You can step one phase at a time (P2G → Grid → G2P), inspect a single particle's B-spline weights and deformation gradient,
color the material by speed, volume ratio J or plastic Jp, drop it onto obstacle presets,
and push it around with rigid utensils (rod, spatula, fork, spoon). Press 💡 for the math (English / 繁體中文).

```sh
direnv allow        # or: nix develop
just install
just dev            # http://localhost:8080
just test           # headless check of the MPM core
just build          # → dist/
```

Pushing to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`.
In the repo settings, set Pages → Source to **GitHub Actions**. If the repo is not named `mpm-vis`, change `base` in `vite.config.js`.

| File | What it does |
|---|---|
| `src/mpm.js` | Simulation core: P2G / grid update / G2P on flat typed arrays, no dependencies |
| `src/scenes.js` | Preset initial conditions |
| `src/colliders.js` | Utensil and obstacle shapes (signed distance fields) |
| `src/main.js` | Three.js rendering, UI, mouse tools, inspector |
| `src/explain.js` | Content of the 💡 math modal |
