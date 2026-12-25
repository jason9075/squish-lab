import * as THREE from 'three';
import { WATER, SNOW } from '../mpm.js';
import { hex } from '../render/palette.js';

/*
 * "Realistic" look: melt the particles into continuous water, jelly and snow.
 *
 * Pass 1 (density): every particle is splatted into an offscreen target as a smooth kernel
 *   W(r) = (1 − r²/h²)³ with h = 1.25 Δx, one color channel per material (R water, G jelly, B snow).
 *   The alpha channel carries a per-material extra, weighted the same way: foam (speed) for water,
 *   packing (1 − Jp) for snow. This is P2G again, onto the pixels instead of the simulation grid.
 * Pass 2 (composite): a quad over the box reads the target. Where the summed density passes a
 *   threshold there is material; its gradient gives a surface normal for fake 2-D lighting, and the
 *   channel mix picks the material's shading. Snow also gets small grains that move with it.
 */

const KERNEL_H = 1.25; // kernel radius in cells; 4 particles per cell → interior density ≈ π h² / Δx² before normalising

const SPLAT_VERT = /* glsl */ `
  attribute float aMat; attribute float aAux;
  uniform float uSize;
  varying vec4 vW;
  void main() {
    vW = vec4(vec3(equal(vec3(aMat), vec3(0.0, 1.0, 2.0))), aAux);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize;
  }`;
const SPLAT_FRAG = /* glsl */ `
  uniform float uNorm;
  varying vec4 vW;
  void main() {
    vec2 d = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(d, d);
    if (r2 >= 1.0) discard;
    float k = 1.0 - r2;
    gl_FragColor = vW * (k * k * k * uNorm);
  }`;

const COMPOSITE_VERT = /* glsl */ `
  void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tDensity;
  uniform vec2 uResolution;   // drawing buffer size (px)
  uniform vec2 uTexel;        // one density texel in uv
  uniform float uInv;         // undo the splat scale used for 8-bit targets
  uniform float uGradScale;   // turns a density difference into a slope per kernel radius
  uniform vec3 uWaterShallow, uWaterDeep, uJellyEdge, uJellyCore, uSnowLoose, uSnowPacked;

  vec4 dens(vec2 uv) { return texture2D(tDensity, uv) * uInv; }
  float total(vec2 uv) { vec4 d = dens(uv); return d.r + d.g + d.b; }

  void main() {
    vec2 uv = gl_FragCoord.xy / uResolution;
    vec4 d = dens(uv);
    float rho = d.r + d.g + d.b;
    if (rho < 0.02) discard;

    // material weights: a sharp softmax of the three channels so interfaces stay crisp
    vec3 w = d.rgb * d.rgb * d.rgb;
    w /= max(w.r + w.g + w.b, 1e-6);
    float extra = d.a / rho;

    // coverage: where the density field crosses the material's threshold
    float thr = dot(w, vec3(0.22, 0.35, 0.25));
    float soft = dot(w, vec3(0.05, 0.02, 0.06));
    float cover = smoothstep(thr - soft, thr + soft, rho);
    if (cover <= 0.0) discard;
    float depth = smoothstep(thr, thr + 0.7, rho);   // 0 at the surface → 1 deep inside
    float rim = 1.0 - smoothstep(thr, thr + 0.2, rho);

    // surface normal from the density gradient, light from the upper left. Inside the material the
    // gradient is only particle noise, so the relief fades out with depth and the inside reads flat.
    vec2 e = uTexel * 2.5;
    vec2 g = vec2(total(uv + vec2(e.x, 0.0)) - total(uv - vec2(e.x, 0.0)),
                  total(uv + vec2(0.0, e.y)) - total(uv - vec2(0.0, e.y))) * uGradScale;
    g *= 1.0 - 0.9 * smoothstep(0.0, 0.6, depth);
    vec3 N = normalize(vec3(-g, 1.0));
    vec3 L = normalize(vec3(-0.45, 0.65, 0.6));
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float diff = clamp(dot(N, L), 0.0, 1.0);
    float nh = max(dot(N, H), 0.0);

    // water: deepens toward the inside, bright rim, foam where it moves fast, sharp glints
    vec3 water = mix(uWaterShallow, uWaterDeep, depth);
    water += rim * 0.30 * vec3(0.75, 0.92, 1.0);
    water = mix(water, vec3(0.92, 0.97, 1.0), smoothstep(0.15, 0.8, extra) * 0.85);
    water += pow(nh, 60.0) * 0.7;
    float waterA = mix(0.72, 0.92, depth);

    // jelly: dark saturated edge, glowing core, broad glossy highlight
    vec3 jelly = mix(uJellyEdge, uJellyCore, depth) * (0.8 + 0.3 * diff);
    jelly += pow(nh, 22.0) * 0.75 + rim * 0.1;
    float jellyA = mix(0.8, 0.95, depth);

    // snow: matte, packed snow whiter and smoother, loose snow bluish grey
    vec3 snow = mix(uSnowLoose, uSnowPacked, extra) * (0.7 + 0.35 * diff);
    snow += rim * 0.06;
    float snowA = 1.0;

    vec3 col = w.r * water + w.g * jelly + w.b * snow;
    float a = (w.r * waterA + w.g * jellyA + w.b * snowA) * cover;
    gl_FragColor = vec4(col, a);
  }`;

const GRAIN_FRAG = /* glsl */ `
  varying vec4 vColor;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    if (dot(d, d) > 0.25) discard;
    gl_FragColor = vColor;
  }`;
const GRAIN_VERT = /* glsl */ `
  attribute vec4 rgba; varying vec4 vColor; uniform float uSize;
  void main() {
    vColor = rgba;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize;
  }`;

function hash01(i) {
  // integer hash → [0, 1); stable per particle index
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function createRealisticView({ sim, ui, stage }) {
  const { renderer, scene, camera } = stage;
  const floatOK = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  // 8-bit targets clamp at 1, so splat at a fraction of the strength and scale back when reading
  const SPLAT_SCALE = floatOK ? 1 : 0.2;
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: floatOK ? THREE.HalfFloatType : THREE.UnsignedByteType,
    format: THREE.RGBAFormat, depthBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  const bufferSize = new THREE.Vector2();
  let rtScale = 1;

  /* pass 1: density splats, in their own scene */
  const cap = sim.capacity;
  const splatGeo = new THREE.BufferGeometry();
  const sPos = new Float32Array(cap * 3), sMat = new Float32Array(cap), sAux = new Float32Array(cap);
  splatGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3).setUsage(THREE.DynamicDrawUsage));
  splatGeo.setAttribute('aMat', new THREE.BufferAttribute(sMat, 1).setUsage(THREE.DynamicDrawUsage));
  splatGeo.setAttribute('aAux', new THREE.BufferAttribute(sAux, 1).setUsage(THREE.DynamicDrawUsage));
  const splatMat = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: 8 }, uNorm: { value: 1 } },
    vertexShader: SPLAT_VERT, fragmentShader: SPLAT_FRAG,
    depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
  });
  const splats = new THREE.Points(splatGeo, splatMat);
  splats.frustumCulled = false;
  const splatScene = new THREE.Scene();
  splatScene.add(splats);

  /* pass 2: composite quad over the box, where the particles would be drawn */
  const composite = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.ShaderMaterial({
    uniforms: {
      tDensity: { value: target.texture },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uTexel: { value: new THREE.Vector2(1, 1) },
      uInv: { value: 1 / SPLAT_SCALE },
      uGradScale: { value: 1 },
      uWaterShallow: { value: hex('#8fd3f4') }, uWaterDeep: { value: hex('#2468aa') },
      uJellyEdge: { value: hex('#a8325a') }, uJellyCore: { value: hex('#ff9fbd') },
      uSnowLoose: { value: hex('#d3d9e8') }, uSnowPacked: { value: hex('#ffffff') },
    },
    vertexShader: COMPOSITE_VERT, fragmentShader: COMPOSITE_FRAG,
    transparent: true, depthTest: false, depthWrite: false,
  }));
  composite.position.set(0.5, 0.5, 0);
  composite.renderOrder = 2;
  composite.frustumCulled = false;
  scene.add(composite);

  /* snow grains: tiny specks riding on the snow particles */
  const grainGeo = new THREE.BufferGeometry();
  const gPos = new Float32Array(cap * 3), gCol = new Float32Array(cap * 4);
  grainGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3).setUsage(THREE.DynamicDrawUsage));
  grainGeo.setAttribute('rgba', new THREE.BufferAttribute(gCol, 4).setUsage(THREE.DynamicDrawUsage));
  const grains = new THREE.Points(grainGeo, new THREE.ShaderMaterial({
    uniforms: { uSize: { value: 2 } },
    vertexShader: GRAIN_VERT, fragmentShader: GRAIN_FRAG,
    transparent: true, depthTest: false, depthWrite: false,
  }));
  grains.frustumCulled = false;
  grains.renderOrder = 2.5;
  scene.add(grains);

  /** Match the density target to the canvas (at CSS-pixel resolution, enough for a smooth field). */
  function resize() {
    renderer.getDrawingBufferSize(bufferSize);
    rtScale = 1 / renderer.getPixelRatio();
    const w = Math.max(1, Math.round(bufferSize.x * rtScale)), h = Math.max(1, Math.round(bufferSize.y * rtScale));
    target.setSize(w, h);
    const u = composite.material.uniforms;
    u.uResolution.value.copy(bufferSize);
    u.uTexel.value.set(1 / w, 1 / h);
  }

  function update() {
    const on = ui.look === 'realistic';
    composite.visible = grains.visible = on;
    if (!on) return;
    const { count, px, py, vx, vy, mat, Jp, dx } = sim;
    let g = 0;
    for (let p = 0; p < count; p++) {
      sPos[3 * p] = px[p]; sPos[3 * p + 1] = py[p];
      sMat[p] = mat[p];
      if (mat[p] === WATER) {
        const s = Math.hypot(vx[p], vy[p]);
        sAux[p] = Math.min(1, Math.max(0, (s - 3.5) / 4)); // foam above ~0.7 m/s
      } else if (mat[p] === SNOW) {
        sAux[p] = Math.min(1, Math.max(0, (1 - Jp[p]) / 0.25)); // packed when Jp drops below 1
        // about a third of the snow particles show a grain, light or dark
        const hsh = hash01(p);
        if (hsh < 0.35) {
          gPos[3 * g] = px[p]; gPos[3 * g + 1] = py[p];
          const light = hsh < 0.2;
          gCol.set(light ? [1, 1, 1, 0.55] : [0.55, 0.6, 0.75, 0.35], 4 * g);
          g++;
        }
      } else sAux[p] = 0;
    }
    for (const a of ['position', 'aMat', 'aAux']) splatGeo.attributes[a].needsUpdate = true;
    splatGeo.setDrawRange(0, count);
    grainGeo.attributes.position.needsUpdate = true;
    grainGeo.attributes.rgba.needsUpdate = true;
    grainGeo.setDrawRange(0, g);

    const h = KERNEL_H * dx;
    const hPx = h * stage.pxPerUnit * rtScale; // kernel radius in density-target pixels
    splatMat.uniforms.uSize.value = 2 * hPx;
    // normalise so the inside of the material reads ≈ 1: 4 particles per Δx² × ∫W dA = π h² / 4
    splatMat.uniforms.uNorm.value = SPLAT_SCALE * (dx * dx) / (Math.PI * h * h);
    composite.material.uniforms.uGradScale.value = hPx / 5; // gradient taken over ±2.5 texels
    grains.material.uniforms.uSize.value = Math.max(1.5, stage.pxPerUnit * dx * 0.18);
  }

  /** Pass 1; call before the main render. */
  function renderDensity() {
    if (ui.look !== 'realistic') return;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(splatScene, camera);
    renderer.setRenderTarget(null);
  }

  return { update, resize, renderDensity };
}
