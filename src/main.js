import * as THREE from 'three';
import './style.css';

import { MPM, WATER, SNOW, BOX_METERS } from './mpm.js';
import { SCENES } from './scenes.js';
import { UTENSILS, OBSTACLES } from './colliders.js';
import { modalCopy } from './explain.js';

// Flat 2D colors: keep every value in sRGB end to end (the point shader does no conversion).
// Must run before any THREE.Color is created.
THREE.ColorManagement.enabled = false;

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
  tool: 'brush',
  toolAngle: 0,
  obstacles: 'none',
  spawnMat: WATER,
  colorMode: 'material',
  gridView: 'none',
  gridLines: false,
  selected: -1,
};

/* ─── Colors ──────────────────────────────────────────────────────── */
// Catppuccin Mocha
const PAL = {
  crust: '#11111b', mantle: '#181825', base: '#1e1e2e', surface0: '#313244', surface1: '#45475a',
  surface2: '#585b70', overlay0: '#6c7086', overlay1: '#7f849c', overlay2: '#9399b2', subtext0: '#a6adc8', subtext1: '#bac2de', text: '#cdd6f4',
  rosewater: '#f5e0dc', red: '#f38ba8', peach: '#fab387', yellow: '#f9e2af', green: '#a6e3a1',
  teal: '#94e2d5', sapphire: '#74c7ec', blue: '#89b4fa', lavender: '#b4befe', mauve: '#cba6f7',
};
const hex = (h) => new THREE.Color(h);
const MAT_COLOR = [hex(PAL.sapphire), hex(PAL.red), hex(PAL.rosewater)];
const RAMP_SEQ = [PAL.surface1, PAL.blue, PAL.teal, PAL.green, PAL.yellow].map(hex);
const RAMP_DIV = [PAL.blue, PAL.lavender, PAL.text, PAL.peach, PAL.red].map(hex);

function ramp(stops, t, out) {
  t = Math.min(Math.max(t, 0), 1) * (stops.length - 1);
  const i = Math.min(Math.floor(t), stops.length - 2);
  const f = t - i, a = stops[i], b = stops[i + 1];
  out[0] = a.r + (b.r - a.r) * f; out[1] = a.g + (b.g - a.g) * f; out[2] = a.b + (b.b - a.b) * f;
  return out;
}

const LEGENDS = {
  material: null,
  speed: { stops: RAMP_SEQ, lo: '0', hi: `≥ ${(4 * BOX_METERS).toFixed(1)} m/s`, caption: 'speed |v|' },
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
scene.background = hex(PAL.base);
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
const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: PAL.crust }));
backdrop.position.set(0.5, 0.5, 0);
backdrop.renderOrder = -2;
scene.add(backdrop);
const wallLine = makeLines(8, PAL.overlay1, 1, -1, THREE.LineLoop);

// render order: grid 0 · node mass 1 · particles 2 · obstacles 3 · arrows 4 · tool 5 · selection 6–7 · brush 8
const MAX_N = 96; // finest grid offered in the Grid menu; layer buffers are sized for it
const gridLines = makeLines(2 * 2 * (MAX_N + 1), PAL.text, 0.2, 0);
const massLayer = makePoints(MAX_N * MAX_N, false, 1);
// Cells view: one square per grid cell, like a 2-D voxel map (drawn under the particles)
const cellLayer = makePoints(MAX_N * MAX_N, false, 1);
const cellCount = new Uint16Array(MAX_N * MAX_N * 3);
const particleLayer = makePoints(sim.capacity, true, 2);
const arrowLayer = makeLines(MAX_N * MAX_N * 2, PAL.yellow, 0.85, 4);
const stencilLayer = makePoints(9, true, 6);
const ellipseRest = makeLines(64, PAL.text, 0.45, 6, THREE.LineLoop);
const ellipseNow = makeLines(64, PAL.yellow, 1, 7, THREE.LineLoop);
const stencilLinks = makeLines(18, PAL.yellow, 0.35, 6);
const brush = makeLines(64, PAL.mauve, 0.7, 8, THREE.LineLoop);

/* ─── Collider meshes (obstacles and the utensil) ─────────────────── */
// Build flat meshes for the same shapes the simulator uses as signed distance fields.
function shapeMeshes(s, material, order) {
  const out = [];
  const add = (geo, x, y, rot = 0) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, 0); m.rotation.z = rot; m.renderOrder = order;
    out.push(m);
  };
  if (s.kind === 'circle') add(new THREE.CircleGeometry(s.r, 40), s.x, s.y);
  else if (s.kind === 'box') add(new THREE.PlaneGeometry(2 * s.hx, 2 * s.hy), s.x, s.y, s.angle || 0);
  else if (s.kind === 'capsule') {
    const L = Math.hypot(s.bx - s.ax, s.by - s.ay), a = Math.atan2(s.by - s.ay, s.bx - s.ax);
    const shape = new THREE.Shape();
    shape.absarc(0, 0, s.r, Math.PI / 2, (3 * Math.PI) / 2, false);
    shape.absarc(L, 0, s.r, -Math.PI / 2, Math.PI / 2, false);
    add(new THREE.ShapeGeometry(shape, 12), s.ax, s.ay, a);
  } else if (s.kind === 'arc') {
    const a0 = s.dir - s.half, a1 = s.dir + s.half, R = s.R, t = s.t;
    const t0 = [R * Math.cos(a0), R * Math.sin(a0)], t1 = [R * Math.cos(a1), R * Math.sin(a1)];
    const shape = new THREE.Shape();
    shape.absarc(0, 0, R + t, a0, a1, false);
    shape.absarc(t1[0], t1[1], t, a1, a1 + Math.PI, false);
    shape.absarc(0, 0, R - t, a1, a0, true);
    shape.absarc(t0[0], t0[1], t, a0 + Math.PI, a0 + 2 * Math.PI, false);
    add(new THREE.ShapeGeometry(shape, 48), s.x, s.y);
  }
  return out;
}

function disposeGroup(g) {
  for (const c of [...g.children]) { c.geometry.dispose(); g.remove(c); }
}

const obstacleMat = new THREE.MeshBasicMaterial({ color: PAL.overlay0, depthTest: false, depthWrite: false });
const obstacleGroup = new THREE.Group();
scene.add(obstacleGroup);

// opaque, so overlapping parts of one utensil do not show seams; idle = dim, grabbed = bright
const toolMat = new THREE.MeshBasicMaterial({ color: PAL.subtext0, depthTest: false, depthWrite: false });
const TOOL_IDLE = hex(PAL.overlay0), TOOL_ACTIVE = hex(PAL.subtext1);
const toolGroup = new THREE.Group();
scene.add(toolGroup);

function setObstacles(key) {
  ui.obstacles = key;
  sim.setObstacles(OBSTACLES[key].shapes);
  disposeGroup(obstacleGroup);
  for (const s of OBSTACLES[key].shapes) for (const m of shapeMeshes(s, obstacleMat, 3)) obstacleGroup.add(m);
  dirty = true;
}

const isUtensil = (tool) => tool in UTENSILS;

function setUtensil(key) {
  disposeGroup(toolGroup);
  if (!isUtensil(key)) { sim.setToolShapes([]); return; }
  const u = UTENSILS[key];
  sim.setToolShapes(u.shapes);
  ui.toolAngle = u.angle;
  for (const s of u.shapes) for (const m of shapeMeshes(s, toolMat, 5)) toolGroup.add(m);
}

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
  // denser grids get fainter lines so the material stays readable
  gridLines.mat.opacity = 0.2 * Math.sqrt(64 / n);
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
  // cells are centred half a cell off the nodes
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      cellLayer.pos[3 * idx] = (i + 0.5) * dx; cellLayer.pos[3 * idx + 1] = (j + 0.5) * dx;
    }
  cellLayer.geo.attributes.position.needsUpdate = true;
  cellLayer.geo.setDrawRange(0, n * n);
}

/* ─── Scale ruler: the box is 20 cm wide, ticks every 5 cm ────────── */
const scaleLabel = $('scale-label');
const ruler = makeLines(2 + 2 * 5, PAL.overlay2, 1, 0);
let rulerY = -0.035;

// y and tick size are in box units, recomputed on resize so the ruler keeps a fixed pixel gap
function updateRuler(y, tick) {
  rulerY = y;
  const P = [0, y, 0, 1, y, 0];
  for (let k = 0; k <= 4; k++) {
    const hgt = k % 4 === 0 ? tick : tick / 2;
    P.push(k / 4, y - hgt, 0, k / 4, y + hgt, 0);
  }
  ruler.pos.set(P);
  ruler.geo.attributes.position.needsUpdate = true;
  ruler.geo.setDrawRange(0, P.length / 3);
}

/* ─── Viewport ────────────────────────────────────────────────────── */
let pxPerUnit = 1; // device pixels per domain unit
const view = { left: 0, right: 1, top: 1, bottom: 0 };

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  // Fit the unit box with a pixel margin, reserving room at the bottom for the 20 cm ruler
  // and the stats line (which may wrap to two lines on a phone).
  const M = 10, BOTTOM = statsEl.offsetHeight + 40;
  const s = Math.max(1, Math.min(w - 2 * M, h - M - BOTTOM)); // CSS px per box width
  const top = M + (h - M - BOTTOM - s) / 2;                    // px from the stage top to the box top
  const sx = w / s, sy = h / s;
  Object.assign(view, { left: 0.5 - sx / 2, right: 0.5 + sx / 2, top: 1 + top / s, bottom: 1 + top / s - sy });
  updateRuler(-20 / s, 6 / s);
  Object.assign(camera, view);
  camera.updateProjectionMatrix();
  pxPerUnit = s * renderer.getPixelRatio();
  // HTML label in the gap of the ruler line
  scaleLabel.style.left = `${((0.5 - view.left) / (view.right - view.left)) * w}px`;
  scaleLabel.style.top = `${((view.top - rulerY) / (view.top - view.bottom)) * h}px`;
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
  // 4 particles per cell → rest spacing is dx/2; in Cells view shrink them to dots so the cells show
  particleLayer.mat.uniforms.uSize.value = ui.gridView === 'cells'
    ? Math.max(1.5, pxPerUnit * sim.dx * 0.15)
    : Math.max(2, pxPerUnit * sim.dx * 0.5 * 1.25);
}

function updateGrid() {
  const { n, dx, gm, pMass } = sim;
  const showMass = ui.gridView === 'mass' || ui.gridView === 'velocity';
  massLayer.points.visible = showMass;
  arrowLayer.line.visible = ui.gridView === 'velocity';
  cellLayer.points.visible = ui.gridView === 'cells';
  gridLines.line.visible = ui.gridLines;
  if (ui.gridView === 'cells') updateCells();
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

// Occupancy per cell: how many particles of each material sit in it. At rest a cell holds 4 particles,
// so the fill fades in from 1 to 4; the colour is the material with the most particles in the cell.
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
  const cellPx = pxPerUnit * dx;
  cellLayer.mat.uniforms.uSize.value = cellPx >= 8 ? cellPx - 1 : cellPx;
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
    stencilLayer.col.set([0.976, 0.886, 0.686, 0.85], 4 * k);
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
  const show = pointer && (ui.tool === 'brush' || ui.tool === 'spawn');
  brush.line.visible = !!show;
  if (show) setLoop(brush, circlePts(pointer.x, pointer.y, ui.tool === 'spawn' ? SPAWN_R : sim.mouse.radius));
}

function updateTool() {
  const show = !!pointer && isUtensil(ui.tool);
  toolGroup.visible = show;
  if (!show) return;
  // draw the pose the simulator actually used, so the utensil and the material stay in sync
  const t = sim.tool;
  const grabbed = t.active;
  const [tx, ty] = toolTarget();
  toolGroup.position.set(grabbed ? t.x : tx, grabbed ? t.y : ty, 0);
  toolGroup.rotation.z = grabbed ? t.a : ui.toolAngle;
  toolMat.color.copy(grabbed ? TOOL_ACTIVE : TOOL_IDLE);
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
  // the view reserves room for this line; refit if it wrapped or unwrapped
  if (statsEl.offsetHeight !== statsHeight) { statsHeight = statsEl.offsetHeight; resize(); }
}
let statsHeight = -1;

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
    return `<div style="background:rgba(249,226,175,${0.15 + 0.85 * t})">${nd.w.toFixed(3)}</div>`;
  }).join('');
  const sum = nodes.reduce((s, nd) => s + nd.w, 0);
  inspectorBody.className = '';
  inspectorBody.innerHTML = `
    <dl class="kv">
      <dt>particle</dt><dd>#${p} · ${['Water', 'Jelly', 'Snow'][sim.mat[p]]}</dd>
      <dt>x</dt><dd>(${fmt(sim.px[p] * BOX_METERS * 100, 2)}, ${fmt(sim.py[p] * BOX_METERS * 100, 2)}) cm</dd>
      <dt>v</dt><dd>(${fmt(sim.vx[p] * BOX_METERS)}, ${fmt(sim.vy[p] * BOX_METERS)}) m/s</dd>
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

// Mouse buttons: left = use the tool, right (held) = rotate the utensil by dragging sideways.
// While rotating, the utensil stays put; afterwards it keeps its offset from the cursor so it
// does not jump back under it. Pressing a second button mid-drag arrives as a pointermove
// with new e.buttons, so all button changes go through syncButtons.
const ROTATE_PER_UNIT = 6; // radians per box width of horizontal drag
const toolOffset = { x: 0, y: 0 };

function toolTarget() {
  if (pointer.rotating) return pointer.pivot;
  return [pointer.x + toolOffset.x, pointer.y + toolOffset.y];
}

function syncButtons(e) {
  const left = (e.buttons & 1) !== 0, right = (e.buttons & 2) !== 0;
  if (right && !pointer.rotating && isUtensil(ui.tool)) {
    pointer.pivot = toolTarget();
    pointer.rotating = true;
    pointer.rotLastX = pointer.x;
  } else if (!right && pointer.rotating) {
    pointer.rotating = false;
    toolOffset.x = pointer.pivot[0] - pointer.x;
    toolOffset.y = pointer.pivot[1] - pointer.y;
  }
  if (left && !pointer.down) onLeftDown();
  else if (!left && pointer.down) release();
  if (!left && !right) { toolOffset.x = 0; toolOffset.y = 0; }
  canvas.style.cursor = pointer.rotating ? 'ew-resize' : toolCursor();
  dirty = true;
}

function onLeftDown() {
  const { x, y } = pointer;
  pointer.down = true;
  pointer.lastX = x; pointer.lastY = y;
  if (ui.tool === 'inspect') {
    ui.selected = sim.nearest(x, y, 0.05);
    updateInspector(true);
  } else if (ui.tool === 'spawn') {
    sim.addDisk(x, y, SPAWN_R, ui.spawnMat);
    spawnTick = 0;
  }
}

function trackPointer(e) {
  const [x, y] = toDomain(e);
  if (!pointer) pointer = { x, y, lastX: x, lastY: y, down: false, rotating: false };
  if (pointer.rotating) {
    ui.toolAngle -= (x - pointer.rotLastX) * ROTATE_PER_UNIT;
    pointer.rotLastX = x;
  }
  pointer.x = x; pointer.y = y;
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  trackPointer(e);
  syncButtons(e);
});
canvas.addEventListener('pointermove', (e) => {
  trackPointer(e);
  if (pointer.down !== ((e.buttons & 1) !== 0) || pointer.rotating !== ((e.buttons & 2) !== 0)) syncButtons(e);
  dirty = true;
});
const release = () => {
  if (pointer) pointer.down = false;
  sim.mouse.active = false;
  sim.moveTool(0, 0, 0, false);
  dirty = true;
};
canvas.addEventListener('pointerup', (e) => { trackPointer(e); syncButtons(e); });
canvas.addEventListener('pointercancel', () => {
  release();
  if (pointer) pointer.rotating = false;
  toolOffset.x = 0; toolOffset.y = 0;
});
canvas.addEventListener('pointerleave', (e) => {
  if (e.buttons) return; // pointer capture keeps a drag alive outside the canvas
  release(); pointer = null; toolOffset.x = 0; toolOffset.y = 0; dirty = true;
});

function rotateTool(da) {
  if (!isUtensil(ui.tool)) return;
  ui.toolAngle += da;
  dirty = true;
}
canvas.addEventListener('wheel', (e) => {
  if (!isUtensil(ui.tool)) return;
  e.preventDefault();
  rotateTool(-e.deltaY * 0.0025);
}, { passive: false });
$('rot-ccw').addEventListener('click', () => rotateTool(Math.PI / 12));
$('rot-cw').addEventListener('click', () => rotateTool(-Math.PI / 12));

const toolPose = { x: 0, y: 0, a: 0 };
const TOOL_FOLLOW = 0.3; // fraction of the remaining gap closed per frame

// convert pointer motion to a velocity in simulation units (box widths per simulated second)
function applyPointer(subSteps) {
  const m = sim.mouse;
  if (isUtensil(ui.tool)) {
    // The utensil eases toward the pointer instead of snapping to it. The simulation runs in
    // slow motion, so a raw hand movement would be a violent jerk that flings the load off.
    const down = !!pointer && pointer.down;
    if (down) {
      const [tx, ty] = toolTarget();
      if (!sim.tool.active) Object.assign(toolPose, { x: tx, y: ty, a: ui.toolAngle });
      toolPose.x += (tx - toolPose.x) * TOOL_FOLLOW;
      toolPose.y += (ty - toolPose.y) * TOOL_FOLLOW;
      toolPose.a += (ui.toolAngle - toolPose.a) * TOOL_FOLLOW;
    }
    sim.moveTool(toolPose.x, toolPose.y, toolPose.a, down);
    m.active = false;
    return;
  }
  if (!pointer || !pointer.down || ui.tool === 'inspect') { m.active = false; return; }
  const simT = Math.max(subSteps * sim.dt, 1e-6);
  const vx = (pointer.x - pointer.lastX) / simT, vy = (pointer.y - pointer.lastY) / simT;
  pointer.lastX = pointer.x; pointer.lastY = pointer.y;
  const s = Math.min(1, 8 / (Math.hypot(vx, vy) || 1));
  if (ui.tool === 'brush') {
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

const obstacleSel = $('obstacles');
for (const [key, o] of Object.entries(OBSTACLES)) obstacleSel.add(new Option(o.label, key));
obstacleSel.value = ui.obstacles;
obstacleSel.addEventListener('change', () => {
  setObstacles(obstacleSel.value);
  // obstacles sit in the middle of the box, so pour material onto them from above
  if (obstacleSel.value !== 'none' && ui.scene !== 'empty') sceneSel.value = 'pour';
  loadScene(sceneSel.value);
});

$('resolution').addEventListener('change', (e) => {
  sim.setResolution(Number(e.target.value));
  sim.setObstacles(OBSTACLES[ui.obstacles].shapes);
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
function toolCursor() {
  return ui.tool === 'inspect' ? 'pointer' : isUtensil(ui.tool) ? 'grab' : 'crosshair';
}

function selectTool(v) {
  ui.tool = v;
  release();
  setUtensil(v);
  $('tool').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x.dataset.value === v));
  $('spawn-mat').classList.toggle('disabled', v !== 'spawn');
  $('rotate-row').style.display = isUtensil(v) ? '' : 'none';
  canvas.style.cursor = toolCursor();
  dirty = true;
}
segmented('tool', selectTool);
const TOOL_KEYS = [...$('tool').querySelectorAll('button')].map((b) => b.dataset.value);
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
  'p-g': { out: 'o-g', apply: (v) => { sim.gravity = v / BOX_METERS; return `${v.toFixed(1)} m/s²`; } },
  'p-xi': { out: 'o-xi', apply: (v) => { sim.hardening = v; return v.toFixed(1); } },
  'p-mu': { out: 'o-mu', apply: (v) => { sim.friction = v; return v.toFixed(2); } },
  'p-speed': { out: 'o-speed', apply: (v) => { sim.frameTime = 2e-3 * v; return `${v.toFixed(2)}×`; } },
};
for (const [id, s] of Object.entries(sliders)) {
  const input = $(id);
  // a reset button next to the value restores the default written in index.html
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'slider-reset';
  reset.textContent = '↺';
  reset.title = `Reset to ${s.apply(Number(input.defaultValue))}`;
  reset.setAttribute('aria-label', `Reset ${input.labels[0]?.firstChild?.textContent.trim() ?? id}`);
  $(s.out).after(reset);
  const run = () => {
    $(s.out).textContent = s.apply(Number(input.value));
    reset.disabled = input.value === input.defaultValue;
    dirty = true;
  };
  reset.addEventListener('click', (e) => {
    e.preventDefault(); // keep the click from reaching the label's range input
    input.value = input.defaultValue;
    run();
  });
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
  else if (e.key === 'q' || e.key === 'Q') rotateTool(Math.PI / 12);
  else if (e.key === 'e' || e.key === 'E') rotateTool(-Math.PI / 12);
  else if (e.key >= '1' && e.key <= String(TOOL_KEYS.length)) selectTool(TOOL_KEYS[Number(e.key) - 1]);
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
  updateTool();
  updatePhases();
  updateStats();
  updateInspector(!ui.playing);
  renderer.render(scene, camera);
}

rebuildGridGeometry();
renderLegend();
selectTool(ui.tool);
setObstacles(ui.obstacles);
loadScene();
resize();
animate();
