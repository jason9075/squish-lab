import * as THREE from 'three';
import { PAL, MAT_COLOR } from '../render/palette.js';
import { makePoints, makeLines, setLoop, circlePts } from '../render/layers.js';

const MAX_WEIGHT = 0.5625; // largest quadratic B-spline weight, (3/4)²

/** The inspected particle: its 3×3 stencil weights and a small circle of material mapped through F. */
export function createSelectionView({ sim, ui, stage }) {
  const { scene } = stage;
  const stencil = makePoints(scene, 9, true, 6);
  const links = makeLines(scene, 18, PAL.yellow, 0.35, 6);
  const ellipseRest = makeLines(scene, 64, PAL.text, 0.45, 6, THREE.LineLoop);
  const ellipseNow = makeLines(scene, 64, PAL.yellow, 1, 7, THREE.LineLoop);

  // the particle again, on top of the weight dots, which would otherwise hide it
  const self = makePoints(scene, 1, true, 8);
  self.geo.setDrawRange(0, 1);

  function update() {
    const p = ui.selected;
    const on = p >= 0 && p < sim.count;
    // a lesson may ask for just the weights or just the deformation
    stencil.points.visible = links.line.visible = on && ui.marker !== 'shape';
    ellipseRest.line.visible = ellipseNow.line.visible = on && ui.marker !== 'weights';
    self.points.visible = on && ui.marker === 'weights';
    if (!on) return;
    const { dx } = sim;
    const x = sim.px[p], y = sim.py[p];
    sim.stencil(p).forEach((nd, k) => {
      stencil.pos[3 * k] = nd.i * dx; stencil.pos[3 * k + 1] = nd.j * dx;
      stencil.col.set([0.976, 0.886, 0.686, 0.85], 4 * k);
      stencil.size[k] = Math.sqrt(nd.w / MAX_WEIGHT);
      links.pos.set([x, y, 0, nd.i * dx, nd.j * dx, 0], 6 * k);
    });
    stencil.mat.uniforms.uSize.value = stage.pxPerUnit * dx * 0.9;
    for (const a of ['position', 'rgba', 'psize']) stencil.geo.attributes[a].needsUpdate = true;
    stencil.geo.setDrawRange(0, 9);
    links.geo.attributes.position.needsUpdate = true;
    links.geo.setDrawRange(0, 18);
    const c = MAT_COLOR[sim.mat[p]];
    self.pos.set([x, y, 0]);
    self.col.set([c.r, c.g, c.b, 1]);
    self.mat.uniforms.uSize.value = stage.pxPerUnit * dx * 0.28;
    for (const a of ['position', 'rgba']) self.geo.attributes[a].needsUpdate = true;
    // the particle's material neighbourhood: a circle at rest, mapped through F now
    const r = (ui.marker === 'shape' ? 4 : 1.2) * dx;
    setLoop(ellipseRest, circlePts(x, y, r));
    setLoop(ellipseNow, circlePts(x, y, r, 48, [sim.F00[p], sim.F01[p], sim.F10[p], sim.F11[p]]));
  }

  return { update };
}
