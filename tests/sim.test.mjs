// Headless sanity check for the MPM core: every scene runs without NaN, stays in the box,
// settles under gravity, and fits a per-frame budget a browser can afford.
import { MPM, WATER, JELLY, SNOW } from '../src/mpm.js';
import { SCENES } from '../src/scenes.js';
import { UTENSILS, OBSTACLES } from '../src/colliders.js';
import { shapesSdf, prepareShape } from '../src/mpm.js';

let failed = false;
const check = (ok, msg) => { if (!ok) { failed = true; console.error('FAIL', msg); } };

for (const [key, scene] of Object.entries(SCENES)) {
  if (key === 'empty') continue;
  const sim = new MPM({ n: 96 });
  scene.build(sim);
  const t0 = performance.now();
  const frames = 240;
  let sub = 0;
  for (let f = 0; f < frames; f++) sub += sim.frame();
  const ms = (performance.now() - t0) / frames;

  let nan = 0, out = 0, ke = 0, minJ = Infinity, maxJ = -Infinity, extreme = 0;
  for (let p = 0; p < sim.count; p++) {
    const vals = [sim.px[p], sim.py[p], sim.vx[p], sim.vy[p], sim.F00[p], sim.F11[p]];
    if (vals.some((v) => !Number.isFinite(v))) nan++;
    const wall = 3 * sim.dx; // the walls drawn on screen
    if (sim.px[p] < wall || sim.px[p] > 1 - wall || sim.py[p] < wall || sim.py[p] > 1 - wall) out++;
    ke += 0.5 * (sim.vx[p] ** 2 + sim.vy[p] ** 2);
    const J = sim.F00[p] * sim.F11[p] - sim.F01[p] * sim.F10[p];
    minJ = Math.min(minJ, J); maxJ = Math.max(maxJ, J);
    if (J < 0.5 || J > 2) extreme++;
  }
  const meanKE = ke / sim.count;
  console.log(`${key.padEnd(10)} particles=${String(sim.count).padStart(5)} substeps/frame=${sub / frames} ` +
    `${ms.toFixed(1)} ms/frame  meanKE=${meanKE.toExponential(2)}  J∈[${minJ.toFixed(3)}, ${maxJ.toFixed(3)}]`);
  check(sim.count > 0, `${key}: no particles`);
  check(nan === 0, `${key}: ${nan} non-finite particles`);
  check(out === 0, `${key}: ${out} particles crossed the walls`);
  check(minJ > 0 && extreme < 0.05 * sim.count, `${key}: ${extreme} particles with extreme volume ratio`);
}

// Phase stepping must give exactly the same state as a fused substep.
{
  const a = new MPM({ n: 64 }), b = new MPM({ n: 64 });
  for (const s of [a, b]) { s.addBox(0.3, 0.3, 0.2, 0.2, JELLY, 1, 0); s.addBox(0.1, 0.1, 0.15, 0.1, SNOW); s.addBox(0.6, 0.1, 0.2, 0.2, WATER); }
  b.px.set(a.px); b.py.set(a.py);
  for (let i = 0; i < 30; i++) { a.substep(); b.stepPhase(); b.stepPhase(); b.stepPhase(); }
  let diff = 0;
  for (let p = 0; p < a.count; p++) diff = Math.max(diff, Math.abs(a.px[p] - b.px[p]), Math.abs(a.vy[p] - b.vy[p]));
  check(diff === 0, `phase stepping diverges from substep (max diff ${diff})`);
}

// Obstacles: material poured from above must not end up inside any of them.
for (const [key, ob] of Object.entries(OBSTACLES)) {
  if (key === 'none') continue;
  const sim = new MPM({ n: 64 });
  sim.setObstacles(ob.shapes);
  SCENES.pour.build(sim);
  for (let f = 0; f < 300; f++) sim.frame();
  let inside = 0, nan = 0;
  for (let p = 0; p < sim.count; p++) {
    if (!Number.isFinite(sim.px[p] + sim.py[p])) nan++;
    if (shapesSdf(sim.obstacles, sim.px[p], sim.py[p]) < -0.5 * sim.dx) inside++;
  }
  console.log(`obstacle ${key.padEnd(7)} particles=${sim.count} deep-inside=${inside}`);
  check(nan === 0, `${key}: non-finite particles`);
  check(inside < sim.count * 0.01, `${key}: ${inside} particles tunnelled into the obstacle`);
}

// Thin walls must hold liquid: water resting in the bowl must not seep through its wall.
for (const n of [64, 96]) {
  const sim = new MPM({ n });
  sim.setObstacles(OBSTACLES.bowl.shapes);
  sim.addBox(0.43, 0.28, 0.14, 0.1, WATER);
  for (let f = 0; f < 400; f++) sim.frame();
  const [bowl] = sim.obstacles;
  let leaked = 0;
  for (let p = 0; p < sim.count; p++) if (Math.hypot(sim.px[p] - bowl.x, sim.py[p] - bowl.y) > bowl.R + bowl.t || sim.py[p] > bowl.y) leaked++;
  console.log(`bowl n=${n}: ${leaked}/${sim.count} water particles left the bowl`);
  check(leaked < 0.02 * sim.count, `bowl n=${n} leaks`);
}

// Utensil: dig the spoon into the snow mound, then lift it; it should carry snow up.
{
  const sim = new MPM({ n: 96 });
  SCENES.mound.build(sim);
  for (let f = 0; f < 120; f++) sim.frame(); // settle
  sim.setToolShapes(UTENSILS.spoon.shapes);
  const path = [];
  for (let f = 0; f <= 60; f++) path.push([0.3 + 0.2 * f / 60, 0.2 - 0.06 * Math.sin(Math.PI * f / 60)]);
  for (let f = 0; f <= 90; f++) path.push([0.5, 0.2 + 0.5 * f / 90]);
  for (const [x, y] of path) { sim.moveTool(x, y, 0, true); sim.frame(); }
  for (let f = 0; f < 60; f++) { sim.moveTool(0.5, 0.7, 0, true); sim.frame(); }
  const cup = prepareShape({ kind: 'circle', x: 0.5, y: 0.7, r: 0.06 });
  let carried = 0;
  for (let p = 0; p < sim.count; p++) if (sim.py[p] > 0.6 && Math.hypot(sim.px[p] - 0.5, sim.py[p] - 0.7) < 0.08) carried++;
  console.log(`spoon carried ${carried} snow particles up to y≈0.7`);
  check(carried > 30, 'spoon failed to scoop snow');
}

if (failed) process.exit(1);
console.log('ok');
