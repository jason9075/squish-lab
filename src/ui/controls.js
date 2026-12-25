import { BOX_METERS } from '../mpm.js';
import { SCENES } from '../scenes.js';
import { OBSTACLES, isUtensil } from '../colliders.js';
import { LEGENDS } from '../views/particles.js';

const $ = (id) => document.getElementById(id);

/**
 * The side panel, the transport buttons and the keyboard. Returns the actions main.js needs at start-up.
 * `parts` holds the pieces they drive: colliders and grid views, pointer input, read-outs, the modal.
 */
export function createControls(ctx, { colliders, grid, input, readouts, modal }) {
  const { sim, ui, stage, invalidate } = ctx;

  /* ── transport ── */
  const playBtn = $('btn-play');
  function setPlaying(v) {
    ui.playing = v;
    playBtn.textContent = v ? 'Pause' : 'Play';
    playBtn.classList.toggle('paused', !v);
    invalidate();
  }
  function substep() { setPlaying(false); sim.substep(); invalidate(); }
  function stepPhase() {
    setPlaying(false);
    if (ui.gridView === 'none') setGridView('velocity');
    sim.stepPhase();
    invalidate();
  }
  playBtn.addEventListener('click', () => setPlaying(!ui.playing));
  $('btn-substep').addEventListener('click', substep);
  $('btn-phase').addEventListener('click', stepPhase);
  $('btn-reset').addEventListener('click', () => loadScene());

  /* ── scene ── */
  function loadScene(key = ui.scene) {
    const scene = SCENES[key];
    ui.scene = key;
    ui.blewUp = false;
    sim.clear();
    scene.build(sim);
    ui.selected = scene.pick ? sim.nearest(...scene.pick, 1) : -1;
    readouts.updateInspector(true);
    invalidate();
  }

  const sceneSel = $('scene');
  for (const [key, s] of Object.entries(SCENES)) if (!s.lesson) sceneSel.add(new Option(s.label, key));
  sceneSel.value = ui.scene;
  sceneSel.addEventListener('change', () => loadScene(sceneSel.value));

  function setObstacles(key) { colliders.setObstacles(key); invalidate(); }
  const obstacleSel = $('obstacles');
  for (const [key, o] of Object.entries(OBSTACLES)) obstacleSel.add(new Option(o.label, key));
  obstacleSel.value = ui.obstacles;
  obstacleSel.addEventListener('change', () => {
    setObstacles(obstacleSel.value);
    // obstacles sit in the middle of the box, so pour material onto them from above
    if (obstacleSel.value !== 'none' && ui.scene !== 'empty') sceneSel.value = 'pour';
    loadScene(sceneSel.value);
  });

  function setResolution(n) {
    $('resolution').value = n;
    sim.setResolution(n);
    sim.setObstacles(OBSTACLES[ui.obstacles].shapes);
    grid.rebuild();
  }
  $('resolution').addEventListener('change', (e) => { setResolution(Number(e.target.value)); loadScene(); });

  /* ── tools ── */
  function segmented(id, onPick) {
    const root = $(id);
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      root.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
      onPick(b.dataset.value);
    });
  }

  function selectTool(v) {
    ui.tool = v;
    input.release();
    colliders.setUtensil(v);
    $('tool').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x.dataset.value === v));
    $('spawn-mat').classList.toggle('disabled', v !== 'spawn');
    $('rotate-row').style.display = isUtensil(v) ? '' : 'none';
    input.refreshCursor();
    invalidate();
  }
  segmented('tool', selectTool);
  const TOOL_KEYS = [...$('tool').querySelectorAll('button')].map((b) => b.dataset.value);
  segmented('spawn-mat', (v) => { ui.spawnMat = Number(v); });
  $('rot-ccw').addEventListener('click', () => input.rotateTool(Math.PI / 12));
  $('rot-cw').addEventListener('click', () => input.rotateTool(-Math.PI / 12));

  /* ── view ── */
  function renderLegend() {
    const L = ui.look === 'particles' ? LEGENDS[ui.colorMode] : null, el = $('legend');
    if (!L) { el.innerHTML = ''; return; }
    const grad = L.stops.map((c) => '#' + c.getHexString()).join(', ');
    el.innerHTML = `<div class="bar" style="background:linear-gradient(90deg, ${grad})"></div>
      <div class="ends"><span>${L.lo}</span><span>${L.hi}</span></div><div>${L.caption}</div>`;
  }

  function setLook(v) {
    ui.look = v;
    $('look').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x.dataset.value === v));
    // the color modes only apply to the particle look
    $('color-mode').disabled = v !== 'particles';
    renderLegend();
    invalidate();
  }
  segmented('look', setLook);

  function setGridLines(v) { ui.gridLines = v; $('grid-lines').checked = v; invalidate(); }
  function setColorMode(v) { ui.colorMode = $('color-mode').value = v; renderLegend(); invalidate(); }
  function setGridView(v) { ui.gridView = $('grid-view').value = v; invalidate(); }
  $('color-mode').addEventListener('change', (e) => setColorMode(e.target.value));
  $('grid-view').addEventListener('change', (e) => setGridView(e.target.value));
  $('grid-lines').addEventListener('change', (e) => setGridLines(e.target.checked));

  /* ── physics sliders, each with a reset button ── */
  // E is logarithmic: 200 … 20000
  const sliders = {
    'p-E': { out: 'o-E', apply: (v) => { sim.E = 200 * 100 ** (v / 100); sim.updateDt(); return Math.round(sim.E).toString(); } },
    'p-nu': { out: 'o-nu', apply: (v) => { sim.nu = v; return v.toFixed(2); } },
    'p-g': { out: 'o-g', apply: (v) => { sim.gravity = v / BOX_METERS; return `${v.toFixed(1)} m/s²`; } },
    'p-xi': { out: 'o-xi', apply: (v) => { sim.hardening = v; return v.toFixed(1); } },
    'p-mu': { out: 'o-mu', apply: (v) => { sim.friction = v; return v.toFixed(2); } },
    'p-dt': { out: 'o-dt', apply: (v) => { sim.dtScale = v; sim.updateDt(); return `${v.toFixed(1)}×`; } },
    'p-speed': { out: 'o-speed', apply: (v) => { sim.frameTime = 2e-3 * v; return `${v.toFixed(2)}×`; } },
  };
  for (const [id, s] of Object.entries(sliders)) {
    const slider = $(id);
    // the reset button restores the default written in index.html
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'slider-reset';
    reset.textContent = '↺';
    reset.title = `Reset to ${s.apply(Number(slider.defaultValue))}`;
    reset.setAttribute('aria-label', `Reset ${slider.labels[0]?.firstChild?.textContent.trim() ?? id}`);
    $(s.out).after(reset);
    const run = () => {
      $(s.out).textContent = s.apply(Number(slider.value));
      reset.disabled = slider.value === slider.defaultValue;
      invalidate();
    };
    reset.addEventListener('click', (e) => {
      e.preventDefault(); // keep the click from reaching the label's range input
      slider.value = slider.defaultValue;
      run();
    });
    slider.addEventListener('input', run);
    s.set = (v = slider.defaultValue) => { slider.value = v; run(); };
    run();
  }

  /**
   * Put the whole page in a known state: everything at its default except what `setup` names.
   * Keys: scene, tool, obstacles, colorMode, gridView, gridLines, playing, focus, dragParticle,
   * marker, and sliders: { id: value }.
   */
  function applySetup(setup = {}) {
    for (const [id, s] of Object.entries(sliders)) s.set(setup.sliders?.[id]);
    obstacleSel.value = setup.obstacles ?? 'none';
    setObstacles(obstacleSel.value);
    setResolution(64);
    setLook('particles');
    setColorMode(setup.colorMode ?? 'material');
    setGridView(setup.gridView ?? 'none');
    setGridLines(setup.gridLines ?? false);
    ui.dragParticle = setup.dragParticle ?? false;
    ui.marker = setup.marker ?? 'all';
    selectTool(setup.tool ?? 'brush');
    const scene = setup.scene ?? 'three';
    if (!SCENES[scene].lesson) sceneSel.value = scene;
    loadScene(scene);
    stage.setFocus(setup.focus);
    setPlaying(setup.playing ?? true);
  }

  /* ── keyboard ── */
  window.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, select, textarea') || modal.isOpen()) return;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); setPlaying(!ui.playing); }
    else if (k === 's') substep();
    else if (k === 'p') stepPhase();
    else if (k === 'r') loadScene();
    else if (k === 'g') setGridLines(!ui.gridLines);
    else if (k === 'v') setLook(ui.look === 'particles' ? 'realistic' : 'particles');
    else if (k === 'q') input.rotateTool(Math.PI / 12);
    else if (k === 'e') input.rotateTool(-Math.PI / 12);
    else if (e.key >= '1' && e.key <= String(TOOL_KEYS.length)) selectTool(TOOL_KEYS[Number(e.key) - 1]);
  });

  return { applySetup, setPlaying };
}
