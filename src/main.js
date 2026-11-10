import * as THREE from 'three';
import './style.css';

import { MPM, WATER, JELLY, SNOW } from './mpm.js';
import { SCENES } from './scenes.js';
import { modalCopy } from './explain.js';

/* ─── DOM refs ────────────────────────────────────────────────────── */
const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const stage = $('stage');
const statsEl = $('stats');
const phaseEls = [...document.querySelectorAll('#phases li')];
const inspectorBody = $('inspector-body');

/* ─── Simulation ──────────────────────────────────────────────────── */
const sim = new MPM({ n: 64 });

const ui = {
  playing: true,
  scene: 'three',
  tool: 'stir',
  spawnMat: WATER,
  colorMode: 'material',
  gridView: 'none',
  gridLines: false,
  selected: -1,
};

/* ─── Colors ──────────────────────────────────────────────────────── */
const hex = (h) => new THREE.Color(h);
const MAT_COLOR = [hex('#5E81AC'), hex('#B48EAD'), hex('#ECEFF4')];
const RAMP_SEQ = ['#3B4252', '#5E81AC', '#88C0D0', '#A3BE8C', '#EBCB8B'].map(hex);
const RAMP_DIV = ['#5E81AC', '#81A1C1', '#D8DEE9', '#D08770', '#BF616A'].map(hex);

function ramp(stops, t, out) {
  t = Math.min(Math.max(t, 0), 1) * (stops.length - 1);
  const i = Math.min(Math.floor(t), stops.length - 2);
  const f = t - i, a = stops[i], b = stops[i + 1];
  out[0] = a.r + (b.r - a.r) * f; out[1] = a.g + (b.g - a.g) * f; out[2] = a.b + (b.b - a.b) * f;
  return out;
}

const LEGENDS = {
  material: null,
  speed: { stops: RAMP_SEQ, lo: '0', hi: '≥ 4', caption: 'speed |v| (box widths per second)' },
  J: { stops: RAMP_DIV, lo: 'compressed 0.85', hi: '1.15 stretched', caption: 'J = det F — how much the particle’s area changed' },
  Jp: { stops: RAMP_DIV, lo: 'packed 0.7', hi: '1.3 loosened', caption: 'Jp — permanent (plastic) volume change, snow only' },
};

/* ─── Three.js scene ──────────────────────────────────────────────── */
// Flat 2D colors: keep every value in sRGB end to end (the point shader does no conversion).
THREE.ColorManagement.enabled = false;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = hex('#2E3440');
const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);

// One shader for every point layer: per-point RGBA and size, square or round.
function makePoints(capacity, round, order) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(capacity * 3);
  const col = new Float32Array(capacity * 4);
  const size = new Float32Array(capacity).fill(1);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('rgba', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('psize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: 4 }, uRound: { value: round ? 1 : 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 rgba; attribute float psize; varying vec4 vColor; uniform float uSize;
      void main() {
        vColor = rgba;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = uSize * psize;
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vColor; uniform float uRound;
      void main() {
        if (uRound > 0.5) { vec2 d = gl_PointCoord - 0.5; if (dot(d, d) > 0.25) discard; }
        gl_FragColor = vColor;
      }`,
    transparent: true, depthTest: false, depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = order;
  scene.add(points);
  return { points, geo, pos, col, size, mat };
}

function makeLines(capacity, color, opacity, order, Kind = THREE.LineSegments) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(capacity * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
  const line = new Kind(geo, mat);
  line.frustumCulled = false;
  line.renderOrder = order;
  scene.add(line);
  return { line, geo, pos, mat };
}

// domain backdrop and the wall band (3 cells thick, where boundary conditions act)
const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#242933' }));
backdrop.position.set(0.5, 0.5, 0);
backdrop.renderOrder = -2;
scene.add(backdrop);
const wallLine = makeLines(8, '#4C566A', 0.9, -1, THREE.LineLoop);

const gridLines = makeLines(2 * 2 * 130, '#D8DEE9', 0.07, 0);
const massLayer = makePoints(128 * 128, false, 1);
const particleLayer = makePoints(sim.capacity, true, 2);
const arrowLayer = makeLines(128 * 128 * 2, '#EBCB8B', 0.85, 3);
const stencilLayer = makePoints(9, true, 4);
const ellipseRest = makeLines(64, '#D8DEE9', 0.45, 4, THREE.LineLoop);
const ellipseNow = makeLines(64, '#EBCB8B', 1, 5, THREE.LineLoop);
const stencilLinks = makeLines(18, '#EBCB8B', 0.35, 4);
const brush = makeLines(64, '#88C0D0', 0.6, 6, THREE.LineLoop);

function setLoop(layer, pts) {
  layer.pos.fill(0);
  pts.forEach(([x, y], k) => { layer.pos[3 * k] = x; layer.pos[3 * k + 1] = y; });
  layer.geo.attributes.position.needsUpdate = true;
  layer.geo.setDrawRange(0, pts.length);
}

function circlePts(cx, cy, r, k = 48, M = [1, 0, 0, 1]) {
  const out = [];
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2, x = r * Math.cos(a), y = r * Math.sin(a);
    out.push([cx + M[0] * x + M[1] * y, cy + M[2] * x + M[3] * y]);
  }
  return out;
}

/* ─── Resolution-dependent geometry ───────────────────────────────── */
function rebuildGridGeometry() {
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
  const w = 3 * dx;
  setLoop(wallLine, [[w, w], [1 - w, w], [1 - w, 1 - w], [w, 1 - w]]);
  // node positions for the mass layer never move
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      massLayer.pos[3 * idx] = i * dx; massLayer.pos[3 * idx + 1] = j * dx;
    }
  massLayer.geo.attributes.position.needsUpdate = true;
  massLayer.geo.setDrawRange(0, n * n);
}

/* ─── Viewport ────────────────────────────────────────────────────── */
let pxPerUnit = 1; // device pixels per domain unit
const view = { left: 0, right: 1, top: 1, bottom: 0 };

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  const span = 1.04, aspect = w / h;
  const sx = aspect >= 1 ? span * aspect : span, sy = aspect >= 1 ? span : span / aspect;
  Object.assign(view, { left: 0.5 - sx / 2, right: 0.5 + sx / 2, top: 0.5 + sy / 2, bottom: 0.5 - sy / 2 });
  Object.assign(camera, view);
  camera.updateProjectionMatrix();
  pxPerUnit = (h / sy) * renderer.getPixelRatio();
  dirty = true;
}
new ResizeObserver(resize).observe(stage);

function toDomain(e) {
  const r = canvas.getBoundingClientRect();
  return [
    view.left + ((e.clientX - r.left) / r.width) * (view.right - view.left),
    view.top - ((e.clientY - r.top) / r.height) * (view.top - view.bottom),
  ];
}

/* ─── Drawing ─────────────────────────────────────────────────────── */
const tmp = [0, 0, 0];
const vtmp = [0, 0];
let dirty = true;

function updateParticles() {
  const { count, px, py, vx, vy, mat, F00, F01, F10, F11, Jp } = sim;
  const P = particleLayer.pos, C = particleLayer.col;
  const mode = ui.colorMode;
  for (let p = 0; p < count; p++) {
    P[3 * p] = px[p]; P[3 * p + 1] = py[p];
    let c;
    if (mode === 'material') { const m = MAT_COLOR[mat[p]]; tmp[0] = m.r; tmp[1] = m.g; tmp[2] = m.b; c = tmp; }
    else if (mode === 'speed') c = ramp(RAMP_SEQ, Math.hypot(vx[p], vy[p]) / 4, tmp);
    else if (mode === 'J') c = ramp(RAMP_DIV, 0.5 + (F00[p] * F11[p] - F01[p] * F10[p] - 1) / 0.3, tmp);
    else c = mat[p] === SNOW ? ramp(RAMP_DIV, 0.5 + (Jp[p] - 1) / 0.6, tmp) : (tmp[0] = tmp[1] = tmp[2] = 0.3, tmp);
    C[4 * p] = c[0]; C[4 * p + 1] = c[1]; C[4 * p + 2] = c[2];
    C[4 * p + 3] = p === ui.selected ? 1 : (ui.selected >= 0 ? 0.55 : 1);
  }
  particleLayer.geo.attributes.position.needsUpdate = true;
  particleLayer.geo.attributes.rgba.needsUpdate = true;
  particleLayer.geo.setDrawRange(0, count);
  // 4 particles per cell → rest spacing is dx/2
  particleLayer.mat.uniforms.uSize.value = Math.max(2, pxPerUnit * sim.dx * 0.5 * 1.25);
}

function updateGrid() {
  const { n, dx, gm, pMass } = sim;
  const showMass = ui.gridView !== 'none';
  massLayer.points.visible = showMass;
  arrowLayer.line.visible = ui.gridView === 'velocity';
  gridLines.line.visible = ui.gridLines;
  if (!showMass) return;

  const C = massLayer.col;
  const ref = 4 * pMass; // a node fully inside the material carries ~4 particles' worth
  const strong = ui.gridView === 'mass';
  for (let idx = 0; idx < n * n; idx++) {
    const a = Math.min(1, gm[idx] / ref);
    C[4 * idx] = 0.53; C[4 * idx + 1] = 0.75; C[4 * idx + 2] = 0.82;
    C[4 * idx + 3] = a > 0 ? (strong ? 0.15 + 0.75 * a : 0.08 + 0.2 * a) : 0;
  }
  massLayer.geo.attributes.rgba.needsUpdate = true;
  massLayer.mat.uniforms.uSize.value = pxPerUnit * dx * (strong ? 0.8 : 0.55);

  if (ui.gridView === 'velocity') {
    const P = arrowLayer.pos;
    const scale = 0.05, maxLen = 2.5 * dx;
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
      }
    arrowLayer.geo.attributes.position.needsUpdate = true;
    arrowLayer.geo.setDrawRange(0, k / 3);
  }
}

function updateSelection() {
  const p = ui.selected;
  const on = p >= 0 && p < sim.count;
  for (const l of [stencilLayer.points, ellipseRest.line, ellipseNow.line, stencilLinks.line]) l.visible = on;
  if (!on) return;
  const { dx } = sim;
  const x = sim.px[p], y = sim.py[p];
  const nodes = sim.stencil(p);
  nodes.forEach((nd, k) => {
    stencilLayer.pos[3 * k] = nd.i * dx; stencilLayer.pos[3 * k + 1] = nd.j * dx;
    stencilLayer.col.set([0.92, 0.8, 0.55, 0.85], 4 * k);
    stencilLayer.size[k] = Math.sqrt(nd.w / 0.5625); // 0.5625 = largest possible weight
    stencilLinks.pos.set([x, y, 0, nd.i * dx, nd.j * dx, 0], 6 * k);
  });
  stencilLayer.mat.uniforms.uSize.value = pxPerUnit * dx * 0.9;
  for (const a of ['position', 'rgba', 'psize']) stencilLayer.geo.attributes[a].needsUpdate = true;
  stencilLayer.geo.setDrawRange(0, 9);
  stencilLinks.geo.attributes.position.needsUpdate = true;
  stencilLinks.geo.setDrawRange(0, 18);
  // the particle's material neighbourhood: a circle at rest, mapped through F now
  const r = 1.2 * dx;
  setLoop(ellipseRest, circlePts(x, y, r));
  setLoop(ellipseNow, circlePts(x, y, r, 48, [sim.F00[p], sim.F01[p], sim.F10[p], sim.F11[p]]));
}

let pointer = null; // { x, y, down, lastX, lastY }
function updateBrush() {
  const show = pointer && ui.tool !== 'inspect';
  brush.line.visible = !!show;
  if (show) setLoop(brush, circlePts(pointer.x, pointer.y, ui.tool === 'spawn' ? SPAWN_R : sim.mouse.radius));
}

function updatePhases() {
  phaseEls.forEach((el, k) => {
    el.classList.toggle('next', !ui.playing && k === sim.phase);
    el.classList.toggle('done', !ui.playing && k < sim.phase);
  });
}

/* ─── Stats & inspector ───────────────────────────────────────────── */
let simMs = 0, lastSub = 0, lastInspector = 0;
const fmt = (v, d = 3) => (Math.abs(v) < 1e-12 ? '0' : v.toFixed(d));

function updateStats() {
  const slow = simMs > 20;
  statsEl.innerHTML =
    `${sim.count.toLocaleString('en-US')} particles · ${sim.n}² grid · dt ${sim.dt.toExponential(1)} s · ` +
    `${lastSub || sim.substepsPerFrame()} substeps/frame · <span class="${slow ? 'warn' : ''}">${simMs.toFixed(1)} ms/frame` +
    `${slow ? ' — try a coarser grid' : ''}</span> · t = ${sim.time.toFixed(3)} s`;
}

function updateInspector(force = false) {
  const now = performance.now();
  if (!force && now - lastInspector < 120) return;
  lastInspector = now;
  const p = ui.selected;
  if (!(p >= 0 && p < sim.count)) {
    inspectorBody.className = 'muted';
    inspectorBody.innerHTML = '<span>Pick the <b>Inspect</b> tool and click a particle.</span>';
    return;
  }
  const J = sim.F00[p] * sim.F11[p] - sim.F01[p] * sim.F10[p];
  const m2 = (a, b, c, d) => `<span class="mat2"><span>${fmt(a)}</span><span>${fmt(b)}</span><span>${fmt(c)}</span><span>${fmt(d)}</span></span>`;
  const nodes = sim.stencil(p);
  const cells = nodes.map((nd) => {
    const t = nd.w / 0.5625;
    return `<div style="background:rgba(235,203,139,${0.15 + 0.85 * t})">${nd.w.toFixed(3)}</div>`;
  }).join('');
  const sum = nodes.reduce((s, nd) => s + nd.w, 0);
  inspectorBody.className = '';
  inspectorBody.innerHTML = `
    <dl class="kv">
      <dt>particle</dt><dd>#${p} · ${['Water', 'Jelly', 'Snow'][sim.mat[p]]}</dd>
      <dt>x</dt><dd>(${fmt(sim.px[p])}, ${fmt(sim.py[p])})</dd>
      <dt>v</dt><dd>(${fmt(sim.vx[p])}, ${fmt(sim.vy[p])})</dd>
      <dt>F</dt><dd>${m2(sim.F00[p], sim.F01[p], sim.F10[p], sim.F11[p])}</dd>
      <dt>J=det F</dt><dd>${fmt(J, 4)}</dd>
      <dt>C</dt><dd>${m2(sim.C00[p], sim.C01[p], sim.C10[p], sim.C11[p])}</dd>
      <dt>Jp</dt><dd>${sim.mat[p] === SNOW ? fmt(sim.Jp[p], 4) : '— (snow only)'}</dd>
    </dl>
    <div class="muted">B-spline weights to its 3×3 nodes (Σ = ${sum.toFixed(4)}):</div>
    <div class="stencil">${cells}</div>
    <div class="muted">Gold ellipse = a small circle of material mapped through F; grey circle = the same patch at rest.</div>`;
}

/* ─── Scene control ───────────────────────────────────────────────── */
function loadScene(key = ui.scene) {
  ui.scene = key;
  sim.clear();
  SCENES[key].build(sim);
  ui.selected = -1;
  updateInspector(true);
  dirty = true;
}

/* ─── Input ───────────────────────────────────────────────────────── */
const SPAWN_R = 0.035;
let spawnTick = 0;

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const [x, y] = toDomain(e);
  pointer = { x, y, lastX: x, lastY: y, down: true };
  if (ui.tool === 'inspect') {
    ui.selected = sim.nearest(x, y, 0.05);
    updateInspector(true);
  } else if (ui.tool === 'spawn') {
    sim.addDisk(x, y, SPAWN_R, ui.spawnMat);
    spawnTick = 0;
  }
  dirty = true;
});
canvas.addEventListener('pointermove', (e) => {
  const [x, y] = toDomain(e);
  if (!pointer) pointer = { x, y, lastX: x, lastY: y, down: false };
  pointer.x = x; pointer.y = y;
  dirty = true;
});
const release = () => { if (pointer) pointer.down = false; sim.mouse.active = false; };
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => { release(); pointer = null; dirty = true; });

// convert pointer motion to a velocity in simulation units (box widths per simulated second)
function applyPointer(subSteps) {
  const m = sim.mouse;
  if (!pointer || !pointer.down || ui.tool === 'inspect') { m.active = false; return; }
  const simT = Math.max(subSteps * sim.dt, 1e-6);
  const vx = (pointer.x - pointer.lastX) / simT, vy = (pointer.y - pointer.lastY) / simT;
  pointer.lastX = pointer.x; pointer.lastY = pointer.y;
  const s = Math.min(1, 8 / (Math.hypot(vx, vy) || 1));
  if (ui.tool === 'stir') {
    m.active = true;
    m.x = pointer.x; m.y = pointer.y;
    m.vx = 0.6 * m.vx + 0.4 * vx * s; m.vy = 0.6 * m.vy + 0.4 * vy * s;
  } else if (ui.tool === 'spawn' && ++spawnTick % 6 === 0) {
    sim.addDisk(pointer.x, pointer.y, SPAWN_R, ui.spawnMat, vx * s * 0.5, vy * s * 0.5);
  }
}

/* ─── Controls ────────────────────────────────────────────────────── */
const playBtn = $('btn-play');
function setPlaying(v) {
  ui.playing = v;
  playBtn.textContent = v ? 'Pause' : 'Play';
  playBtn.classList.toggle('paused', !v);
  dirty = true;
}
playBtn.addEventListener('click', () => setPlaying(!ui.playing));
$('btn-substep').addEventListener('click', () => { setPlaying(false); sim.substep(); dirty = true; });
$('btn-phase').addEventListener('click', stepPhase);
$('btn-reset').addEventListener('click', () => loadScene());

function stepPhase() {
  setPlaying(false);
  if (ui.gridView === 'none') { ui.gridView = 'velocity'; $('grid-view').value = 'velocity'; }
  sim.stepPhase();
  dirty = true;
}

const sceneSel = $('scene');
for (const [key, s] of Object.entries(SCENES)) sceneSel.add(new Option(s.label, key));
sceneSel.value = ui.scene;
sceneSel.addEventListener('change', () => loadScene(sceneSel.value));

$('resolution').addEventListener('change', (e) => {
  sim.setResolution(Number(e.target.value));
  rebuildGridGeometry();
  loadScene();
});

function segmented(id, onPick) {
  const root = $(id);
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    root.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    onPick(b.dataset.value);
  });
}
segmented('tool', (v) => {
  ui.tool = v;
  $('spawn-mat').classList.toggle('disabled', v !== 'spawn');
  canvas.style.cursor = v === 'inspect' ? 'pointer' : 'crosshair';
  dirty = true;
});
$('spawn-mat').classList.add('disabled');
segmented('spawn-mat', (v) => { ui.spawnMat = Number(v); });

function renderLegend() {
  const L = LEGENDS[ui.colorMode], el = $('legend');
  if (!L) { el.innerHTML = ''; return; }
  const grad = L.stops.map((c) => '#' + c.getHexString()).join(', ');
  el.innerHTML = `<div class="bar" style="background:linear-gradient(90deg, ${grad})"></div>
    <div class="ends"><span>${L.lo}</span><span>${L.hi}</span></div><div>${L.caption}</div>`;
}
$('color-mode').addEventListener('change', (e) => { ui.colorMode = e.target.value; renderLegend(); dirty = true; });
$('grid-view').addEventListener('change', (e) => { ui.gridView = e.target.value; dirty = true; });
$('grid-lines').addEventListener('change', (e) => { ui.gridLines = e.target.checked; dirty = true; });

// E slider is logarithmic: 200 … 20000
const sliders = {
  'p-E': { out: 'o-E', apply: (v) => { sim.E = 200 * 100 ** (v / 100); sim.updateDt(); return Math.round(sim.E).toString(); } },
  'p-nu': { out: 'o-nu', apply: (v) => { sim.nu = v; return v.toFixed(2); } },
  'p-g': { out: 'o-g', apply: (v) => { sim.gravity = v; return v.toFixed(0); } },
  'p-xi': { out: 'o-xi', apply: (v) => { sim.hardening = v; return v.toFixed(1); } },
  'p-speed': { out: 'o-speed', apply: (v) => { sim.frameTime = 2e-3 * v; return `${v.toFixed(2)}×`; } },
};
for (const [id, s] of Object.entries(sliders)) {
  const input = $(id);
  const run = () => { $(s.out).textContent = s.apply(Number(input.value)); dirty = true; };
  input.addEventListener('input', run);
  run();
}

$('grid-lines').checked = ui.gridLines;

window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, textarea') || !mathModal.hidden) return;
  if (e.code === 'Space') { e.preventDefault(); setPlaying(!ui.playing); }
  else if (e.key === 's' || e.key === 'S') { setPlaying(false); sim.substep(); dirty = true; }
  else if (e.key === 'p' || e.key === 'P') stepPhase();
  else if (e.key === 'r' || e.key === 'R') loadScene();
  else if (e.key === 'g' || e.key === 'G') { ui.gridLines = !ui.gridLines; $('grid-lines').checked = ui.gridLines; dirty = true; }
});

/* ─── Math modal ──────────────────────────────────────────────────── */
const mathModal = $('math-modal');
const mathContent = $('math-content');
let modalLanguage = 'en';

// KaTeX and Prism are only needed inside the modal, so load them on first open.
let modalLibs = null;
function loadModalLibs() {
  modalLibs ??= Promise.all([
    import('katex/dist/contrib/auto-render'),
    import('prismjs'),
    import('katex/dist/katex.min.css'),
    import('prism-themes/themes/prism-nord.css'),
  ]).then(async ([autoRender, prism]) => {
    const Prism = prism.default;
    globalThis.Prism = Prism; // language components register themselves on the global
    await import('prismjs/components/prism-javascript.js');
    return { renderMathInElement: autoRender.default, Prism };
  });
  return modalLibs;
}

async function renderModalContent() {
  const { renderMathInElement, Prism } = await loadModalLibs();
  mathContent.innerHTML = modalCopy[modalLanguage];
  renderMathInElement(mathContent, {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '$', right: '$', display: false },
    ],
  });
  Prism.highlightAllUnder(mathContent);
}
$('open-math').addEventListener('click', () => { renderModalContent(); mathModal.hidden = false; });
$('close-math').addEventListener('click', () => { mathModal.hidden = true; });
mathModal.addEventListener('click', (e) => { if (e.target === mathModal) mathModal.hidden = true; });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') mathModal.hidden = true; });
$('language-toggle').addEventListener('click', () => {
  modalLanguage = modalLanguage === 'en' ? 'zhTW' : 'en';
  renderModalContent();
});

/* ─── Main loop ───────────────────────────────────────────────────── */
function animate() {
  requestAnimationFrame(animate);
  if (ui.playing) {
    const k = sim.substepsPerFrame();
    applyPointer(k);
    const t0 = performance.now();
    sim.frame();
    simMs = 0.9 * simMs + 0.1 * (performance.now() - t0);
    lastSub = k;
    dirty = true;
  } else if (pointer && pointer.down && ui.tool === 'spawn') {
    applyPointer(sim.substepsPerFrame());
    dirty = true;
  }
  if (!dirty) return;
  dirty = false;
  updateParticles();
  updateGrid();
  updateSelection();
  updateBrush();
  updatePhases();
  updateStats();
  updateInspector(!ui.playing);
  renderer.render(scene, camera);
}

rebuildGridGeometry();
renderLegend();
loadScene();
resize();
animate();
