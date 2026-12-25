import { isUtensil } from '../colliders.js';

export const SPAWN_R = 0.035;         // radius of a spawned disk (box units)
const ROTATE_PER_UNIT = 6;            // radians per box width of horizontal right-drag
const TOOL_FOLLOW = 0.3;              // fraction of the gap to the pointer a utensil closes per frame

/*
 * Pointer input on the canvas. Left button uses the current tool; right button (held) rotates the
 * utensil by dragging sideways. While rotating, the utensil stays put; afterwards it keeps its
 * offset from the cursor so it does not jump back under it. Pressing a second button mid-drag
 * arrives as a pointermove with new e.buttons, so every button change goes through syncButtons.
 */
export function createInput({ sim, ui, stage, invalidate }, { canvas, onSelect }) {
  const toolOffset = { x: 0, y: 0 };
  const toolPose = { x: 0, y: 0, a: 0 };
  let spawnTick = 0;

  const input = {
    /** { x, y, lastX, lastY, down, rotating, pivot, rotLastX } in box units, or null off the canvas */
    pointer: null,

    /** Where the utensil should be: under the cursor, or pinned while rotating. */
    toolTarget() {
      const p = input.pointer;
      if (p.rotating) return p.pivot;
      return [p.x + toolOffset.x, p.y + toolOffset.y];
    },

    cursor() {
      return ui.tool === 'inspect' ? 'pointer' : isUtensil(ui.tool) ? 'grab' : 'crosshair';
    },

    refreshCursor() {
      canvas.style.cursor = input.pointer?.rotating ? 'ew-resize' : input.cursor();
    },

    /** Let go of whatever the left button was doing. */
    release() {
      if (input.pointer) input.pointer.down = false;
      sim.mouse.active = false;
      sim.moveTool(0, 0, 0, false);
      invalidate();
    },

    rotateTool(da) {
      if (!isUtensil(ui.tool)) return;
      ui.toolAngle += da;
      invalidate();
    },

    /** Turn pointer motion into simulator input before a frame of `subSteps` substeps. */
    apply(subSteps) {
      const m = sim.mouse, pointer = input.pointer;
      if (isUtensil(ui.tool)) {
        // The utensil eases toward the pointer instead of snapping to it. The simulation runs in
        // slow motion, so a raw hand movement would be a violent jerk that flings the load off.
        const down = !!pointer && pointer.down;
        if (down) {
          const [tx, ty] = input.toolTarget();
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
      // velocity in simulation units: box widths per simulated second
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
    },
  };

  /** ui.dragParticle (a lesson): the inspected particle follows the pointer, at rest. */
  function dragSelected() {
    const { x, y, size } = stage.focus ?? { x: 0.5, y: 0.5, size: 1 }, p = ui.selected, r = size / 2 - 1.6 * sim.dx;
    sim.px[p] = Math.min(x + r, Math.max(x - r, input.pointer.x));
    sim.py[p] = Math.min(y + r, Math.max(y - r, input.pointer.y));
    sim.vx[p] = sim.vy[p] = 0;
    invalidate();
  }

  function onLeftDown() {
    const p = input.pointer;
    p.down = true;
    p.lastX = p.x; p.lastY = p.y;
    if (ui.dragParticle && ui.selected >= 0) {
      dragSelected();
    } else if (ui.tool === 'inspect') {
      ui.selected = sim.nearest(p.x, p.y, 0.05);
      onSelect();
    } else if (ui.tool === 'spawn') {
      sim.addDisk(p.x, p.y, SPAWN_R, ui.spawnMat);
      spawnTick = 0;
    }
  }

  function syncButtons(e) {
    const p = input.pointer;
    const left = (e.buttons & 1) !== 0, right = (e.buttons & 2) !== 0;
    if (right && !p.rotating && isUtensil(ui.tool)) {
      p.pivot = input.toolTarget();
      p.rotating = true;
      p.rotLastX = p.x;
    } else if (!right && p.rotating) {
      p.rotating = false;
      toolOffset.x = p.pivot[0] - p.x;
      toolOffset.y = p.pivot[1] - p.y;
    }
    if (left && !p.down) onLeftDown();
    else if (!left && p.down) input.release();
    if (!left && !right) { toolOffset.x = 0; toolOffset.y = 0; }
    input.refreshCursor();
    invalidate();
  }

  function track(e) {
    const [x, y] = stage.toDomain(e);
    if (!input.pointer) input.pointer = { x, y, lastX: x, lastY: y, down: false, rotating: false };
    const p = input.pointer;
    if (p.rotating) {
      ui.toolAngle -= (x - p.rotLastX) * ROTATE_PER_UNIT;
      p.rotLastX = x;
    }
    p.x = x; p.y = y;
    if (ui.dragParticle && p.down && ui.selected >= 0) dragSelected();
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    track(e);
    syncButtons(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    track(e);
    const p = input.pointer;
    if (p.down !== ((e.buttons & 1) !== 0) || p.rotating !== ((e.buttons & 2) !== 0)) syncButtons(e);
    invalidate();
  });
  canvas.addEventListener('pointerup', (e) => { track(e); syncButtons(e); });
  canvas.addEventListener('pointercancel', () => {
    input.release();
    if (input.pointer) input.pointer.rotating = false;
    toolOffset.x = 0; toolOffset.y = 0;
  });
  canvas.addEventListener('pointerleave', (e) => {
    if (e.buttons) return; // pointer capture keeps a drag alive outside the canvas
    input.release();
    input.pointer = null;
    toolOffset.x = 0; toolOffset.y = 0;
    invalidate();
  });
  canvas.addEventListener('wheel', (e) => {
    if (!isUtensil(ui.tool)) return;
    e.preventDefault();
    input.rotateTool(-e.deltaY * 0.0025);
  }, { passive: false });

  return input;
}
