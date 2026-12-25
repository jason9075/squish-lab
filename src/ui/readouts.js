import { SNOW, BOX_METERS } from '../mpm.js';

const fmt = (v, d = 3) => (Math.abs(v) < 1e-12 ? '0' : v.toFixed(d));
const MAT_NAME = ['Water', 'Jelly', 'Snow'];

/** Text read-outs: the stats line, the phase chips and the particle inspector. */
export function createReadouts({ sim, ui, stage }, { statsEl, phaseEls, inspectorBody }) {
  let simMs = 0, lastSub = 0, lastInspector = 0, statsHeight = -1;

  /** Record how long the last frame's simulation took. */
  function timing(ms, substeps) {
    simMs = 0.9 * simMs + 0.1 * ms;
    lastSub = substeps;
  }

  function updateStats() {
    const slow = simMs > 20;
    statsEl.innerHTML =
      `${sim.count.toLocaleString('en-US')} particles · ${sim.n}² grid · dt ${sim.dt.toExponential(1)} s · ` +
      `${lastSub || sim.substepsPerFrame()} substeps/frame · <span class="${slow ? 'warn' : ''}">${simMs.toFixed(1)} ms/frame` +
      `${slow ? ' — try a coarser grid' : ''}</span> · t = ${sim.time.toFixed(3)} s` +
      (ui.blewUp ? ' · <span class="warn">Simulation blew up: the time step is too long. Press Reset.</span>' : '');
    // the view reserves room for this line; refit if it wrapped or unwrapped
    if (statsEl.offsetHeight !== statsHeight) { statsHeight = statsEl.offsetHeight; stage.resize(); }
  }

  function updatePhases() {
    phaseEls.forEach((el, k) => {
      el.classList.toggle('next', !ui.playing && k === sim.phase);
      el.classList.toggle('done', !ui.playing && k < sim.phase);
    });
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
      return `<div style="background:rgba(249,226,175,${0.15 + 0.85 * t})">${nd.w.toFixed(3)}</div>`;
    }).join('');
    const sum = nodes.reduce((s, nd) => s + nd.w, 0);
    inspectorBody.className = '';
    inspectorBody.innerHTML = `
      <dl class="kv">
        <dt>particle</dt><dd>#${p} · ${MAT_NAME[sim.mat[p]]}</dd>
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

  function update() {
    updatePhases();
    updateStats();
    updateInspector(!ui.playing);
  }

  return { timing, update, updateInspector };
}
