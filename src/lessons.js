import { SNOW, BOX_METERS } from './mpm.js';

/*
 * The guided lessons. Data and small functions only, no DOM, so tests can run them headless.
 *
 * setup      page state on entry (see applySetup in ui/controls.js)
 * controls   which side-panel controls to show (their data-ctl names in index.html)
 * reference  section of the 💡 reference to open for the full formulas, counted from 0
 * track      optional; called every frame with (ctx, m), m being this lesson's scratch memory
 * check      has the learner done the task?
 * formula    optional TeX, the one formula worth seeing here
 * figure     optional SVG, redrawn live
 * live       optional list of [label, value] read from the running simulation
 *
 * Text is { en, zhTW }. In live and figure, L(en, zhTW) picks the language.
 */

const f2 = (v) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2); // no "-0.00"

/** 1-D quadratic B-spline, x in cells. */
export function bspline(x) {
  x = Math.abs(x);
  return x < 0.5 ? 0.75 - x * x : x < 1.5 ? 0.5 * (1.5 - x) ** 2 : 0;
}

const WEIGHT_CELLS = 7;          // cells across the zoomed view of the weights lesson
export const STRETCH_GOAL = 1.2; // longest / shortest side of the ellipse in the F lesson
const JELLY_H = 0.3;             // jelly's stiffness factor in mpm.js
const PACKED = 0.98;             // snow with Jp below this counts as compacted
const SCOOP_GOAL = 30;

const stretchRatio = ({ sim, ui }) => {
  if (!(ui.selected >= 0)) return 1;
  const [a, b] = sim.stretches(ui.selected);
  return a / Math.max(b, 1e-6);
};

function compacted(sim) {
  let n = 0, sum = 0;
  for (let p = 0; p < sim.count; p++) if (sim.mat[p] === SNOW && sim.Jp[p] < PACKED) { n++; sum += sim.Jp[p]; }
  return { n, mean: n ? sum / n : 1 };
}

function scooped({ sim }) {
  const t = sim.tool;
  if (!t.active || t.y < 0.45) return 0;
  let n = 0;
  for (let p = 0; p < sim.count; p++) if (sim.mat[p] === SNOW && Math.hypot(sim.px[p] - t.x, sim.py[p] - t.y) < 0.1) n++;
  return n;
}

export const LESSONS = [
  {
    id: 'particles',
    title: { en: 'Material is a cloud of particles', zhTW: '材料就是一群粒子' },
    setup: { scene: 'three', tool: 'brush' },
    controls: ['look', 'color-mode'],
    reference: 0,
    body: {
      en: `<p>The water, the jelly and the snow are all just particles. Each one stands for a small piece of material and carries its own mass, position, velocity and deformation.</p>
        <p>Nothing links one particle to the next, so material can split, splash and merge again.</p>
        <p>But then how does a particle feel its neighbours? It never looks for them. All particles exchange information through a background grid. This is the <b>Material Point Method (MPM)</b>.</p>`,
      zhTW: `<p>水、果凍、雪，其實都只是一群粒子。每顆粒子代表一小塊材料，帶著自己的質量、位置、速度和形變。</p>
        <p>粒子之間沒有任何連線，所以材料可以分開、飛濺，再合在一起。</p>
        <p>那粒子怎麼感覺到旁邊的粒子？它們從不互相尋找，而是全部透過一張背景網格交換資訊。這就是<b>物質點法（Material Point Method, MPM）</b>。</p>`,
    },
    task: { en: 'Hold the left button on the view and stir the material.', zhTW: '在畫面上按住滑鼠左鍵拖動，把材料攪在一起。' },
    done: { en: 'It breaks apart and flows back together without any special handling.', zhTW: '材料散開又聚合，程式完全不需要特別處理。' },
    track({ sim, input }, m) {
      const p = input.pointer;
      if (p && sim.mouse.active) {
        if (m.at) m.path = (m.path ?? 0) + Math.hypot(p.x - m.at[0], p.y - m.at[1]);
        m.at = [p.x, p.y];
      } else m.at = null;
    },
    check: (ctx, m) => (m.path ?? 0) > 1,
    quiz: {
      q: { en: 'Two drops of water collide and become one. What does the program have to do?', zhTW: '兩滴水撞在一起變成一滴，程式需要做什麼？' },
      options: [
        { en: 'Detect the contact and join their surfaces', zhTW: '偵測接觸，再把兩個表面接起來' },
        { en: 'Nothing extra', zhTW: '什麼都不用多做' },
        { en: 'Connect the particles of both drops', zhTW: '把兩滴水的粒子連起來' },
      ],
      answer: 1,
      why: {
        en: 'Once both drops reach the same grid nodes, they share velocity and push on each other. Merging comes for free.',
        zhTW: '兩滴水一碰到相同的網格節點，就會共用速度、互相推擠，自然合而為一。',
      },
    },
  },

  {
    id: 'phases',
    title: { en: 'One substep, three phases', zhTW: '一個子步驟，三個階段' },
    setup: { scene: 'blob', playing: false, gridLines: true, gridView: 'velocity', tool: 'brush', focus: { x: 0.5, y: 0.135, size: 0.25 } },
    controls: ['grid-view'],
    reference: 2,
    body: {
      en: `<p>Here a piece of jelly is hitting the floor, paused and enlarged. The simulation repeats the same three phases over and over:</p>
        <ol>
          <li><b>P2G</b> (particle to grid): particles hand their mass and momentum to nearby grid nodes.</li>
          <li><b>Grid</b>: each node turns momentum into velocity, adds gravity, and stops anything moving into the floor.</li>
          <li><b>G2P</b> (grid to particle): particles read the new velocity back and move.</li>
        </ol>
        <p>The arrows are the velocities on the grid. Watch the two rows at and below the floor line between phases 1 and 2.</p>`,
      zhTW: `<p>這塊果凍正要撞上地板，畫面已暫停並放大。模擬就是不斷重複這三個階段：</p>
        <ol>
          <li><b>P2G</b>（粒子到網格）：粒子把質量和動量交給附近的網格節點。</li>
          <li><b>Grid</b>（網格更新）：每個節點把動量換算成速度，加上重力，並擋下往地板裡走的速度。</li>
          <li><b>G2P</b>（網格到粒子）：粒子讀回新的速度，然後移動。</li>
        </ol>
        <p>箭頭是網格上的速度。注意地板線上和線下那兩排箭頭，在階段 1 和階段 2 之間的變化。</p>`,
    },
    task: { en: 'Press <b>Phase ›</b> (or the P key) three times to complete one substep.', zhTW: '按三次 <b>Phase ›</b>（或 P 鍵），走完一個子步驟。' },
    done: { en: 'That was one substep. Press <b>Play</b> to run about ten of them per frame.', zhTW: '這就是一個子步驟。按 <b>Play</b>，每一幀會連續執行約十個。' },
    track({ sim }, m) {
      const { phase, count, n } = sim;
      if (phase === m.phase) return;
      const stepped = m.phase !== undefined && phase === (m.phase + 1) % 3;
      if (stepped) m.steps = (m.steps ?? 0) + 1;
      if (phase === 1) {
        let nodes = 0, mass = 0;
        m.before = new Float64Array(n * n);
        for (let i = 0; i < n * n; i++) if (sim.gm[i] > 0) { nodes++; mass += sim.gm[i]; m.before[i] = sim.gvy[i] / sim.gm[i]; }
        m.nodes = nodes;
        m.massRatio = mass / (count * sim.pMass);
      } else if (phase === 2 && m.before) {
        m.stopped = 0;
        for (let i = 0; i < n * n; i++) if (sim.gm[i] > 0 && sim.gvy[i] - m.before[i] > 0.05) m.stopped++;
        m.x = sim.px.slice(0, count); m.y = sim.py.slice(0, count);
      } else if (phase === 0 && m.x?.length === count) {
        let d = 0;
        for (let p = 0; p < count; p++) d += Math.hypot(sim.px[p] - m.x[p], sim.py[p] - m.y[p]);
        m.moved = (d / count) * n;
      }
      m.phase = phase;
    },
    check: (ctx, m) => (m.steps ?? 0) >= 3,
    live({ sim, ui }, m, L) {
      if (ui.playing) return [[L('Running', '執行中'), L('pause to step again', '暫停後可以再逐步執行')]];
      if (sim.phase === 1) return [
        [L('Nodes that received mass', '收到質量的節點'), m.nodes],
        [L('Grid mass ÷ particle mass', '網格總質量 ÷ 粒子總質量'), L(`${m.massRatio.toFixed(4)} (nothing lost)`, `${m.massRatio.toFixed(4)}（沒有遺失）`)],
      ];
      if (sim.phase === 2) return [
        [L('Nodes stopped by the floor', '被地板擋下的節點'), m.stopped ?? 0],
        [L('Speed added by gravity', '重力增加的速度'), `${(sim.gravity * sim.dt * BOX_METERS * 1000).toFixed(1)} mm/s`],
      ];
      if (m.moved !== undefined) return [
        [L('Average distance moved', '平均移動距離'), L(`${f2(m.moved)} cells`, `${f2(m.moved)} 格`)],
        [L('Time that passed', '經過的時間'), `${(sim.dt * 1000).toFixed(1)} ms`],
      ];
      return [[L('Next', '下一步'), 'P2G']];
    },
    quiz: {
      q: { en: 'What happens to the grid data before the next substep starts?', zhTW: '下一個子步驟開始前，網格上的資料會怎樣？' },
      options: [
        { en: 'The grid moves along with the material', zhTW: '網格跟著材料一起移動' },
        { en: 'It is kept and updated', zhTW: '保留下來，繼續更新' },
        { en: 'It is thrown away', zhTW: '直接丟掉' },
      ],
      answer: 2,
      why: {
        en: 'The grid is scratch paper. Everything worth remembering lives on the particles, so the grid never tangles, however wildly the material deforms.',
        zhTW: '網格只是計算紙，需要記住的東西都在粒子上。所以不管材料變形得多劇烈，網格都不會扭曲打結。',
      },
    },
  },

  {
    id: 'weights',
    title: { en: 'One particle talks to nine nodes', zhTW: '一顆粒子影響九個節點' },
    setup: {
      scene: 'single', playing: false, gridLines: true, tool: 'inspect', dragParticle: true, marker: 'weights',
      sliders: { 'p-g': 0 }, focus: { x: 0.5, y: 0.5, size: WEIGHT_CELLS / 64 },
    },
    controls: [],
    reference: 1,
    formula: String.raw`$$m_i=\sum_p w_{ip}\,m_p,\qquad \mathbf{v}_p=\sum_i w_{ip}\,\mathbf{v}_i$$`,
    body: {
      en: `<p>How much does each node get? A particle splits what it carries among the 3 × 3 nodes around it. The closer the node, the larger its share. These shares are the <b>weights</b>.</p>
        <p>The nine weights always add up to 1, so P2G loses no mass. G2P uses the same weights to read the velocity back.</p>`,
      zhTW: `<p>每個節點分到多少？粒子會把身上的量分給周圍 3 × 3 個節點，離得越近，分到越多。這個比例就是<b>權重</b>。</p>
        <p>九個權重加起來永遠是 1，所以 P2G 不會遺失質量。G2P 讀回速度時，用的也是同一組權重。</p>`,
    },
    task: { en: 'Drag the particle until a single node gets more than half (above 0.50).', zhTW: '拖動粒子，讓其中一個節點分到超過一半（大於 0.50）。' },
    done: { en: 'Right on top of a node, its share peaks at 0.75 × 0.75 ≈ 0.56.', zhTW: '粒子剛好落在節點上時，權重達到最大值 0.75 × 0.75 ≈ 0.56。' },
    check: ({ sim, ui, input }) => !!input.pointer?.down && ui.selected >= 0 && Math.max(...sim.stencil(ui.selected).map((nd) => nd.w)) > 0.5,
    figure({ sim, ui }, m, L) {
      if (!(ui.selected >= 0)) return '';
      const W = 360, H = 118, base = 92, top = 14;
      const mid = 32, half = WEIGHT_CELLS / 2;
      const X = (g) => ((g - mid + half) / (2 * half)) * W, Y = (w) => base - (w / 0.75) * (base - top);
      const gx = sim.px[ui.selected] * sim.n, b = Math.floor(gx - 0.5);
      let out = `<line x1="0" x2="${W}" y1="${base}" y2="${base}" class="axis"/>`;
      for (let i = mid - 3; i <= mid + 3; i++) {
        const on = i >= b && i <= b + 2;
        const pts = [];
        for (let k = 0; k <= 30; k++) { const g = i - 1.5 + k / 10; pts.push(`${X(g).toFixed(1)},${Y(bspline(g - i)).toFixed(1)}`); }
        out += `<polyline points="${pts.join(' ')}" class="${on ? 'curve on' : 'curve'}"/><circle cx="${X(i)}" cy="${base}" r="2.5" class="node"/>`;
      }
      out += `<line x1="${X(gx)}" x2="${X(gx)}" y1="${top - 6}" y2="${base}" class="cursor"/>`;
      for (let i = b; i <= b + 2; i++) {
        const w = bspline(gx - i);
        out += `<circle cx="${X(gx)}" cy="${Y(w)}" r="3.5" class="dot"/><text x="${X(i)}" y="${base + 18}" class="value">${f2(w)}</text>`;
      }
      return { svg: out, w: W, h: H, caption: L(
        'Each bell curve belongs to one column of nodes. Where the particle’s line cuts a curve is that column’s horizontal weight. Multiply it by the vertical weight to get the number shown at a node.',
        '每條鐘形曲線屬於一行節點，粒子的直線與曲線的交點就是那一行的水平權重。水平權重乘上垂直權重，就是節點上顯示的數字。') };
    },
    quiz: {
      q: { en: 'Put the particle in the exact centre of a cell. How are the shares split? (Try it.)', zhTW: '把粒子放在一個格子的正中央，權重會怎麼分？（可以實際拖拖看）' },
      options: [
        { en: 'All nine nodes get the same', zhTW: '九個節點平分' },
        { en: 'The four corners of the cell get 0.25 each', zhTW: '格子的四個角各得 0.25' },
        { en: 'One node gets everything', zhTW: '全部給同一個節點' },
      ],
      answer: 1,
      why: {
        en: 'Horizontally the split is 0.5, 0.5, 0, and the same vertically. The weights change smoothly as the particle moves, so nothing jumps when it crosses into another cell.',
        zhTW: '水平方向是 0.5、0.5、0，垂直方向也一樣。粒子移動時權重平滑變化，所以跨進另一個格子時不會有突然的跳動。',
      },
    },
  },

  {
    id: 'deformation',
    title: { en: 'F remembers the shape', zhTW: 'F 記住了形狀' },
    setup: { scene: 'block', tool: 'brush', marker: 'shape', sliders: { 'p-E': 20 }, focus: { x: 0.5, y: 0.32, size: 0.6 } },
    controls: ['p-E'],
    reference: 3,
    formula: String.raw`$$\text{stress}\;\propto\;2\mu(\mathbf{F}-\mathbf{R})\mathbf{F}^{\mathsf T}+\lambda J(J-1)\mathbf{I}$$`,
    body: {
      en: `<p>Why does jelly spring back when water does not? Each particle stores a 2 × 2 matrix, the <b>deformation gradient F</b>. It records how the material around the particle has been stretched, squeezed and turned since the start.</p>
        <p>The grey circle is the original patch of material. The gold ellipse is the same patch now. The further it is from a circle, the harder the jelly pushes back. That push is the <b>stress</b>.</p>`,
      zhTW: `<p>為什麼果凍會彈回來，水卻不會？每顆粒子都存著一個 2 × 2 矩陣，叫<b>形變梯度 F</b>，記錄周圍的材料從一開始到現在被拉長、壓扁、轉動了多少。</p>
        <p>灰色圓圈是原本的一小塊材料，金色橢圓是它現在的樣子。橢圓離圓形越遠，果凍推回去的力就越大，這個力就是<b>應力</b>。</p>`,
    },
    task: { en: `Push the jelly near the marked particle until its ellipse is ${STRETCH_GOAL} times as long as it is wide.`, zhTW: `在標記的粒子附近推擠果凍，讓橢圓的長度達到寬度的 ${STRETCH_GOAL} 倍。` },
    done: { en: 'Let go and watch the ellipse return to a circle.', zhTW: '放開滑鼠，看橢圓慢慢變回圓形。' },
    track(ctx, m) { if (ctx.input.pointer?.down) m.best = Math.max(m.best ?? 1, stretchRatio(ctx)); },
    check: (ctx, m) => (m.best ?? 1) >= STRETCH_GOAL,
    live: (ctx, m, L) => [
      [L('Length ÷ width now', '目前長 ÷ 寬'), f2(stretchRatio(ctx))],
      [L('Most so far', '目前最大'), f2(m.best ?? 1)],
    ],
    figure({ sim, ui }, m, L) {
      const p = ui.selected;
      if (!(p >= 0)) return '';
      const W = 360, H = 130, cx = 90, cy = 65, s = 38;
      const F = [sim.F00[p], sim.F01[p], sim.F10[p], sim.F11[p]];
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      const poly = (M) => corners.map(([x, y]) => `${(cx + s * (M[0] * x + M[1] * y)).toFixed(1)},${(cy - s * (M[2] * x + M[3] * y)).toFixed(1)}`).join(' ');
      const J = F[0] * F[3] - F[1] * F[2];
      return { w: W, h: H, svg: `<polygon points="${poly([1, 0, 0, 1])}" class="rest"/><polygon points="${poly(F)}" class="now"/>
        <text x="205" y="50" class="label">F =</text>
        <path d="M242 30h-5v52h5M340 30h5v52h-5" class="bracket"/>
        <text x="265" y="50" class="value">${f2(F[0])}</text><text x="317" y="50" class="value">${f2(F[1])}</text>
        <text x="265" y="74" class="value">${f2(F[2])}</text><text x="317" y="74" class="value">${f2(F[3])}</text>
        <text x="205" y="108" class="label">J = det F = ${f2(J)}</text>`,
      caption: L('F turns the grey square into the gold shape. J is the change in area: below 1 means compressed.', 'F 把灰色方塊變成金色形狀。J 是面積的變化，小於 1 代表被壓縮。') };
    },
    quiz: {
      q: { en: 'A piece of jelly spins without changing shape. Does it feel stress?', zhTW: '一塊果凍只有轉動、形狀不變，會產生應力嗎？' },
      options: [
        { en: 'Yes, because F is no longer the identity', zhTW: '會，因為 F 已經不是單位矩陣' },
        { en: 'No, although F does change', zhTW: '不會，雖然 F 有改變' },
        { en: 'No, and F stays the same', zhTW: '不會，而且 F 也不變' },
      ],
      answer: 1,
      why: {
        en: 'F becomes a pure rotation R. The elastic force depends on F − R, how far F is from its own rotation, and that is zero.',
        zhTW: 'F 會變成純旋轉 R。彈性力取決於 F − R，也就是 F 和自己的旋轉部分差多少，這時剛好是零。',
      },
    },
  },

  {
    id: 'materials',
    title: { en: 'Same method, three materials', zhTW: '同一套方法，三種材料' },
    setup: { scene: 'snow', colorMode: 'Jp' },
    controls: ['p-xi', 'color-mode'],
    reference: 3,
    body: {
      en: `<p>All three materials run through the same three phases. They differ only in what each particle remembers:</p>
        <ul>
          <li><b>Water</b> remembers its volume and forgets its shape, so it flows.</li>
          <li><b>Jelly</b> remembers its whole shape, so it springs back.</li>
          <li><b>Snow</b> springs back from small deformations. Anything larger becomes permanent.</li>
        </ul>
        <p>The permanent volume change is stored in <b>Jp</b>. Blue snow has been packed, red snow has loosened. Packed snow also gets stiffer, and the slider <b>ξ</b> sets how quickly.</p>`,
      zhTW: `<p>三種材料都走同樣的三個階段，差別只在於粒子記住了什麼：</p>
        <ul>
          <li><b>水</b>只記得體積、忘記形狀，所以會流動。</li>
          <li><b>果凍</b>記得完整的形狀，所以會彈回來。</li>
          <li><b>雪</b>在小變形時會彈回，超過限度的部分就永久留下。</li>
        </ul>
        <p>永久的體積變化存在 <b>Jp</b> 裡，藍色是被壓實的雪，紅色是變鬆的雪。雪壓實後還會變硬，滑桿 <b>ξ</b> 控制變硬的速度。</p>`,
    },
    task: { en: 'Let the snowball land. Then set <b>Snow hardening ξ</b> to 0, press <b>Reset</b>, and compare.', zhTW: '先看雪球落地，再把 <b>Snow hardening ξ</b> 調到 0，按 <b>Reset</b> 重來一次比較看看。' },
    done: { en: 'Without hardening the snow offers little resistance and is crushed much further.', zhTW: '沒有硬化時，雪幾乎擋不住衝擊，被壓得扁很多。' },
    track({ sim }, m) {
      if (m.time !== undefined && sim.time < m.time) {
        if (m.time > 0.15) m.previous = { xi: m.xi, mean: m.mean };
        m.zeroRun = sim.hardening === 0;
      }
      if (sim.hardening !== 0) m.zeroRun = false;
      m.time = sim.time; m.xi = sim.hardening;
      const c = compacted(sim);
      m.mean = c.mean; m.packed = c.n;
    },
    check: (ctx, m) => !!m.zeroRun && m.time > 0.25,
    live({ sim }, m, L) {
      const rows = [
        [L('Compacted particles', '被壓實的粒子'), m.packed ?? 0],
        [L('Their average Jp', '這些粒子的平均 Jp'), f2(m.mean ?? 1)],
      ];
      if (m.previous) rows.push([L(`Previous run (ξ = ${m.previous.xi})`, `上一次（ξ = ${m.previous.xi}）`), f2(m.previous.mean)]);
      return rows;
    },
    quiz: {
      q: { en: 'What does the code change to turn jelly into water?', zhTW: '要把果凍變成水，程式改了什麼？' },
      options: [
        { en: 'It resists volume change only, not shape change', zhTW: '只抵抗體積變化，不抵抗形狀變化' },
        { en: 'It uses a finer grid', zhTW: '改用更細的網格' },
        { en: 'It adds a separate fluid solver', zhTW: '另外加上流體求解器' },
      ],
      answer: 0,
      why: {
        en: 'The shear stiffness μ is set to 0 and the stored shape is reset every substep. The rest of the algorithm is identical.',
        zhTW: '剪切剛度 μ 設為 0，記錄的形狀在每個子步驟重設。演算法的其他部分完全一樣。',
      },
    },
  },

  {
    id: 'timestep',
    title: { en: 'Too long a step blows up', zhTW: '步子太大就會爆炸' },
    setup: { scene: 'jelly', tool: 'brush' },
    controls: ['p-dt', 'p-E'],
    reference: 4,
    formula: String.raw`$$\Delta t \lesssim \frac{\Delta x}{c},\qquad c\sim\sqrt{E/\rho}$$`,
    body: {
      en: `<p>Push one end of the jelly and the other end feels it a moment later: the push travels as a <b>stress wave</b>. Stiffer material carries it faster.</p>
        <p>In one substep a particle only exchanges data with nearby nodes. If the wave travels further than about <b>one cell</b> per substep, the grid cannot keep up. Errors then grow at every step until the simulation explodes.</p>`,
      zhTW: `<p>推果凍的一端，另一端要過一下子才會感覺到，因為推力是以<b>應力波</b>的形式傳過去的。材料越硬，波跑得越快。</p>
        <p>一個子步驟裡，粒子只和附近的節點交換資料。如果波在一步內跑超過大約<b>一格</b>，網格就跟不上，誤差會一步一步放大，直到模擬爆炸。</p>`,
    },
    task: { en: 'Raise <b>Time step Δt</b> until the simulation blows up. Give each setting a few seconds.', zhTW: '調高 <b>Time step Δt</b>，直到模擬爆炸。每次調整後等幾秒看看。' },
    done: { en: 'It fails once the wave crosses about one cell. Set Δt back to 1.0× and press <b>Reset</b>.', zhTW: '波一跨過大約一格就撐不住了。把 Δt 調回 1.0×，再按 <b>Reset</b>。' },
    check: ({ ui }) => ui.blewUp,
    figure({ sim }, m, L) {
      const W = 360, H = 62, cells = sim.waveCells(JELLY_H), max = 1.6, bad = cells > 1;
      const X = (c) => 4 + (Math.min(c, max) / max) * (W - 8);
      return { w: W, h: H, svg: `<rect x="4" y="22" width="${W - 8}" height="14" rx="4" class="track"/>
        <rect x="4" y="22" width="${X(cells) - 4}" height="14" rx="4" class="${bad ? 'fill bad' : 'fill'}"/>
        <line x1="${X(1)}" x2="${X(1)}" y1="14" y2="44" class="cursor"/>
        <text x="${X(1)}" y="58" class="value">${L('1 cell', '1 格')}</text>
        <text x="4" y="13" class="label">${L(`Wave travels ${f2(cells)} cells per substep`, `波每個子步驟跑 ${f2(cells)} 格`)}</text>`,
      caption: '' };
    },
    live: ({ sim }, m, L) => [
      ['Δt', `${(sim.dt * 1000).toFixed(3)} ms`],
      [L('Substeps per frame', '每一幀的子步驟數'), sim.substepsPerFrame()],
    ],
    quiz: {
      q: { en: 'You make a material 100 times stiffer. How must Δt change?', zhTW: '材料變硬 100 倍，Δt 要怎麼調整？' },
      options: [
        { en: 'Stay the same', zhTW: '不用變' },
        { en: '10 times shorter', zhTW: '縮短為 1/10' },
        { en: '100 times shorter', zhTW: '縮短為 1/100' },
      ],
      answer: 1,
      why: {
        en: 'The wave speed grows with √E, so 100 times the stiffness means 10 times the speed. The page does this for you: raise E and watch Δt shrink while the substeps increase.',
        zhTW: '波速與 √E 成正比，硬度 100 倍，波速就是 10 倍。本頁會自動調整：把 E 調高，就會看到 Δt 變短、子步驟變多。',
      },
    },
  },

  {
    id: 'collisions',
    title: { en: 'Colliding with solid objects', zhTW: '和硬物碰撞' },
    setup: { scene: 'mound', tool: 'spoon' },
    controls: ['tool', 'p-mu'],
    reference: 5,
    body: {
      en: `<p>The spoon is not made of particles. It is a function that answers one question for any point: how far is it to my surface, and is it inside or outside? This is a <b>signed distance field</b>.</p>
        <p>In the grid phase, nodes at or inside the spoon may not move into it. Whatever slides along the surface is slowed by the friction <b>μ</b>. In G2P the snow picks up the corrected velocity.</p>`,
      zhTW: `<p>湯匙不是粒子做的，它是一個函數，對任何一點都能回答：離我的表面多遠？在裡面還是外面？這叫<b>有號距離場</b>。</p>
        <p>在網格階段，位於湯匙表面或內部的節點不能再往湯匙裡走，沿著表面滑動的速度則會因為摩擦 <b>μ</b> 而變慢。到了 G2P，雪就拿到修正後的速度。</p>`,
    },
    task: { en: 'Hold the left button to the right of the mound, drag left through the snow, then lift it above the middle of the box. Take it slowly. Q / E or the wheel turns the spoon.', zhTW: '在雪堆右側按住滑鼠左鍵，往左挖進雪裡，再慢慢舉到方框中線以上。Q / E 或滾輪可以轉動湯匙。' },
    done: { en: 'You have finished every lesson. Try the other tools, or set μ to 0 and scoop again.', zhTW: '所有課程都完成了！可以換其他工具，或把 μ 調到 0 再舀一次。' },
    check: (ctx) => scooped(ctx) >= SCOOP_GOAL,
    live: (ctx, m, L) => [[L('Snow particles lifted', '舀起的雪粒子'), `${scooped(ctx)} / ${SCOOP_GOAL}`]],
    quiz: {
      q: { en: 'Why does the snow rise with the spoon?', zhTW: '為什麼雪會跟著湯匙一起上升？' },
      options: [
        { en: 'The spoon pulls each particle with a spring', zhTW: '湯匙用彈簧拉著每一顆粒子' },
        { en: 'Snow particles stick to the spoon’s particles', zhTW: '雪粒子黏在湯匙的粒子上' },
        { en: 'Nodes at the spoon take on its velocity and pass it to the snow', zhTW: '湯匙處的節點帶著湯匙的速度，再傳給雪' },
      ],
      answer: 2,
      why: {
        en: 'Collisions use the same route as everything else in MPM: through the grid. This page adds a second check on the particles themselves, so thin walls do not leak.',
        zhTW: '碰撞和 MPM 裡的其他作用一樣，都是透過網格傳遞。本頁另外對粒子本身再檢查一次，避免材料從薄壁漏出去。',
      },
    },
  },
];
