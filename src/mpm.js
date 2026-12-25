// 2D explicit MLS-MPM (Hu et al. 2018, "A Moving Least Squares Material Point Method"),
// following the structure of Taichi's mpm99 example. Domain is the unit square, y points up.
//
// One substep = three phases, exposed separately so the UI can pause between them:
//   p2g()        particles -> grid: mass, momentum and stress-derived force
//   gridUpdate() momentum -> velocity, gravity, mouse force, walls
//   g2p()        grid -> particles: velocity, affine matrix C, advection

// The unit box is 20 cm wide: positions are in box widths, so 1 box/s = 0.2 m/s and
// real gravity 9.8 m/s² becomes 9.8 / 0.2 = 49 box/s². Time is in real seconds.
export const BOX_METERS = 0.2;

export const WATER = 0;
export const JELLY = 1;
export const SNOW = 2;

// ---- collider shapes (signed distance functions) --------------------------------------------
// circle  { kind, x, y, r }
// capsule { kind, ax, ay, bx, by, r }
// box     { kind, x, y, hx, hy, angle }
// arc     { kind, x, y, R, t, dir, half }  thick arc of radius R, half-thickness t, centred on
//                                           direction `dir` and spanning ±half radians
export function prepareShape(s) {
  s = { ...s };
  if (s.kind === 'box') { s.c = Math.cos(s.angle || 0); s.s = Math.sin(s.angle || 0); }
  if (s.kind === 'arc') {
    s.t0x = s.x + s.R * Math.cos(s.dir - s.half); s.t0y = s.y + s.R * Math.sin(s.dir - s.half);
    s.t1x = s.x + s.R * Math.cos(s.dir + s.half); s.t1y = s.y + s.R * Math.sin(s.dir + s.half);
  }
  return s;
}

export function shapeSdf(s, px, py) {
  switch (s.kind) {
    case 'circle': return Math.hypot(px - s.x, py - s.y) - s.r;
    case 'capsule': {
      const pax = px - s.ax, pay = py - s.ay, bax = s.bx - s.ax, bay = s.by - s.ay;
      const h = Math.min(1, Math.max(0, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
      return Math.hypot(pax - bax * h, pay - bay * h) - s.r;
    }
    case 'box': {
      const dx = px - s.x, dy = py - s.y;
      const qx = Math.abs(s.c * dx + s.s * dy) - s.hx, qy = Math.abs(-s.s * dx + s.c * dy) - s.hy;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
    }
    case 'arc': {
      const dx = px - s.x, dy = py - s.y;
      let d = Math.atan2(dy, dx) - s.dir;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      if (Math.abs(d) <= s.half) return Math.abs(Math.hypot(dx, dy) - s.R) - s.t;
      return Math.min(Math.hypot(px - s.t0x, py - s.t0y), Math.hypot(px - s.t1x, py - s.t1y)) - s.t;
    }
  }
  return Infinity;
}

export function shapesSdf(shapes, px, py) {
  let d = Infinity;
  for (let k = 0; k < shapes.length; k++) d = Math.min(d, shapeSdf(shapes[k], px, py));
  return d;
}

// distance from the origin that encloses every shape (cheap early-out for moving tools)
function boundingRadius(shapes) {
  let r = 0;
  for (const s of shapes) {
    if (s.kind === 'circle') r = Math.max(r, Math.hypot(s.x, s.y) + s.r);
    else if (s.kind === 'capsule') r = Math.max(r, Math.hypot(s.ax, s.ay) + s.r, Math.hypot(s.bx, s.by) + s.r);
    else if (s.kind === 'box') r = Math.max(r, Math.hypot(s.x, s.y) + Math.hypot(s.hx, s.hy));
    else if (s.kind === 'arc') r = Math.max(r, Math.hypot(s.x, s.y) + s.R + s.t);
  }
  return r;
}

// Reduce a sliding speed v by dv toward zero (Coulomb friction never reverses the motion).
const slide = (v, dv) => (v > 0 ? Math.max(0, v - dv) : Math.min(0, v + dv));

export class MPM {
  constructor({ n = 96, capacity = 40000 } = {}) {
    this.capacity = capacity;
    const f = () => new Float64Array(capacity);
    this.px = f(); this.py = f();
    this.vx = f(); this.vy = f();
    // affine velocity field C (APIC), row-major 2x2
    this.C00 = f(); this.C01 = f(); this.C10 = f(); this.C11 = f();
    // deformation gradient F, row-major 2x2
    this.F00 = f(); this.F01 = f(); this.F10 = f(); this.F11 = f();
    // plastic volume ratio (snow only)
    this.Jp = f();
    this.mat = new Uint8Array(capacity);
    this.count = 0;

    // material / world parameters
    this.E = 1000;          // Young's modulus
    this.nu = 0.2;          // Poisson's ratio
    this.gravity = 9.8 / BOX_METERS; // box widths / s²
    this.hardening = 10;    // snow hardening coefficient ξ: h = exp(ξ (1 - Jp))
    this.thetaC = 2.5e-2;   // snow critical compression
    this.thetaS = 4.5e-3;   // snow critical stretch
    this.frameTime = 2e-3;  // simulated seconds per rendered frame
    this.dtScale = 1;       // multiplies the safe time step; above ~4 the simulation blows up

    this.friction = 0.4;    // Coulomb friction against walls, obstacles and tools (water slips along walls)

    this.mouse = { active: false, x: 0, y: 0, vx: 0, vy: 0, radius: 0.06 };
    this.obstacles = [];
    // A kinematic rigid tool. Shapes live in its local frame; the pose moves from (x0,y0,a0)
    // to (x1,y1,a1) over one rendered frame and is interpolated per substep.
    this.tool = {
      shapes: [], radius: 0, active: false,
      x0: 0, y0: 0, a0: 0, x1: 0, y1: 0, a1: 0,
      x: 0, y: 0, a: 0, vx: 0, vy: 0, w: 0,
    };
    this._cv = new Float64Array(2);
    this._nrm = new Float64Array(2);
    this.setResolution(n);
  }

  setObstacles(shapes) {
    this.obstacles = shapes.map(prepareShape);
    this.bakeObstacles();
    const pad = 0.5 * this.dx;
    this.removeWhere((p) => shapesSdf(this.obstacles, this.px[p], this.py[p]) < pad);
  }

  // Static obstacles never move, so their distance and normal per node are computed once.
  bakeObstacles() {
    const { n, dx } = this, N = n * n;
    this.obsD = new Float32Array(N).fill(Infinity);
    this.obsNx = new Float32Array(N);
    this.obsNy = new Float32Array(N);
    if (!this.obstacles.length) return;
    const sh = this.obstacles, e = 0.25 * dx;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = i * dx, y = j * dx, idx = j * n + i;
        const d = shapesSdf(sh, x, y);
        this.obsD[idx] = d;
        if (d > 2 * dx) continue;
        const gx = shapesSdf(sh, x + e, y) - shapesSdf(sh, x - e, y);
        const gy = shapesSdf(sh, x, y + e) - shapesSdf(sh, x, y - e);
        const L = Math.hypot(gx, gy) || 1;
        this.obsNx[idx] = gx / L; this.obsNy[idx] = gy / L;
      }
  }

  setToolShapes(shapes) {
    this.tool.shapes = shapes.map(prepareShape);
    this.tool.radius = boundingRadius(this.tool.shapes);
  }

  // Called once per rendered frame with the pointer pose. A freshly grabbed tool starts at rest.
  moveTool(x, y, a, active) {
    const t = this.tool;
    if (active && !t.active) { t.x1 = x; t.y1 = y; t.a1 = a; }
    t.x0 = t.x1; t.y0 = t.y1; t.a0 = t.a1;
    t.x1 = x; t.y1 = y; t.a1 = a;
    t.x = x; t.y = y; t.a = a;
    t.active = active && t.shapes.length > 0;
    if (!t.active) { t.vx = t.vy = t.w = 0; }
  }

  // compact the particle arrays, dropping every p for which pred(p) is true
  removeWhere(pred) {
    const arrs = [this.px, this.py, this.vx, this.vy, this.C00, this.C01, this.C10, this.C11,
      this.F00, this.F01, this.F10, this.F11, this.Jp, this.mat];
    let k = 0;
    for (let p = 0; p < this.count; p++) {
      if (pred(p)) continue;
      if (k !== p) for (const a of arrs) a[k] = a[p];
      k++;
    }
    this.count = k;
  }

  setResolution(n) {
    this.n = n;
    this.dx = 1 / n;
    this.invDx = n;
    this.pVol = (this.dx * 0.5) ** 2; // 4 particles per cell
    this.pMass = this.pVol;           // density 1
    const N = n * n;
    this.gm = new Float64Array(N);
    this.gvx = new Float64Array(N);
    this.gvy = new Float64Array(N);
    this.gmw = new Float64Array(N); // water's share of each node's mass, for friction
    this.bakeObstacles();
    this.clear();
    this.updateDt();
  }

  clear() {
    this.count = 0;
    this.phase = 0;
    this.gridHasVelocity = true;
    this.gm.fill(0); this.gvx.fill(0); this.gvy.fill(0); this.gmw.fill(0);
    this.time = 0;
  }

  // Explicit integration: dt must resolve the elastic wave crossing one cell.
  updateDt() {
    const base = 1e-4 * 128 / this.n;
    this.dt = this.dtScale * base * Math.min(1, Math.sqrt(1000 / this.E));
  }

  substepsPerFrame() {
    return Math.min(200, Math.max(1, Math.ceil(this.frameTime / this.dt - 1e-9)));
  }

  addParticle(x, y, mat, vx = 0, vy = 0) {
    if (this.count >= this.capacity) return false;
    const lo = 3 * this.dx, hi = 1 - 3 * this.dx;
    if (x < lo || x > hi || y < lo || y > hi) return false;
    if (this.obstacles.length && shapesSdf(this.obstacles, x, y) < 0.5 * this.dx) return false;
    const p = this.count++;
    this.px[p] = x; this.py[p] = y;
    this.vx[p] = vx; this.vy[p] = vy;
    this.C00[p] = 0; this.C01[p] = 0; this.C10[p] = 0; this.C11[p] = 0;
    this.F00[p] = 1; this.F01[p] = 0; this.F10[p] = 0; this.F11[p] = 1;
    this.Jp[p] = 1;
    this.mat[p] = mat;
    return true;
  }

  // Jittered lattice at the rest spacing (dx/2), so every shape starts at rest density.
  addBox(x0, y0, w, h, mat, vx = 0, vy = 0) {
    const s = this.dx * 0.5;
    for (let y = y0 + s / 2; y < y0 + h; y += s)
      for (let x = x0 + s / 2; x < x0 + w; x += s)
        this.addParticle(x + (Math.random() - 0.5) * s * 0.5, y + (Math.random() - 0.5) * s * 0.5, mat, vx, vy);
  }

  addDisk(cx, cy, r, mat, vx = 0, vy = 0) {
    const s = this.dx * 0.5;
    for (let y = cy - r + s / 2; y < cy + r; y += s)
      for (let x = cx - r + s / 2; x < cx + r; x += s) {
        const jx = x + (Math.random() - 0.5) * s * 0.5, jy = y + (Math.random() - 0.5) * s * 0.5;
        if ((jx - cx) ** 2 + (jy - cy) ** 2 <= r * r) this.addParticle(jx, jy, mat, vx, vy);
      }
  }

  // ---- stepping -------------------------------------------------------------------------

  frame() {
    const k = this.substepsPerFrame();
    const t = this.tool;
    if (t.active) {
      // tool velocity over this frame, capped so a flick cannot launch the material to infinity
      const T = k * this.dt;
      let vx = (t.x1 - t.x0) / T, vy = (t.y1 - t.y0) / T;
      const s = Math.min(1, 8 / (Math.hypot(vx, vy) || 1));
      t.vx = vx * s; t.vy = vy * s;
      t.w = Math.max(-30, Math.min(30, (t.a1 - t.a0) / T));
    }
    for (let i = 0; i < k; i++) {
      if (t.active) {
        const f = (i + 1) / k;
        t.x = t.x0 + (t.x1 - t.x0) * f; t.y = t.y0 + (t.y1 - t.y0) * f; t.a = t.a0 + (t.a1 - t.a0) * f;
      }
      this.substep();
    }
    return k;
  }

  // Grid-node collision against a rigid body moving with velocity (tvx, tvy) at that node:
  // remove the approaching normal component of the relative velocity, apply Coulomb friction
  // to the tangential part. Nodes well inside the body just move with it.
  _collide(vx, vy, tvx, tvy, nx, ny, d) {
    const out = this._cv;
    if (d < -this.dx) { out[0] = tvx; out[1] = tvy; return out; }
    let rx = vx - tvx, ry = vy - tvy;
    const vn = rx * nx + ry * ny;
    if (vn < 0) {
      const tx = rx - vn * nx, ty = ry - vn * ny;
      const tl = Math.hypot(tx, ty);
      const k = tl > 1e-12 ? Math.max(0, tl + this.friction * vn) / tl : 0;
      rx = tx * k; ry = ty * k;
    }
    out[0] = tvx + rx; out[1] = tvy + ry;
    return out;
  }

  substep() {
    while (this.phase !== 0) this.stepPhase(); // finish a half-done substep first
    this.p2g(); this.gridUpdate(); this.g2p();
  }

  stepPhase() {
    if (this.phase === 0) this.p2g();
    else if (this.phase === 1) this.gridUpdate();
    else this.g2p();
  }

  // Phase 1: update F, apply the constitutive model, scatter mass + momentum (+ stress force).
  p2g() {
    const { n, dx, invDx, dt, pVol, pMass, gm, gvx, gvy, gmw } = this;
    gm.fill(0); gvx.fill(0); gvy.fill(0); gmw.fill(0);
    const mu0 = this.E / (2 * (1 + this.nu));
    const la0 = this.E * this.nu / ((1 + this.nu) * (1 - 2 * this.nu));
    const kStress = -dt * pVol * 4 * invDx * invDx;
    const xi = this.hardening, lo = 1 - this.thetaC, hi = 1 + this.thetaS;
    const { px, py, vx, vy, C00, C01, C10, C11, F00, F01, F10, F11, Jp, mat } = this;

    for (let p = 0; p < this.count; p++) {
      const c00 = C00[p], c01 = C01[p], c10 = C10[p], c11 = C11[p];
      // F <- (I + dt C) F
      const a00 = 1 + dt * c00, a01 = dt * c01, a10 = dt * c10, a11 = 1 + dt * c11;
      const g00 = F00[p], g01 = F01[p], g10 = F10[p], g11 = F11[p];
      let f00 = a00 * g00 + a01 * g10, f01 = a00 * g01 + a01 * g11;
      let f10 = a10 * g00 + a11 * g10, f11 = a10 * g01 + a11 * g11;

      const m = mat[p];
      let h = 1;
      if (m === SNOW) h = Math.max(0.1, Math.min(5, Math.exp(xi * (1 - Jp[p]))));
      else if (m === JELLY) h = 0.3;
      const mu = m === WATER ? 0 : mu0 * h;
      const la = la0 * h;

      // SVD F = U Σ Vᵀ via polar decomposition F = R S, then S = V Σ Vᵀ, U = R V.
      const th = Math.atan2(f10 - f01, f00 + f11);
      const c = Math.cos(th), s = Math.sin(th); // R = [[c,-s],[s,c]]
      const s00 = c * f00 + s * f10, s11 = -s * f01 + c * f11;
      const sb = 0.5 * ((c * f01 + s * f11) + (-s * f00 + c * f10));
      let cv = 1, sv = 0, sig1 = s00, sig2 = s11;
      if (Math.abs(sb) > 1e-12) {
        const ph = 0.5 * Math.atan2(2 * sb, s00 - s11);
        cv = Math.cos(ph); sv = Math.sin(ph);
        sig1 = cv * cv * s00 + 2 * cv * sv * sb + sv * sv * s11;
        sig2 = sv * sv * s00 - 2 * cv * sv * sb + cv * cv * s11;
      }

      if (m === SNOW) {
        const n1 = Math.min(Math.max(sig1, lo), hi), n2 = Math.min(Math.max(sig2, lo), hi);
        Jp[p] *= (sig1 / n1) * (sig2 / n2);
        sig1 = n1; sig2 = n2;
        // F = U Σ Vᵀ with U = R V
        const u00 = c * cv - s * sv, u01 = -c * sv - s * cv;
        const u10 = s * cv + c * sv, u11 = -s * sv + c * cv;
        f00 = u00 * sig1 * cv + u01 * sig2 * (-sv);
        f01 = u00 * sig1 * sv + u01 * sig2 * cv;
        f10 = u10 * sig1 * cv + u11 * sig2 * (-sv);
        f11 = u10 * sig1 * sv + u11 * sig2 * cv;
      }
      const J = sig1 * sig2;
      if (m === WATER) { const r = Math.sqrt(Math.max(J, 1e-6)); f00 = r; f01 = 0; f10 = 0; f11 = r; }
      F00[p] = f00; F01[p] = f01; F10[p] = f10; F11[p] = f11;

      // Fixed corotated stress: P Fᵀ = 2μ (F - R) Fᵀ + λ J (J - 1) I, where R = U Vᵀ.
      const d00 = f00 - c, d01 = f01 + s, d10 = f10 - s, d11 = f11 - c;
      const lj = la * J * (J - 1);
      const st00 = 2 * mu * (d00 * f00 + d01 * f01) + lj;
      const st01 = 2 * mu * (d00 * f10 + d01 * f11);
      const st10 = 2 * mu * (d10 * f00 + d11 * f01);
      const st11 = 2 * mu * (d10 * f10 + d11 * f11) + lj;
      // MLS-MPM fuses stress and APIC into one affine matrix
      const A00 = kStress * st00 + pMass * c00, A01 = kStress * st01 + pMass * c01;
      const A10 = kStress * st10 + pMass * c10, A11 = kStress * st11 + pMass * c11;

      const gx = px[p] * invDx, gy = py[p] * invDx;
      const bx = Math.floor(gx - 0.5), by = Math.floor(gy - 0.5);
      const fx = gx - bx, fy = gy - by;
      const wx0 = 0.5 * (1.5 - fx) ** 2, wx1 = 0.75 - (fx - 1) ** 2, wx2 = 0.5 * (fx - 0.5) ** 2;
      const wy0 = 0.5 * (1.5 - fy) ** 2, wy1 = 0.75 - (fy - 1) ** 2, wy2 = 0.5 * (fy - 0.5) ** 2;
      const mvx = pMass * vx[p], mvy = pMass * vy[p];
      const wet = mat[p] === WATER;
      for (let i = 0; i < 3; i++) {
        const wx = i === 0 ? wx0 : i === 1 ? wx1 : wx2;
        const dpx = (i - fx) * dx;
        for (let j = 0; j < 3; j++) {
          const w = wx * (j === 0 ? wy0 : j === 1 ? wy1 : wy2);
          const dpy = (j - fy) * dx;
          const idx = (by + j) * n + (bx + i);
          gm[idx] += w * pMass;
          if (wet) gmw[idx] += w * pMass;
          gvx[idx] += w * (mvx + A00 * dpx + A01 * dpy);
          gvy[idx] += w * (mvy + A10 * dpx + A11 * dpy);
        }
      }
    }
    this.gridHasVelocity = false;
    this.phase = 1;
  }

  // Phase 2: momentum -> velocity, external forces, boundary conditions.
  gridUpdate() {
    const { n, dx, dt, gm, gvx, gvy, gmw, mouse, obsD, obsNx, obsNy, tool } = this;
    const g = this.gravity;
    const r = mouse.radius, r2 = r * r;
    const blend = 1 - Math.exp(-dt * 400);
    const pad = 0.5 * dx, e = 0.25 * dx;
    const hasObs = this.obstacles.length > 0;
    const sh = tool.shapes, tc = Math.cos(tool.a), ts = Math.sin(tool.a);
    const toolR2 = (tool.radius + pad) ** 2;
    const cv = this._cv;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const idx = j * n + i;
        const m = gm[idx];
        if (m <= 0) continue;
        let vx = gvx[idx] / m, vy = gvy[idx] / m - dt * g;
        if (mouse.active) {
          const ddx = i * dx - mouse.x, ddy = j * dx - mouse.y, d2 = ddx * ddx + ddy * ddy;
          if (d2 < r2) {
            const k = blend * (1 - Math.sqrt(d2) / r);
            vx += (mouse.vx - vx) * k;
            vy += (mouse.vy - vy) * k;
          }
        }
        if (hasObs && obsD[idx] < pad) {
          this._collide(vx, vy, 0, 0, obsNx[idx], obsNy[idx], obsD[idx]);
          vx = cv[0]; vy = cv[1];
        }
        if (tool.active) {
          const rx = i * dx - tool.x, ry = j * dx - tool.y;
          if (rx * rx + ry * ry < toolR2) {
            const lx = tc * rx + ts * ry, ly = -ts * rx + tc * ry; // world → tool frame
            const d = shapesSdf(sh, lx, ly);
            if (d < pad) {
              const gx = shapesSdf(sh, lx + e, ly) - shapesSdf(sh, lx - e, ly);
              const gy = shapesSdf(sh, lx, ly + e) - shapesSdf(sh, lx, ly - e);
              const L = Math.hypot(gx, gy) || 1;
              const nx = (tc * gx - ts * gy) / L, ny = (ts * gx + tc * gy) / L;
              // rigid-body velocity at this node: v + ω × r
              this._collide(vx, vy, tool.vx - tool.w * ry, tool.vy + tool.w * rx, nx, ny, d);
              vx = cv[0]; vy = cv[1];
            }
          }
        }
        // separating walls at 3 cells from each edge: nodes on or beyond the wall line may not
        // move into it (including the node on the line, so material stops at the line itself).
        // The speed removed into the wall sets the Coulomb friction on the sliding component.
        // Water slips (its viscous boundary layer is far thinner than a cell); snow and jelly
        // take the full μ, and mixed nodes their share. Obstacles and tools keep μ for every
        // material: water sliding freely along the thin bowl wall seeps through it.
        const mu = this.friction * (1 - gmw[idx] / m);
        if (i <= 3 && vx < 0) { vy = slide(vy, -mu * vx); vx = 0; }
        if (i >= n - 3 && vx > 0) { vy = slide(vy, mu * vx); vx = 0; }
        if (j <= 3 && vy < 0) { vx = slide(vx, -mu * vy); vy = 0; }
        if (j >= n - 3 && vy > 0) { vx = slide(vx, mu * vy); vy = 0; }
        gvx[idx] = vx; gvy[idx] = vy;
      }
    }
    this.gridHasVelocity = true;
    this.phase = 2;
  }

  // Phase 3: gather velocity and C back, move particles.
  g2p() {
    const { n, invDx, dt, gvx, gvy, px, py, vx, vy, C00, C01, C10, C11 } = this;
    // The walls are the planes 3 cells in from each edge (the line drawn on screen). The grid
    // boundary condition alone lets material creep about one cell past them, because a particle
    // near the wall still interpolates from free nodes; so particles are also stopped there.
    const lo = 3 * this.dx, hi = 1 - 3 * this.dx;
    const k = 4 * invDx;
    const { tool } = this, cv = this._cv, nrm = this._nrm;
    const hasObs = this.obstacles.length > 0;
    const pad = 0.5 * this.dx, e = 0.25 * this.dx;
    const sh = tool.shapes, tc = Math.cos(tool.a), ts = Math.sin(tool.a);
    const toolR2 = (tool.radius + pad) ** 2;
    for (let p = 0; p < this.count; p++) {
      const gx = px[p] * invDx, gy = py[p] * invDx;
      const bx = Math.floor(gx - 0.5), by = Math.floor(gy - 0.5);
      const fx = gx - bx, fy = gy - by;
      const wx0 = 0.5 * (1.5 - fx) ** 2, wx1 = 0.75 - (fx - 1) ** 2, wx2 = 0.5 * (fx - 0.5) ** 2;
      const wy0 = 0.5 * (1.5 - fy) ** 2, wy1 = 0.75 - (fy - 1) ** 2, wy2 = 0.5 * (fy - 0.5) ** 2;
      let nvx = 0, nvy = 0, c00 = 0, c01 = 0, c10 = 0, c11 = 0;
      for (let i = 0; i < 3; i++) {
        const wx = i === 0 ? wx0 : i === 1 ? wx1 : wx2;
        const dpx = i - fx;
        for (let j = 0; j < 3; j++) {
          const w = wx * (j === 0 ? wy0 : j === 1 ? wy1 : wy2);
          const dpy = j - fy;
          const idx = (by + j) * n + (bx + i);
          const ux = gvx[idx], uy = gvy[idx];
          nvx += w * ux; nvy += w * uy;
          const kw = k * w;
          c00 += kw * ux * dpx; c01 += kw * ux * dpy;
          c10 += kw * uy * dpx; c11 += kw * uy * dpy;
        }
      }
      // Grid-only collisions leak through walls thinner than the 3×3 stencil (nodes on the far
      // side still pull the particle). Repeat the same response per particle, and push anything
      // already inside back to the surface.
      let x = px[p], y = py[p];
      if (hasObs) {
        const d = this._sampleObstacle(x, y, nrm);
        if (d < pad) {
          this._collide(nvx, nvy, 0, 0, nrm[0], nrm[1], 0);
          nvx = cv[0]; nvy = cv[1];
          if (d < 0) { x -= d * nrm[0]; y -= d * nrm[1]; }
        }
      }
      if (tool.active) {
        const rx = x - tool.x, ry = y - tool.y;
        if (rx * rx + ry * ry < toolR2) {
          const lx = tc * rx + ts * ry, ly = -ts * rx + tc * ry;
          const d = shapesSdf(sh, lx, ly);
          if (d < pad) {
            const gx = shapesSdf(sh, lx + e, ly) - shapesSdf(sh, lx - e, ly);
            const gy = shapesSdf(sh, lx, ly + e) - shapesSdf(sh, lx, ly - e);
            const L = Math.hypot(gx, gy) || 1;
            const nx = (tc * gx - ts * gy) / L, ny = (ts * gx + tc * gy) / L;
            this._collide(nvx, nvy, tool.vx - tool.w * ry, tool.vy + tool.w * rx, nx, ny, 0);
            nvx = cv[0]; nvy = cv[1];
            if (d < 0) { x -= d * nx; y -= d * ny; }
          }
        }
      }
      x += dt * nvx; y += dt * nvy;
      if (x < lo) { x = lo; if (nvx < 0) nvx = 0; } else if (x > hi) { x = hi; if (nvx > 0) nvx = 0; }
      if (y < lo) { y = lo; if (nvy < 0) nvy = 0; } else if (y > hi) { y = hi; if (nvy > 0) nvy = 0; }
      vx[p] = nvx; vy[p] = nvy;
      C00[p] = c00; C01[p] = c01; C10[p] = c10; C11[p] = c11;
      px[p] = x; py[p] = y;
    }
    this.phase = 0;
    this.time += dt;
  }

  // Bilinear lookup of the baked obstacle distance and normal at a particle position.
  _sampleObstacle(x, y, out) {
    const { n, invDx, obsD, obsNx, obsNy } = this;
    const gx = x * invDx, gy = y * invDx;
    const i = Math.min(Math.max(Math.floor(gx), 0), n - 2), j = Math.min(Math.max(Math.floor(gy), 0), n - 2);
    const fx = gx - i, fy = gy - j;
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
    const nx = w00 * obsNx[a] + w10 * obsNx[b] + w01 * obsNx[c] + w11 * obsNx[d];
    const ny = w00 * obsNy[a] + w10 * obsNy[b] + w01 * obsNy[c] + w11 * obsNy[d];
    const L = Math.hypot(nx, ny) || 1;
    out[0] = nx / L; out[1] = ny / L;
    return w00 * obsD[a] + w10 * obsD[b] + w01 * obsD[c] + w11 * obsD[d];
  }

  // ---- inspection helpers -----------------------------------------------------------------

  // True once the explicit integration has gone unstable: particles are no longer finite or move
  // absurdly fast. Normal motion stays below about 16 box/s even at the strongest gravity, while an
  // instability passes 400 within a frame or two. (Volume J is no test: soft material is legitimately
  // crushed to almost nothing on impact.)
  blewUp() {
    const { count, vx, vy } = this;
    let bad = 0;
    for (let p = 0; p < count; p++) if (!(vx[p] * vx[p] + vy[p] * vy[p] < 1600)) bad++; // also catches NaN
    return bad > 0.005 * count;
  }

  // Singular values of F, largest first: how much the material around p is stretched and squeezed.
  stretches(p) {
    const a = this.F00[p], b = this.F01[p], c = this.F10[p], d = this.F11[p];
    const s1 = Math.hypot(a + d, b - c), s2 = Math.hypot(a - d, b + c);
    return [(s1 + s2) / 2, Math.abs(s1 - s2) / 2];
  }

  // How many cells an elastic wave crosses in one substep, for material stiffened by h.
  // The explicit integration needs this to stay below about 1. Density is 1.
  waveCells(h = 1) {
    const { E, nu } = this;
    const pWave = E * (1 - nu) / ((1 + nu) * (1 - 2 * nu)); // λ + 2μ
    return Math.sqrt(h * pWave) * this.dt * this.invDx;
  }

  // Velocity stored at a node, whether the grid currently holds momentum (after P2G) or velocity.
  nodeVelocity(idx, out) {
    const m = this.gm[idx];
    if (this.gridHasVelocity) { out[0] = this.gvx[idx]; out[1] = this.gvy[idx]; }
    else if (m > 0) { out[0] = this.gvx[idx] / m; out[1] = this.gvy[idx] / m; }
    else { out[0] = 0; out[1] = 0; }
    return out;
  }

  // The 3×3 nodes a particle talks to and their quadratic B-spline weights.
  stencil(p) {
    const gx = this.px[p] * this.invDx, gy = this.py[p] * this.invDx;
    const bx = Math.floor(gx - 0.5), by = Math.floor(gy - 0.5);
    const fx = gx - bx, fy = gy - by;
    const wx = [0.5 * (1.5 - fx) ** 2, 0.75 - (fx - 1) ** 2, 0.5 * (fx - 0.5) ** 2];
    const wy = [0.5 * (1.5 - fy) ** 2, 0.75 - (fy - 1) ** 2, 0.5 * (fy - 0.5) ** 2];
    const nodes = [];
    for (let j = 2; j >= 0; j--)
      for (let i = 0; i < 3; i++) nodes.push({ i: bx + i, j: by + j, w: wx[i] * wy[j] });
    return nodes;
  }

  nearest(x, y, maxDist = 0.05) {
    let best = -1, bd = maxDist * maxDist;
    for (let p = 0; p < this.count; p++) {
      const d = (this.px[p] - x) ** 2 + (this.py[p] - y) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
}
