import { SNOW, BOX_METERS } from '../mpm.js';
import { MAT_COLOR, RAMP_SEQ, RAMP_DIV, ramp } from '../render/palette.js';
import { makePoints } from '../render/layers.js';

/** Legend shown under the View controls for each particle color mode (null: none). */
export const LEGENDS = {
  material: null,
  speed: { stops: RAMP_SEQ, lo: '0', hi: `≥ ${(4 * BOX_METERS).toFixed(1)} m/s`, caption: 'speed |v|' },
  J: { stops: RAMP_DIV, lo: 'compressed 0.85', hi: '1.15 stretched', caption: 'J = det F — how much the particle’s area changed' },
  Jp: { stops: RAMP_DIV, lo: 'packed 0.7', hi: '1.3 loosened', caption: 'Jp — permanent (plastic) volume change, snow only' },
};

/** Particles as round dots, colored by material or by a per-particle quantity. */
export function createParticleView({ sim, ui, stage }) {
  const layer = makePoints(stage.scene, sim.capacity, true, 2);
  const tmp = [0, 0, 0];

  function update() {
    layer.points.visible = ui.look === 'particles';
    if (!layer.points.visible) return;
    const { count, px, py, vx, vy, mat, F00, F01, F10, F11, Jp } = sim;
    const P = layer.pos, C = layer.col;
    const mode = ui.colorMode;
    const others = ui.selected < 0 ? 1 : ui.marker === 'shape' ? 0.3 : 0.55; // dimmed behind a selected one
    for (let p = 0; p < count; p++) {
      P[3 * p] = px[p]; P[3 * p + 1] = py[p];
      let c;
      if (mode === 'material') { const m = MAT_COLOR[mat[p]]; tmp[0] = m.r; tmp[1] = m.g; tmp[2] = m.b; c = tmp; }
      else if (mode === 'speed') c = ramp(RAMP_SEQ, Math.hypot(vx[p], vy[p]) / 4, tmp);
      else if (mode === 'J') c = ramp(RAMP_DIV, 0.5 + (F00[p] * F11[p] - F01[p] * F10[p] - 1) / 0.3, tmp);
      else c = mat[p] === SNOW ? ramp(RAMP_DIV, 0.5 + (Jp[p] - 1) / 0.6, tmp) : (tmp[0] = tmp[1] = tmp[2] = 0.3, tmp);
      C[4 * p] = c[0]; C[4 * p + 1] = c[1]; C[4 * p + 2] = c[2];
      C[4 * p + 3] = p === ui.selected ? 1 : others;
    }
    layer.geo.attributes.position.needsUpdate = true;
    layer.geo.attributes.rgba.needsUpdate = true;
    layer.geo.setDrawRange(0, count);
    // 4 particles per cell → rest spacing is dx/2. Shrink them to dots where the grid is the point:
    // in Cells view, and when zoomed in on single cells.
    const cellPx = stage.pxPerUnit * sim.dx;
    layer.mat.uniforms.uSize.value = ui.gridView === 'cells' ? Math.max(1.5, cellPx * 0.15)
      : stage.focus?.size <= 0.3 ? cellPx * 0.22
      : Math.max(2, cellPx * 0.5 * 1.25);
  }

  return { update };
}
