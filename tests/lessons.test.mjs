// Headless check of the guided lessons: complete in both languages, wired to things that exist,
// not finished on arrival, and the numbers they teach hold in the simulator.
import { readFileSync } from 'node:fs';
import { MPM, JELLY } from '../src/mpm.js';
import { SCENES } from '../src/scenes.js';
import { LESSONS, STRETCH_GOAL, bspline } from '../src/lessons.js';
import { modalCopy } from '../src/explain.js';

let failed = false;
const check = (ok, msg) => { if (!ok) { failed = true; console.error('FAIL', msg); } };

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ctls = new Set([...html.matchAll(/data-ctl="([^"]+)"/g)].map((m) => m[1]));
const both = (t) => typeof t?.en === 'string' && t.en.length > 0 && typeof t.zhTW === 'string' && t.zhTW.length > 0;
const L = (en) => en;

check(new Set(LESSONS.map((l) => l.id)).size === LESSONS.length, 'duplicate lesson id');
for (const lang of ['en', 'zhTW'])
  for (const l of LESSONS) check(l.reference < modalCopy[lang].split('<h3>').length - 1, `${l.id}: no reference section ${l.reference} in ${lang}`);

/** The state applySetup() gives a lesson, as far as the simulator is concerned. */
function enter(l) {
  const sim = new MPM({ n: 64 }), scene = SCENES[l.setup.scene];
  if (l.setup.sliders?.['p-g'] === 0) sim.gravity = 0;
  if (l.setup.sliders?.['p-E']) { sim.E = 200 * 100 ** (l.setup.sliders['p-E'] / 100); sim.updateDt(); }
  scene.build(sim);
  const ui = { selected: scene.pick ? sim.nearest(...scene.pick, 1) : -1, playing: l.setup.playing ?? true, blewUp: false };
  return { sim, ui, input: { pointer: null } };
}

for (const l of LESSONS) {
  for (const [k, t] of Object.entries({ title: l.title, body: l.body, task: l.task, done: l.done, q: l.quiz.q, why: l.quiz.why })) check(both(t), `${l.id}: ${k} missing a language`);
  check(l.quiz.options.every(both) && l.quiz.answer < l.quiz.options.length, `${l.id}: bad quiz`);
  for (const c of l.controls) check(ctls.has(c), `${l.id}: no control "${c}" in index.html`);
  for (const id of Object.keys(l.setup.sliders ?? {})) check(html.includes(`id="${id}"`), `${l.id}: no slider ${id}`);
  // left alone, the scene plays without errors and the task does not complete itself
  const ctx = enter(l), m = {};
  for (let f = 0; f < 200; f++) {
    if (f % 5 === 0) {
      l.track?.(ctx, m);
      const out = JSON.stringify([l.live?.(ctx, m, L), l.figure?.(ctx, m, L)]);
      check(!/NaN|undefined|Infinity/.test(out ?? ''), `${l.id}: bad live output ${out}`);
      check(!l.check(ctx, m), `${l.id}: done without doing anything (frame ${f})`);
    }
    if (l.setup.playing !== false) ctx.sim.frame();
  }
  check(!ctx.sim.blewUp(), `${l.id}: blows up on its own`);
  if (failed) break;
}
const lesson = (id) => LESSONS.find((l) => l.id === id);

{ // phases: three steps finish the task, mass is conserved, the floor stops something
  const l = lesson('phases'), ctx = enter(l), m = {};
  l.track(ctx, m);
  for (let k = 0; k < 3; k++) { check(!l.check(ctx, m), 'phases: done early'); ctx.sim.stepPhase(); l.track(ctx, m); }
  check(l.check(ctx, m), 'phases: three steps not recognised');
  check(Math.abs(m.massRatio - 1) < 1e-9, `phases: mass ratio ${m.massRatio}`);
  check(m.stopped > 0, 'phases: the floor stopped nothing');
}

{ // weights: the plotted spline is the simulator's, and a node can get more than half
  const { sim } = enter(lesson('weights'));
  for (const x of [0.5, 0.503, 0.5078125]) {
    sim.px[0] = x; sim.py[0] = 0.5;
    for (const nd of sim.stencil(0)) check(Math.abs(nd.w - bspline(x * 64 - nd.i) * bspline(32 - nd.j)) < 1e-12, 'weights: spline mismatch');
  }
}

{ // deformation: a moderate push reaches the goal
  const l = lesson('deformation'), ctx = enter(l), m = {}, { sim } = ctx;
  for (let f = 0; f < 100; f++) sim.frame();
  ctx.input.pointer = { down: true };
  for (let f = 0; f < 60; f++) { Object.assign(sim.mouse, { active: true, x: 0.4 + 0.006 * f, y: 0.22, vx: 3, vy: 0 }); sim.frame(); l.track(ctx, m); }
  console.log(`push: length/width reaches ${m.best.toFixed(2)}, goal ${STRETCH_GOAL}`);
  check(l.check(ctx, m), 'deformation: goal out of reach');
}

{ // materials: snow without hardening is crushed further
  const mean = [10, 0].map((xi) => {
    const l = lesson('materials'), ctx = enter(l), m = {};
    ctx.sim.hardening = xi;
    for (let f = 0; f < 150; f++) ctx.sim.frame();
    l.track(ctx, m);
    return m.mean;
  });
  console.log(`snowball: mean Jp of compacted snow ${mean[0].toFixed(2)} (ξ = 10), ${mean[1].toFixed(2)} (ξ = 0)`);
  check(mean[1] < mean[0] - 0.1, 'materials: hardening makes no visible difference');
}

// time step: stable while the wave crosses less than a cell per substep, unstable beyond
for (const [scale, boom] of [[1, false], [3, false], [5, true]]) {
  const { sim } = enter(lesson('timestep'));
  sim.dtScale = scale; sim.updateDt();
  let blew = 0;
  for (let f = 1; f <= 250 && !blew; f++) { sim.frame(); if (sim.blewUp()) blew = f; }
  console.log(`dt ×${scale}: wave crosses ${sim.waveCells(0.3).toFixed(2)} cells per substep, ${blew ? `blew up at frame ${blew}` : 'stable'}`);
  check(!!blew === boom, `timestep: dt ×${scale} should ${boom ? 'blow up' : 'be stable'}`);
}

if (failed) process.exit(1);
console.log('ok');
