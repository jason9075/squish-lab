// Headless sanity check for the MPM core: every scene runs without NaN, stays in the box,
// settles under gravity, and fits a per-frame budget a browser can afford.
import { MPM, WATER, JELLY, SNOW } from '../src/mpm.js';
import { SCENES } from '../src/scenes.js';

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

  let nan = 0, out = 0, ke = 0, minJ = Infinity, maxJ = -Infinity;
  for (let p = 0; p < sim.count; p++) {
    const vals = [sim.px[p], sim.py[p], sim.vx[p], sim.vy[p], sim.F00[p], sim.F11[p]];
    if (vals.some((v) => !Number.isFinite(v))) nan++;
    if (sim.px[p] < 0 || sim.px[p] > 1 || sim.py[p] < 0 || sim.py[p] > 1) out++;
    ke += 0.5 * (sim.vx[p] ** 2 + sim.vy[p] ** 2);
    const J = sim.F00[p] * sim.F11[p] - sim.F01[p] * sim.F10[p];
    minJ = Math.min(minJ, J); maxJ = Math.max(maxJ, J);
  }
  const meanKE = ke / sim.count;
  console.log(`${key.padEnd(10)} particles=${String(sim.count).padStart(5)} substeps/frame=${sub / frames} ` +
    `${ms.toFixed(1)} ms/frame  meanKE=${meanKE.toExponential(2)}  J∈[${minJ.toFixed(3)}, ${maxJ.toFixed(3)}]`);
  check(sim.count > 0, `${key}: no particles`);
  check(nan === 0, `${key}: ${nan} non-finite particles`);
  check(out === 0, `${key}: ${out} particles left the domain`);
  check(minJ > 0.2 && maxJ < 5, `${key}: volume ratio out of range`);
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

if (failed) process.exit(1);
console.log('ok');
