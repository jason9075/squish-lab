import './render/palette.js'; // first: switches off color management before any color exists
import './style.css';

import { MPM, WATER } from './mpm.js';
import { createStage } from './render/stage.js';
import { createParticleView } from './views/particles.js';
import { createRealisticView } from './views/realistic.js';
import { createGridView } from './views/grid.js';
import { createSelectionView } from './views/selection.js';
import { createColliderView } from './views/colliders.js';
import { createWeightLabels } from './views/weights.js';
import { createInput } from './ui/input.js';
import { createReadouts } from './ui/readouts.js';
import { createControls } from './ui/controls.js';
import { createModal } from './ui/modal.js';
import { createLessonPanel } from './ui/lessons.js';

/*
 * Wiring only. Every view is a module with update() (refill its buffers from the simulator, called
 * on frames that changed something); ctx is what they all share.
 */

const $ = (id) => document.getElementById(id);
const canvas = $('canvas');

const sim = new MPM({ n: 64 });

const ui = {
  playing: true,
  scene: 'three',
  tool: 'brush',
  toolAngle: 0,
  obstacles: 'none',
  spawnMat: WATER,
  look: 'particles',   // 'particles' | 'realistic'
  colorMode: 'material',
  gridView: 'none',
  gridLines: false,
  selected: -1,
  marker: 'all',       // what to draw at the selected particle: 'all' | 'weights' | 'shape'
  dragParticle: false, // dragging moves the selected particle (one lesson uses it)
  blewUp: false,       // the time step was too long and the state is garbage until Reset
};

let dirty = true;
const invalidate = () => { dirty = true; };

const stage = createStage({
  canvas, container: $('stage'), statsEl: $('stats'), scaleLabel: $('scale-label'),
  onResize: () => { realistic?.resize(); invalidate(); },
});
const ctx = { sim, ui, stage, invalidate };

const readouts = createReadouts(ctx, {
  statsEl: $('stats'),
  phaseEls: [...document.querySelectorAll('#phases li')],
  inspectorBody: $('inspector-body'),
});
const input = createInput(ctx, { canvas, onSelect: () => readouts.updateInspector(true) });

const grid = createGridView(ctx);
const particles = createParticleView(ctx);
const realistic = createRealisticView(ctx);
const selection = createSelectionView(ctx);
const colliders = createColliderView(ctx, input);
const views = [particles, realistic, grid, selection, colliders, createWeightLabels(ctx, $('stage'))];

const modal = createModal({
  modal: $('math-modal'), content: $('math-content'), nav: $('math-nav'),
  openBtn: $('open-math'), closeBtn: $('close-math'), langBtn: $('language-toggle'),
});
const controls = createControls(ctx, { colliders, grid, input, readouts, modal });
const lessons = createLessonPanel(ctx, { panel: $('panel'), controls, modal, input });

function animate() {
  requestAnimationFrame(animate);
  if (ui.playing) {
    const k = sim.substepsPerFrame();
    input.apply(k);
    const t0 = performance.now();
    sim.frame();
    readouts.timing(performance.now() - t0, k);
    if (sim.blewUp()) { ui.blewUp = true; controls.setPlaying(false); }
    dirty = true;
  } else if (input.pointer?.down && ui.tool === 'spawn') {
    input.apply(sim.substepsPerFrame());
    dirty = true;
  }
  if (!dirty) return;
  dirty = false;
  for (const v of views) v.update();
  readouts.update();
  lessons.update();
  realistic.renderDensity();
  stage.render();
}

lessons.start(); // sets up the scene, for the playground too
animate();
