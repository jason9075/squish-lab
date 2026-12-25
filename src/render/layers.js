import * as THREE from 'three';

// Dynamic point and line layers whose buffers are refilled from the simulation each frame.

const POINT_VERT = /* glsl */ `
  attribute vec4 rgba; attribute float psize; varying vec4 vColor; uniform float uSize;
  void main() {
    vColor = rgba;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize * psize;
  }`;
const POINT_FRAG = /* glsl */ `
  varying vec4 vColor; uniform float uRound;
  void main() {
    if (uRound > 0.5) { vec2 d = gl_PointCoord - 0.5; if (dot(d, d) > 0.25) discard; }
    gl_FragColor = vColor;
  }`;

/** Points with per-point RGBA and size (a multiple of the uSize uniform, in device pixels). */
export function makePoints(scene, capacity, round, order) {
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
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    transparent: true, depthTest: false, depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = order;
  scene.add(points);
  return { points, geo, pos, col, size, mat };
}

export function makeLines(scene, capacity, color, opacity, order, Kind = THREE.LineSegments) {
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

/** Replace a line layer's vertices with [[x, y], …]. */
export function setLoop(layer, pts) {
  layer.pos.fill(0);
  pts.forEach(([x, y], k) => { layer.pos[3 * k] = x; layer.pos[3 * k + 1] = y; });
  layer.geo.attributes.position.needsUpdate = true;
  layer.geo.setDrawRange(0, pts.length);
}

/** k points on a circle, optionally mapped through the 2×2 matrix M (row-major). */
export function circlePts(cx, cy, r, k = 48, M = [1, 0, 0, 1]) {
  const out = [];
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2, x = r * Math.cos(a), y = r * Math.sin(a);
    out.push([cx + M[0] * x + M[1] * y, cy + M[2] * x + M[3] * y]);
  }
  return out;
}
