// Content of the 💡 modal. KaTeX renders $…$ / $$…$$; Prism highlights the code block.
// String.raw keeps the TeX backslashes intact.

const g2pCode = String.raw`// G2P for one particle p (src/mpm.js)
for (let i = 0; i &lt; 3; i++)
  for (let j = 0; j &lt; 3; j++) {
    const w = wx[i] * wy[j];               // B-spline weight
    const dpx = i - fx, dpy = j - fy;      // (x_i - x_p) / dx
    const [ux, uy] = gridVelocity(bx + i, by + j);
    nvx += w * ux;  nvy += w * uy;         // v_p = Σ w v_i
    c00 += 4 * invDx * w * ux * dpx;       // C_p = 4/dx² Σ w v_i (x_i - x_p)ᵀ
    c01 += 4 * invDx * w * ux * dpy;
    c10 += 4 * invDx * w * uy * dpx;
    c11 += 4 * invDx * w * uy * dpy;
  }
px += dt * nvx;  py += dt * nvy;           // advect`;

export const modalCopy = {
  en: String.raw`
    <h3>1. Particles own the material, the grid is scratch paper</h3>
    <p>Every particle $p$ carries its own state: position $\mathbf{x}_p$, velocity $\mathbf{v}_p$, mass $m_p$,
    rest volume $V_p^0$, the <b>deformation gradient</b> $\mathbf{F}_p$ (how the material around it has been stretched and rotated),
    and the <b>affine velocity</b> $\mathbf{C}_p$ (how velocity varies across its neighbourhood).
    The background grid holds nothing between substeps. It is rebuilt every substep, used to compute forces and resolve collisions,
    then wiped. That is the core trick of MPM: Lagrangian particles for history, an Eulerian grid for the momentum equation.</p>

    <p><b>Units.</b> The box is 20 cm wide (see the ruler above it). Internally, lengths are measured in box widths, so
    $1\,\text{box/s} = 0.2\,\text{m/s}$ and real gravity becomes $g = 9.8 / 0.2 = 49\,\text{box/s}^2$. Time is in real seconds.
    The page shows physical units; the formulas below use box units with $\Delta x = 1/n$.</p>

    <h3>2. Who talks to whom: quadratic B-spline weights</h3>
    <p>A particle exchanges data with the $3\times3$ grid nodes around it. The weight is a product of 1-D quadratic B-splines:</p>
    $$N(x)=\begin{cases}\tfrac34-|x|^2 & |x|<\tfrac12\\[2pt] \tfrac12\left(\tfrac32-|x|\right)^2 & \tfrac12\le|x|<\tfrac32\\[2pt] 0&\text{otherwise}\end{cases}
    \qquad w_{ip}=N\!\left(\tfrac{x_p-x_i}{\Delta x}\right)N\!\left(\tfrac{y_p-y_i}{\Delta x}\right)$$
    <p>The weights always sum to 1 (partition of unity). Use the <b>Inspect</b> tool to see a particle's nine weights live.</p>

    <h3>3. One substep = three phases</h3>
    <p><b>P2G (particle → grid).</b> First update the deformation $\mathbf{F}_p \leftarrow (\mathbf{I}+\Delta t\,\mathbf{C}_p)\mathbf{F}_p$
    and evaluate the stress. Then scatter mass and momentum. MLS-MPM folds the internal force and the APIC term into one matrix:</p>
    $$m_i=\sum_p w_{ip}m_p,\qquad
      (m\mathbf{v})_i=\sum_p w_{ip}\Big[m_p\mathbf{v}_p+\underbrace{\Big(m_p\mathbf{C}_p-\tfrac{4\Delta t\,V_p^0}{\Delta x^2}\,\mathbf{P}(\mathbf{F}_p)\mathbf{F}_p^{\mathsf T}\Big)}_{\mathbf{A}_p}(\mathbf{x}_i-\mathbf{x}_p)\Big]$$
    <p><b>Grid update.</b> Turn momentum into velocity and add external forces. Then enforce the walls by removing velocity that points into them:</p>
    $$\mathbf{v}_i=\frac{(m\mathbf{v})_i}{m_i}+\Delta t\,\mathbf{g},\qquad \mathbf{v}_i\cdot\mathbf{n}_{\text{wall}}\le 0$$
    <p><b>G2P (grid → particle).</b> Gather the new velocity and its local gradient back, then move the particle:</p>
    $$\mathbf{v}_p=\sum_i w_{ip}\mathbf{v}_i,\qquad
      \mathbf{C}_p=\frac{4}{\Delta x^2}\sum_i w_{ip}\,\mathbf{v}_i(\mathbf{x}_i-\mathbf{x}_p)^{\mathsf T},\qquad
      \mathbf{x}_p\mathrel{+}=\Delta t\,\mathbf{v}_p$$
    <pre><code class="language-js">${g2pCode}</code></pre>
    <p>Press <b>Phase ›</b> to stop between these phases. Set <b>Grid view</b> to <b>Velocity</b> to see the grid after each one.</p>

    <h3>4. Where the three materials come from</h3>
    <p>All three share the <b>fixed-corotated</b> elastic model. Write the SVD $\mathbf{F}=\mathbf{U}\boldsymbol\Sigma\mathbf{V}^{\mathsf T}$ and its rotation $\mathbf{R}=\mathbf{U}\mathbf{V}^{\mathsf T}$:</p>
    $$\mathbf{P}\mathbf{F}^{\mathsf T}=2\mu(\mathbf{F}-\mathbf{R})\mathbf{F}^{\mathsf T}+\lambda J(J-1)\mathbf{I},\qquad
      \mu=\frac{E}{2(1+\nu)},\;\lambda=\frac{E\nu}{(1+\nu)(1-2\nu)},\; J=\det\mathbf{F}$$
    <ul>
      <li><b>Water:</b> $\mu=0$, so it resists only volume change. $\mathbf{F}$ is reset to $\sqrt{J}\,\mathbf{I}$, which throws away shape and keeps volume.</li>
      <li><b>Jelly:</b> pure elasticity with softer moduli ($0.3\mu$, $0.3\lambda$). It always springs back.</li>
      <li><b>Snow:</b> the singular values are clamped to $[1-\theta_c,\,1+\theta_s]$. Deformation beyond that becomes permanent (plastic) and is tracked as $J_p$.
          Compressed snow then hardens: $h=e^{\xi(1-J_p)}$ multiplies $\mu$ and $\lambda$. Try $\xi=0$ and watch it turn to slush.</li>
    </ul>

    <h3>5. Why the time step is so small</h3>
    <p>This is <b>explicit</b> integration. Information may not cross more than about one cell per step, and elastic waves travel at $c\sim\sqrt{E/\rho}$. So
    $$\Delta t \lesssim \frac{\Delta x}{\sqrt{E/\rho}}$$
    This page uses $\Delta t = 10^{-4}\cdot\frac{128}{n}\cdot\min\!\big(1,\sqrt{1000/E}\big)$. Raise $E$ or refine the grid and watch <b>substeps/frame</b> climb.
    Implicit MPM solvers (such as Newton's <code>SolverImplicitMPM</code>) solve a global system every step instead. That lets them take large steps with very stiff materials, at a much higher cost per step.</p>

    <h3>6. Obstacles and utensils: collisions happen on the grid</h3>
    <p>Every obstacle and utensil is a <b>signed distance field</b> $\phi(\mathbf{x})$: negative inside, positive outside, with normal $\mathbf{n}=\nabla\phi$.
    Nothing touches the particles directly. During the grid update, each node with $\phi(\mathbf{x}_i)<\tfrac12\Delta x$ is corrected against the body's velocity.
    The body is rigid, so that velocity is $\mathbf{v}_b=\mathbf{v}_{\text{lin}}+\omega\times(\mathbf{x}_i-\mathbf{c})$, and for static obstacles $\mathbf{v}_b=\mathbf{0}$:</p>
    $$\mathbf{v}_r=\mathbf{v}_i-\mathbf{v}_b,\quad v_n=\mathbf{v}_r\cdot\mathbf{n},\quad
      \text{if } v_n<0:\;\; \mathbf{v}_t=\mathbf{v}_r-v_n\mathbf{n},\;\;
      \mathbf{v}_r\leftarrow\max\!\Big(0,\,1+\mu\frac{v_n}{\lVert\mathbf{v}_t\rVert}\Big)\mathbf{v}_t$$
    $$\mathbf{v}_i\leftarrow\mathbf{v}_b+\mathbf{v}_r$$
    <p>That is, material may slide or separate, but it cannot approach the surface, and friction $\mu$ eats into the sliding speed.
    G2P then carries the corrected grid velocity back to the particles, so a spoon lifts snow only because the grid nodes under it move with the spoon.
    Each rendered frame, the utensil pose is interpolated across the substeps. A fast swipe therefore cannot jump over thin material.</p>

    <h3>7. Things to try</h3>
    <ol>
      <li>Step one phase at a time with grid velocity on. After P2G the arrows show raw $(m\mathbf{v})_i/m_i$. After the grid update, gravity has bent them and the walls have clipped them.</li>
      <li>Color by $J$ in <b>Dam break</b>. The water at the bottom is slightly compressed, and that pressure is what holds the column up.</li>
      <li>Color by $J_p$ in <b>Snowball impact</b> to see where the snow was packed.</li>
      <li>Inspect a jelly particle while pushing it with the brush. The gold ellipse is $\mathbf{F}$ acting on a small circle.</li>
      <li>Load <b>Snow mound</b>, pick the <b>Spoon</b>, dig in, tilt with the wheel, and lift. Set $\mu=0$ and the snow slides out more easily.</li>
      <li>Set <b>Grid view</b> to <b>Cells</b>. Each square is one grid cell, colored by the material with the most particles in it and filled more as the count approaches 4, the number a cell holds at rest. It is the 2-D version of a voxel map. The grid itself stores nothing between substeps; the cells are recounted from the particles every frame. The physics does not use these counts: P2G spreads each particle over a $3\times3$ stencil of nodes, so the grid feels material about one cell beyond the colored squares.</li>
    </ol>
  `,

  zhTW: String.raw`
    <h3>1. 粒子才是材料，網格只是草稿紙</h3>
    <p>每顆粒子 $p$ 自己帶著狀態：位置 $\mathbf{x}_p$、速度 $\mathbf{v}_p$、質量 $m_p$、初始體積 $V_p^0$，
    還有<b>形變梯度</b> $\mathbf{F}_p$（周圍材料被拉伸、旋轉了多少），以及<b>仿射速度</b> $\mathbf{C}_p$（速度在它附近怎麼變化）。
    背景網格在子步驟之間不保存任何東西。它每個子步驟重建一次，拿來算力和處理碰撞，用完就清掉。
    這就是 MPM 的核心：用拉格朗日粒子記住歷史，用歐拉網格解動量方程。</p>

    <p><b>單位。</b>模擬方框寬 20 cm（見方框上方的比例尺）。程式內部的長度以「方框寬度」為單位，
    所以 $1\,\text{box/s} = 0.2\,\text{m/s}$，真實重力換算成 $g = 9.8 / 0.2 = 49\,\text{box/s}^2$；時間單位就是真實的秒。
    頁面上顯示的是物理單位；下面的公式則用方框單位，$\Delta x = 1/n$。</p>

    <h3>2. 誰跟誰交換資料：二次 B-spline 權重</h3>
    <p>每顆粒子只跟周圍 $3\times3$ 個網格節點交換資料。權重是兩個一維二次 B-spline 的乘積：</p>
    $$N(x)=\begin{cases}\tfrac34-|x|^2 & |x|<\tfrac12\\[2pt] \tfrac12\left(\tfrac32-|x|\right)^2 & \tfrac12\le|x|<\tfrac32\\[2pt] 0&\text{其他}\end{cases}
    \qquad w_{ip}=N\!\left(\tfrac{x_p-x_i}{\Delta x}\right)N\!\left(\tfrac{y_p-y_i}{\Delta x}\right)$$
    <p>九個權重加起來永遠等於 1（partition of unity）。用 <b>Inspect</b> 工具點一顆粒子，可以即時看到它的九個權重。</p>

    <h3>3. 一個子步驟分三個階段</h3>
    <p><b>P2G（粒子 → 網格）。</b>先更新形變 $\mathbf{F}_p \leftarrow (\mathbf{I}+\Delta t\,\mathbf{C}_p)\mathbf{F}_p$ 並算出應力，再把質量和動量散到網格上。
    MLS-MPM 把內力和 APIC 項合併成同一個矩陣 $\mathbf{A}_p$：</p>
    $$m_i=\sum_p w_{ip}m_p,\qquad
      (m\mathbf{v})_i=\sum_p w_{ip}\Big[m_p\mathbf{v}_p+\underbrace{\Big(m_p\mathbf{C}_p-\tfrac{4\Delta t\,V_p^0}{\Delta x^2}\,\mathbf{P}(\mathbf{F}_p)\mathbf{F}_p^{\mathsf T}\Big)}_{\mathbf{A}_p}(\mathbf{x}_i-\mathbf{x}_p)\Big]$$
    <p><b>網格更新。</b>把動量除以質量得到速度，加上重力和滑鼠的力，再把指向牆內的速度分量拿掉，這就是邊界條件：</p>
    $$\mathbf{v}_i=\frac{(m\mathbf{v})_i}{m_i}+\Delta t\,\mathbf{g},\qquad \mathbf{v}_i\cdot\mathbf{n}_{\text{wall}}\le 0$$
    <p><b>G2P（網格 → 粒子）。</b>把新的速度和局部速度梯度收回粒子，再移動粒子：</p>
    $$\mathbf{v}_p=\sum_i w_{ip}\mathbf{v}_i,\qquad
      \mathbf{C}_p=\frac{4}{\Delta x^2}\sum_i w_{ip}\,\mathbf{v}_i(\mathbf{x}_i-\mathbf{x}_p)^{\mathsf T},\qquad
      \mathbf{x}_p\mathrel{+}=\Delta t\,\mathbf{v}_p$$
    <pre><code class="language-js">${g2pCode}</code></pre>
    <p>按 <b>Phase ›</b> 可以停在三個階段之間；把 <b>Grid view</b> 設成 <b>Velocity</b>，就能看到每個階段後網格的樣子。</p>

    <h3>4. 三種材料怎麼來</h3>
    <p>三種材料都用 <b>fixed-corotated</b> 彈性模型。對 $\mathbf{F}$ 做 SVD：$\mathbf{F}=\mathbf{U}\boldsymbol\Sigma\mathbf{V}^{\mathsf T}$，旋轉部分是 $\mathbf{R}=\mathbf{U}\mathbf{V}^{\mathsf T}$：</p>
    $$\mathbf{P}\mathbf{F}^{\mathsf T}=2\mu(\mathbf{F}-\mathbf{R})\mathbf{F}^{\mathsf T}+\lambda J(J-1)\mathbf{I},\qquad
      \mu=\frac{E}{2(1+\nu)},\;\lambda=\frac{E\nu}{(1+\nu)(1-2\nu)},\; J=\det\mathbf{F}$$
    <ul>
      <li><b>水：</b>$\mu=0$，只抵抗體積變化。$\mathbf{F}$ 每步重設成 $\sqrt{J}\,\mathbf{I}$，形狀資訊丟掉，只留體積。</li>
      <li><b>果凍：</b>純彈性，模數比較軟（$0.3\mu$、$0.3\lambda$），變形後一定會彈回來。</li>
      <li><b>雪：</b>奇異值被夾在 $[1-\theta_c,\,1+\theta_s]$ 之間，超出的變形變成永久的塑性變形，累積在 $J_p$。
          被壓實的雪會硬化：$h=e^{\xi(1-J_p)}$ 會乘到 $\mu$、$\lambda$ 上。把 $\xi$ 調到 0，雪就會變成爛泥。</li>
    </ul>

    <h3>5. 為什麼時間步長這麼小</h3>
    <p>這裡用的是<b>顯式</b>積分。每一步資訊最多只能傳大約一格，而彈性波速約為 $c\sim\sqrt{E/\rho}$，所以
    $$\Delta t \lesssim \frac{\Delta x}{\sqrt{E/\rho}}$$
    本頁用 $\Delta t = 10^{-4}\cdot\frac{128}{n}\cdot\min\!\big(1,\sqrt{1000/E}\big)$。把 $E$ 拉高或把網格加密，<b>substeps/frame</b> 就會往上跳。
    隱式 MPM（例如 Newton 的 <code>SolverImplicitMPM</code>，也就是冰淇淋專案用的那個）每一步解一個全域系統。
    它對時間步長無條件穩定，能用大步長模擬很硬的材料，例如冰淇淋，代價是每一步都貴很多。</p>

    <h3>6. 障礙物與餐具：碰撞發生在網格上</h3>
    <p>每個障礙物和餐具都是一個<b>有號距離場</b> $\phi(\mathbf{x})$：內部為負、外部為正，法向量是 $\mathbf{n}=\nabla\phi$。
    它們不直接碰粒子。網格更新時，凡是 $\phi(\mathbf{x}_i)<\tfrac12\Delta x$ 的節點，都會依剛體在該點的速度修正。
    剛體在該點的速度是 $\mathbf{v}_b=\mathbf{v}_{\text{lin}}+\omega\times(\mathbf{x}_i-\mathbf{c})$；靜止障礙物的 $\mathbf{v}_b=\mathbf{0}$：</p>
    $$\mathbf{v}_r=\mathbf{v}_i-\mathbf{v}_b,\quad v_n=\mathbf{v}_r\cdot\mathbf{n},\quad
      \text{若 } v_n<0:\;\; \mathbf{v}_t=\mathbf{v}_r-v_n\mathbf{n},\;\;
      \mathbf{v}_r\leftarrow\max\!\Big(0,\,1+\mu\frac{v_n}{\lVert\mathbf{v}_t\rVert}\Big)\mathbf{v}_t$$
    $$\mathbf{v}_i\leftarrow\mathbf{v}_b+\mathbf{v}_r$$
    <p>意思是：材料可以沿表面滑動或離開，但不能往表面裡面跑；摩擦係數 $\mu$ 會削減滑動的速度。
    接著 G2P 把修正後的網格速度帶回粒子。所以湯匙能撈起雪，是因為湯匙底下的網格節點跟著湯匙一起動。
    每一幀裡，餐具的位置和角度會在子步驟之間內插，所以就算快速揮動，也不會直接跳過薄薄的材料。</p>

    <h3>7. 動手試試</h3>
    <ol>
      <li>打開網格速度，一個階段一個階段往前按。P2G 之後，箭頭是原始的 $(m\mathbf{v})_i/m_i$。網格更新之後，箭頭被重力往下拉，碰到牆的分量也被切掉了。</li>
      <li>在 <b>Dam break</b> 用 $J$ 上色。底部的水被輕微壓縮，正是這個壓力撐住了整根水柱。</li>
      <li>在 <b>Snowball impact</b> 用 $J_p$ 上色，看雪球撞擊後哪裡被壓實了。</li>
      <li>Inspect 一顆果凍粒子，再用 Brush 推它。金色橢圓就是 $\mathbf{F}$ 作用在一個小圓上的結果。</li>
      <li>載入 <b>Snow mound</b>，選 <b>Spoon</b>，挖進雪裡，用滾輪把湯匙轉一下再往上提。把 $\mu$ 調到 0，雪就比較容易從湯匙滑出去。</li>
      <li>把 <b>Grid view</b> 設成 <b>Cells</b>。每個方塊是一個網格格子，顏色是格子裡粒子最多的那種材料；粒子數越接近 4（靜止時一格大約 4 顆），方塊就越不透明。這就是 2D 版的 voxel 圖。網格本身在子步驟之間不存任何東西，這些格子是每一幀從粒子重新數出來的。物理計算也不用這個計數：P2G 會把每顆粒子分到周圍 $3\times3$ 個節點，所以網格「感受到」材料的範圍比上色的方塊再多出大約一格。</li>
    </ol>
  `,
};
