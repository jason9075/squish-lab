import * as THREE from 'three';
import { PAL, hex } from './palette.js';
import { makeLines } from './layers.js';
import { BOX_METERS } from '../mpm.js';

/*
 * Renderer, scene and an orthographic camera that fits the unit simulation box into the canvas,
 * plus the box backdrop and the 20 cm ruler under it.
 *
 * Render order: backdrop -2 · walls -1 · grid lines / ruler 0 · node mass, cells 1 · particles or
 * the realistic surface 2 · obstacles 3 · velocity arrows 4 · utensil 5 · selection 6–7 · brush 8
 */
export function createStage({ canvas, container, statsEl, scaleLabel, onResize }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = hex(PAL.base);
  const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);

  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: PAL.crust }));
  backdrop.position.set(0.5, 0.5, 0);
  backdrop.renderOrder = -2;
  scene.add(backdrop);

  const ruler = makeLines(scene, 2 + 2 * 5, PAL.overlay2, 1, 0);

  // Everything in box units, recomputed on resize so the ruler keeps a fixed pixel gap.
  function updateRuler(x0, len, y, tick) {
    const P = [x0, y, 0, x0 + len, y, 0];
    for (let k = 0; k <= 4; k++) {
      const hgt = k % 4 === 0 ? tick : tick / 2;
      P.push(x0 + (len * k) / 4, y - hgt, 0, x0 + (len * k) / 4, y + hgt, 0);
    }
    ruler.pos.set(P);
    ruler.geo.attributes.position.needsUpdate = true;
    ruler.geo.setDrawRange(0, P.length / 3);
  }

  const stage = {
    renderer, scene, camera,
    view: { left: 0, right: 1, top: 1, bottom: 0 },
    /** device pixels per box width */
    pxPerUnit: 1,
    /** { x, y, size }: a square region to zoom into, or null for the whole box */
    focus: null,

    setFocus(focus) {
      stage.focus = focus ?? null;
      stage.resize();
    },

    resize() {
      const w = container.clientWidth, h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      // Fit the unit box with a pixel margin, reserving room at the bottom for the ruler and
      // the stats line (which may wrap to two lines on a phone).
      const M = 10, BOTTOM = statsEl.offsetHeight + 40;
      const side = Math.max(1, Math.min(w - 2 * M, h - M - BOTTOM)); // CSS px of the square region
      const top = M + (h - M - BOTTOM - side) / 2;                    // px from the stage top to it
      const { x: cx, y: cy, size } = stage.focus ?? { x: 0.5, y: 0.5, size: 1 };
      const s = side / size;                                          // CSS px per box width
      const x0 = cx - size / 2, y0 = cy - size / 2, y1 = cy + size / 2;
      const view = stage.view;
      Object.assign(view, { left: cx - w / s / 2, right: cx + w / s / 2, top: y1 + top / s, bottom: y1 + (top - h) / s });
      const rulerY = y0 - 20 / s;
      updateRuler(x0, size, rulerY, 6 / s);
      scaleLabel.textContent = `${+(size * BOX_METERS * 100).toFixed(1)} cm`;
      Object.assign(camera, view);
      camera.updateProjectionMatrix();
      stage.pxPerUnit = s * renderer.getPixelRatio();
      // HTML label in the gap of the ruler line
      const [lx, ly] = stage.toPixels(cx, rulerY);
      scaleLabel.style.left = `${lx}px`;
      scaleLabel.style.top = `${ly}px`;
      onResize?.();
    },

    /** Box coordinates → CSS pixels inside the stage. */
    toPixels(x, y) {
      const view = stage.view;
      return [
        ((x - view.left) / (view.right - view.left)) * container.clientWidth,
        ((view.top - y) / (view.top - view.bottom)) * container.clientHeight,
      ];
    },

    /** Pointer event → box coordinates. */
    toDomain(e) {
      const r = canvas.getBoundingClientRect(), view = stage.view;
      return [
        view.left + ((e.clientX - r.left) / r.width) * (view.right - view.left),
        view.top - ((e.clientY - r.top) / r.height) * (view.top - view.bottom),
      ];
    },

    render() { renderer.render(scene, camera); },
  };

  new ResizeObserver(() => stage.resize()).observe(container);
  return stage;
}
