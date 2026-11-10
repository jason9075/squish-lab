// 2D explicit MLS-MPM (Hu et al. 2018, "A Moving Least Squares Material Point Method"),
// following the structure of Taichi's mpm99 example. Domain is the unit square, y points up.
//
// One substep = three phases, exposed separately so the UI can pause between them:
//   p2g()        particles -> grid: mass, momentum and stress-derived force
//   gridUpdate() momentum -> velocity, gravity, mouse force, walls
//   g2p()        grid -> particles: velocity, affine matrix C, advection

export const WATER = 0;
export const JELLY = 1;
export const SNOW = 2;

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
    this.gravity = 50;
    this.hardening = 10;    // snow hardening coefficient ξ: h = exp(ξ (1 - Jp))
    this.thetaC = 2.5e-2;   // snow critical compression
    this.thetaS = 4.5e-3;   // snow critical stretch
    this.frameTime = 2e-3;  // simulated seconds per rendered frame

    this.mouse = { active: false, x: 0, y: 0, vx: 0, vy: 0, radius: 0.06 };
    this.setResolution(n);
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
    this.clear();
    this.updateDt();
  }

  clear() {
    this.count = 0;
    this.phase = 0;
    this.gridHasVelocity = true;
    this.gm.fill(0); this.gvx.fill(0); this.gvy.fill(0);
    this.time = 0;
  }

  // Explicit integration: dt must resolve the elastic wave crossing one cell.
  updateDt() {
    const base = 1e-4 * 128 / this.n;
    this.dt = base * Math.min(1, Math.sqrt(1000 / this.E));
  }

  substepsPerFrame() {
    return Math.min(200, Math.max(1, Math.ceil(this.frameTime / this.dt - 1e-9)));
  }

  addParticle(x, y, mat, vx = 0, vy = 0) {
    if (this.count >= this.capacity) return false;
    const lo = 3 * this.dx, hi = 1 - 3 * this.dx;
    if (x < lo || x > hi || y < lo || y > hi) return false;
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
    for (let i = 0; i < k; i++) this.substep();
    return k;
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
    const { n, dx, invDx, dt, pVol, pMass, gm, gvx, gvy } = this;
    gm.fill(0); gvx.fill(0); gvy.fill(0);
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
      for (let i = 0; i < 3; i++) {
        const wx = i === 0 ? wx0 : i === 1 ? wx1 : wx2;
        const dpx = (i - fx) * dx;
        for (let j = 0; j < 3; j++) {
          const w = wx * (j === 0 ? wy0 : j === 1 ? wy1 : wy2);
          const dpy = (j - fy) * dx;
          const idx = (by + j) * n + (bx + i);
          gm[idx] += w * pMass;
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
    const { n, dx, dt, gm, gvx, gvy, mouse } = this;
    const g = this.gravity;
    const r = mouse.radius, r2 = r * r;
    const blend = 1 - Math.exp(-dt * 400);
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
        // separating walls, 3 cells thick
        if (i < 3 && vx < 0) vx = 0;
        if (i > n - 3 && vx > 0) vx = 0;
        if (j < 3 && vy < 0) vy = 0;
        if (j > n - 3 && vy > 0) vy = 0;
        gvx[idx] = vx; gvy[idx] = vy;
      }
    }
    this.gridHasVelocity = true;
    this.phase = 2;
  }

  // Phase 3: gather velocity and C back, move particles.
  g2p() {
    const { n, invDx, dt, gvx, gvy, px, py, vx, vy, C00, C01, C10, C11 } = this;
    const lo = this.dx, hi = 1 - 2 * this.dx;
    const k = 4 * invDx;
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
      vx[p] = nvx; vy[p] = nvy;
      C00[p] = c00; C01[p] = c01; C10[p] = c10; C11[p] = c11;
      px[p] = Math.min(Math.max(px[p] + dt * nvx, lo), hi);
      py[p] = Math.min(Math.max(py[p] + dt * nvy, lo), hi);
    }
    this.phase = 0;
    this.time += dt;
  }

  // ---- inspection helpers -----------------------------------------------------------------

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
