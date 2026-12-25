import * as THREE from 'three';
import { PAL, MAT_COLOR } from '../render/palette.js';
import { makePoints, makeLines, setLoop } from '../render/layers.js';

export const MAX_N = 96; // finest grid offered in the Grid menu; layer buffers are sized for it

/** Everything drawn on the background grid: walls, grid lines, node mass, velocity arrows, cells. */
export function createGridView({ sim, ui, stage }) {
  const { scene } = stage;
  const wallLine = makeLines(scene, 8, PAL.overlay1, 1, -1, THREE.LineLoop);
  const gridLines = makeLines(scene, 2 * 2 * (MAX_N + 1), PAL.text, 0.2, 0);
  const massLayer = makePoints(scene, MAX_N * MAX_N, false, 1);
  // Cells view: one square per grid cell, like a 2-D voxel map (drawn under the particles)
  const cellLayer = makePoints(scene, MAX_N * MAX_N, false, 1);
  const cellCount = new Uint16Array(MAX_N * MAX_N * 3);
  const arrowLayer = makeLines(scene, MAX_N * MAX_N * 6, PAL.yellow, 0.85, 4);
  const vtmp = [0, 0];

  /** Rebuild the geometry that depends on the grid resolution. */
  function rebuild() {
    const { n, dx } = sim;
    let k = 0;
    const P = gridLines.pos;
    for (let i = 0; i <= n; i++) {
      const t = i * dx;
      P[k++] = t; P[k++] = 0; P[k++] = 0; P[k++] = t; P[k++] = 1; P[k++] = 0;
      P[k++] = 0; P[k++] = t; P[k++] = 0; P[k++] = 1; P[k++] = t; P[k++] = 0;
    }
    gridLines.geo.attributes.position.needsUpdate = true;
    gridLines.geo.setDrawRange(0, k / 3);
    // denser grids get fainter lines so the material stays readable
    gridLines.mat.opacity = 0.2 * Math.sqrt(64 / n);
    // the walls: 3 cells thick, where the boundary conditions act
    const w = 3 * dx;
    setLoop(wallLine, [[w, w], [1 - w, w], [1 - w, 1 - w], [w, 1 - w]]);
    // nodes sit on the grid line crossings, cells half a cell off them; neither moves
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const idx = j * n + i;
        massLayer.pos[3 * idx] = i * dx; massLayer.pos[3 * idx + 1] = j * dx;
        cellLayer.pos[3 * idx] = (i + 0.5) * dx; cellLayer.pos[3 * idx + 1] = (j + 0.5) * dx;
      }
    for (const l of [massLayer, cellLayer]) {
      l.geo.attributes.position.needsUpdate = true;
      l.geo.setDrawRange(0, n * n);
    }
  }

  function updateMass(strong) {
    const { n, dx, gm, pMass } = sim;
    const C = massLayer.col;
    const ref = 4 * pMass; // a node fully inside the material carries ~4 particles' worth
    for (let idx = 0; idx < n * n; idx++) {
      const a = Math.min(1, gm[idx] / ref);
      C[4 * idx] = 0.53; C[4 * idx + 1] = 0.75; C[4 * idx + 2] = 0.82;
      C[4 * idx + 3] = a > 0 ? (strong ? 0.15 + 0.75 * a : 0.08 + 0.2 * a) : 0;
    }
    massLayer.geo.attributes.rgba.needsUpdate = true;
    massLayer.mat.uniforms.uSize.value = stage.pxPerUnit * dx * (strong ? 0.8 : 0.55);
  }

  function updateArrows() {
    const { n, dx, gm } = sim;
    const P = arrowLayer.pos;
    // zoomed in, keep each arrow inside its own cell and give it a head
    const zoomed = stage.focus?.size <= 0.3;
    const scale = zoomed ? 0.25 * dx : 0.05, maxLen = (zoomed ? 0.85 : 2.5) * dx;
    let k = 0;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const idx = j * n + i;
        if (gm[idx] <= 0) continue;
        sim.nodeVelocity(idx, vtmp);
        let lx = vtmp[0] * scale, ly = vtmp[1] * scale;
        const L = Math.hypot(lx, ly);
        if (L < 1e-5) continue;
        if (L > maxLen) { lx *= maxLen / L; ly *= maxLen / L; }
        const x = i * dx, y = j * dx;
        P[k++] = x; P[k++] = y; P[k++] = 0;
        P[k++] = x + lx; P[k++] = y + ly; P[k++] = 0;
        if (!zoomed) continue;
        for (const s of [-0.18, 0.18]) {
          P[k++] = x + lx; P[k++] = y + ly; P[k++] = 0;
          P[k++] = x + 0.7 * lx - s * ly; P[k++] = y + 0.7 * ly + s * lx; P[k++] = 0;
        }
      }
    arrowLayer.geo.attributes.position.needsUpdate = true;
    arrowLayer.geo.setDrawRange(0, k / 3);
  }

  // Occupancy per cell: how many particles of each material sit in it. At rest a cell holds 4 particles,
  // so the fill fades in from 1 to 4; the color is the material with the most particles in the cell.
  function updateCells() {
    const { n, dx, count, px, py, mat } = sim;
    const inv = 1 / dx;
    cellCount.fill(0, 0, n * n * 3);
    for (let p = 0; p < count; p++) {
      const i = Math.min(n - 1, Math.max(0, Math.floor(px[p] * inv)));
      const j = Math.min(n - 1, Math.max(0, Math.floor(py[p] * inv)));
      cellCount[3 * (j * n + i) + mat[p]]++;
    }
    const C = cellLayer.col;
    for (let idx = 0; idx < n * n; idx++) {
      const a = cellCount[3 * idx], b = cellCount[3 * idx + 1], c = cellCount[3 * idx + 2];
      const total = a + b + c;
      if (total === 0) { C[4 * idx + 3] = 0; continue; }
      const m = MAT_COLOR[a >= b && a >= c ? 0 : b >= c ? 1 : 2];
      C[4 * idx] = m.r; C[4 * idx + 1] = m.g; C[4 * idx + 2] = m.b;
      C[4 * idx + 3] = 0.3 + 0.55 * Math.min(1, total / 4);
    }
    cellLayer.geo.attributes.rgba.needsUpdate = true;
    // a hair smaller than the cell so neighbouring squares keep a visible seam, unless cells are tiny
    const cellPx = stage.pxPerUnit * dx;
    cellLayer.mat.uniforms.uSize.value = cellPx >= 8 ? cellPx - 1 : cellPx;
  }

  function update() {
    const v = ui.gridView;
    gridLines.line.visible = ui.gridLines;
    massLayer.points.visible = v === 'mass' || v === 'velocity';
    arrowLayer.line.visible = v === 'velocity';
    cellLayer.points.visible = v === 'cells';
    if (massLayer.points.visible) updateMass(v === 'mass');
    if (v === 'velocity') updateArrows();
    if (v === 'cells') updateCells();
  }

  return { rebuild, update };
}
