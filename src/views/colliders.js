import * as THREE from 'three';
import { UTENSILS, OBSTACLES, isUtensil } from '../colliders.js';
import { PAL, hex } from '../render/palette.js';
import { makeLines, setLoop, circlePts } from '../render/layers.js';
import { SPAWN_R } from '../ui/input.js';

// Flat meshes for the same shapes the simulator uses as signed distance fields.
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

/** Obstacles, the utensil and the brush ring. Also pushes the collider shapes into the simulator. */
export function createColliderView({ sim, ui, stage }, input) {
  const { scene } = stage;
  const obstacleMat = new THREE.MeshBasicMaterial({ color: PAL.overlay0, depthTest: false, depthWrite: false });
  const obstacleGroup = new THREE.Group();
  scene.add(obstacleGroup);

  // opaque, so overlapping parts of one utensil do not show seams; idle = dim, grabbed = bright
  const toolMat = new THREE.MeshBasicMaterial({ color: PAL.subtext0, depthTest: false, depthWrite: false });
  const TOOL_IDLE = hex(PAL.overlay0), TOOL_ACTIVE = hex(PAL.subtext1);
  const toolGroup = new THREE.Group();
  scene.add(toolGroup);

  const brush = makeLines(scene, 64, PAL.mauve, 0.7, 8, THREE.LineLoop);

  function setObstacles(key) {
    ui.obstacles = key;
    sim.setObstacles(OBSTACLES[key].shapes);
    disposeGroup(obstacleGroup);
    for (const s of OBSTACLES[key].shapes) for (const m of shapeMeshes(s, obstacleMat, 3)) obstacleGroup.add(m);
  }

  /** Swap the utensil for the given tool; tools that are not utensils clear it. */
  function setUtensil(key) {
    disposeGroup(toolGroup);
    if (!isUtensil(key)) { sim.setToolShapes([]); return; }
    const u = UTENSILS[key];
    sim.setToolShapes(u.shapes);
    ui.toolAngle = u.angle;
    for (const s of u.shapes) for (const m of shapeMeshes(s, toolMat, 5)) toolGroup.add(m);
  }

  function update() {
    const { pointer } = input;
    const showBrush = !!pointer && (ui.tool === 'brush' || ui.tool === 'spawn');
    brush.line.visible = showBrush;
    if (showBrush) setLoop(brush, circlePts(pointer.x, pointer.y, ui.tool === 'spawn' ? SPAWN_R : sim.mouse.radius));

    const showTool = !!pointer && isUtensil(ui.tool);
    toolGroup.visible = showTool;
    if (!showTool) return;
    // draw the pose the simulator actually used, so the utensil and the material stay in sync
    const t = sim.tool;
    const [tx, ty] = input.toolTarget();
    toolGroup.position.set(t.active ? t.x : tx, t.active ? t.y : ty, 0);
    toolGroup.rotation.z = t.active ? t.a : ui.toolAngle;
    toolMat.color.copy(t.active ? TOOL_ACTIVE : TOOL_IDLE);
  }

  return { setObstacles, setUtensil, update };
}
