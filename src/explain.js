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
    <h3>1. Particles and grid</h3>
    <p>Each particle $p$ stores position $\mathbf{x}_p$, velocity $\mathbf{v}_p$, mass $m_p$, rest volume $V_p^0$,
    the <b>deformation gradient</b> $\mathbf{F}_p$ (stretch and rotation of the material around it since the start),
    and the <b>affine velocity</b> $\mathbf{C}_p$ (the velocity gradient around it).</p>
    <p>The background grid stores nothing between substeps. Each substep fills it from the particles, uses it to apply forces and collisions,
    and clears it. Material history lives on the particles (Lagrangian); the momentum equation is solved on the grid (Eulerian).</p>
    <p><b>Units.</b> The box is 20 cm wide. Internally, lengths are in box widths, so $1\,\text{box/s} = 0.2\,\text{m/s}$
    and gravity is $g = 9.8 / 0.2 = 49\,\text{box/s}^2$. Time is in seconds.
    The page shows physical units; the formulas below use box units with $\Delta x = 1/n$.</p>

    <h3>2. Quadratic B-spline weights</h3>
    <p>A particle exchanges data with the $3\times3$ grid nodes around it. The weight is a product of 1-D quadratic B-splines:</p>
    $$N(x)=\begin{cases}\tfrac34-|x|^2 & |x|<\tfrac12\\[2pt] \tfrac12\left(\tfrac32-|x|\right)^2 & \tfrac12\le|x|<\tfrac32\\[2pt] 0&\text{otherwise}\end{cases}
    \qquad w_{ip}=N\!\left(\tfrac{x_p-x_i}{\Delta x}\right)N\!\left(\tfrac{y_p-y_i}{\Delta x}\right)$$
    <p>The nine weights sum to 1. The <b>Inspect</b> tool shows them for one particle.</p>

    <h3>3. The three phases of a substep</h3>
    <p><b>P2G (particle → grid).</b> Update $\mathbf{F}_p \leftarrow (\mathbf{I}+\Delta t\,\mathbf{C}_p)\mathbf{F}_p$,
    compute the stress, and scatter mass and momentum to the grid. MLS-MPM combines the internal force and the APIC term in one matrix $\mathbf{A}_p$:</p>
    $$m_i=\sum_p w_{ip}m_p,\qquad
      (m\mathbf{v})_i=\sum_p w_{ip}\Big[m_p\mathbf{v}_p+\underbrace{\Big(m_p\mathbf{C}_p-\tfrac{4\Delta t\,V_p^0}{\Delta x^2}\,\mathbf{P}(\mathbf{F}_p)\mathbf{F}_p^{\mathsf T}\Big)}_{\mathbf{A}_p}(\mathbf{x}_i-\mathbf{x}_p)\Big]$$
    <p><b>Grid update.</b> Divide momentum by mass, add gravity and the mouse force, and remove any velocity component pointing into a wall:</p>
    $$\mathbf{v}_i=\frac{(m\mathbf{v})_i}{m_i}+\Delta t\,\mathbf{g},\qquad \mathbf{v}_i\cdot\mathbf{n}_{\text{wall}}\le 0$$
    <p>Wall friction is Coulomb friction: the tangential speed is reduced by $\mu$ times the normal speed that was removed, so a block sliding on the floor decelerates at $\mu g$.
    Water has no wall friction. A real water boundary layer is much thinner than one cell, so it cannot be resolved here.</p>
    <p><b>G2P (grid → particle).</b> Interpolate the new velocity and its gradient back to the particle, then move it:</p>
    $$\mathbf{v}_p=\sum_i w_{ip}\mathbf{v}_i,\qquad
      \mathbf{C}_p=\frac{4}{\Delta x^2}\sum_i w_{ip}\,\mathbf{v}_i(\mathbf{x}_i-\mathbf{x}_p)^{\mathsf T},\qquad
      \mathbf{x}_p\mathrel{+}=\Delta t\,\mathbf{v}_p$$
    <pre><code class="language-js">${g2pCode}</code></pre>
    <p><b>Phase ›</b> advances one phase at a time. With <b>Grid view</b> set to <b>Velocity</b>, the arrows show the grid after each phase.</p>

    <h3>4. Material models</h3>
    <p>All three materials use the <b>fixed-corotated</b> elastic model. With the SVD $\mathbf{F}=\mathbf{U}\boldsymbol\Sigma\mathbf{V}^{\mathsf T}$ and rotation $\mathbf{R}=\mathbf{U}\mathbf{V}^{\mathsf T}$:</p>
    $$\mathbf{P}\mathbf{F}^{\mathsf T}=2\mu(\mathbf{F}-\mathbf{R})\mathbf{F}^{\mathsf T}+\lambda J(J-1)\mathbf{I},\qquad
      \mu=\frac{E}{2(1+\nu)},\;\lambda=\frac{E\nu}{(1+\nu)(1-2\nu)},\; J=\det\mathbf{F}$$
    <ul>
      <li><b>Water:</b> $\mu=0$, so only volume change produces stress. $\mathbf{F}$ is reset to $\sqrt{J}\,\mathbf{I}$ every step, keeping the volume and discarding the shape.</li>
      <li><b>Jelly:</b> elastic only, with $\mu$ and $\lambda$ scaled by 0.3. It returns to its rest shape.</li>
      <li><b>Snow:</b> the singular values of $\mathbf{F}$ are clamped to $[1-\theta_c,\,1+\theta_s]$. Deformation beyond the clamp becomes plastic and is accumulated in $J_p$.
          Compressed snow gets stiffer: $\mu$ and $\lambda$ are multiplied by $h=e^{\xi(1-J_p)}$. With $\xi=0$ there is no hardening and snow flows like wet sand.</li>
    </ul>

    <h3>5. Time step</h3>
    <p>The integration is <b>explicit</b>, so a step must be short enough that an elastic wave, with speed $c\sim\sqrt{E/\rho}$, crosses less than about one cell:</p>
    $$\Delta t \lesssim \frac{\Delta x}{\sqrt{E/\rho}}$$
    <p>This page uses $\Delta t = 10^{-4}\cdot\frac{128}{n}\cdot\min\!\big(1,\sqrt{1000/E}\big)$. A larger $E$ or a finer grid increases <b>substeps/frame</b>.
    The <b>Time step</b> slider multiplies this $\Delta t$. The page stops the simulation when it blows up.
    Implicit MPM solvers, such as Newton's <code>SolverImplicitMPM</code>, solve a global system each step. They stay stable with large steps and stiff materials, but each step costs much more.</p>

    <h3>6. Collisions with obstacles and utensils</h3>
    <p>Obstacles and utensils are <b>signed distance fields</b> $\phi(\mathbf{x})$: negative inside, positive outside, with normal $\mathbf{n}=\nabla\phi$.
    In the grid update, every node with $\phi(\mathbf{x}_i)<\tfrac12\Delta x$ is corrected against the body velocity at that node,
    $\mathbf{v}_b=\mathbf{v}_{\text{lin}}+\omega\times(\mathbf{x}_i-\mathbf{c})$ ($\mathbf{v}_b=\mathbf{0}$ for static obstacles):</p>
    $$\mathbf{v}_r=\mathbf{v}_i-\mathbf{v}_b,\quad v_n=\mathbf{v}_r\cdot\mathbf{n},\quad
      \text{if } v_n<0:\;\; \mathbf{v}_t=\mathbf{v}_r-v_n\mathbf{n},\;\;
      \mathbf{v}_r\leftarrow\max\!\Big(0,\,1+\mu\frac{v_n}{\lVert\mathbf{v}_t\rVert}\Big)\mathbf{v}_t$$
    $$\mathbf{v}_i\leftarrow\mathbf{v}_b+\mathbf{v}_r$$
    <p>Material can slide along the surface or move away from it, but not into it, and friction reduces the sliding speed.
    G2P passes the corrected velocity to the particles. A spoon lifts snow because the grid nodes under it move with the spoon.
    The utensil's position and angle are interpolated across the substeps of each frame, so a fast motion does not skip over thin material.</p>

    <h3>7. Things to try</h3>
    <ol>
      <li>Turn on grid velocity and step one phase at a time. After P2G the arrows show $(m\mathbf{v})_i/m_i$. After the grid update they include gravity, and components into the walls are removed.</li>
      <li>Color by $J$ in <b>Dam break</b>. The water at the bottom is slightly compressed; that pressure supports the column.</li>
      <li>Color by $J_p$ in <b>Snowball impact</b> to see where the snow was compacted.</li>
      <li>Inspect a jelly particle and push it with the brush. The gold ellipse is a small circle mapped through $\mathbf{F}$.</li>
      <li>Load <b>Snow mound</b>, pick the <b>Spoon</b>, dig in, tilt it with the wheel, and lift. With $\mu=0$ the snow slides off more easily.</li>
      <li>Set <b>Grid view</b> to <b>Cells</b>. Each square is a grid cell, colored by the material with the most particles in it. Opacity increases with the particle count up to 4, the count of a cell at rest.
          The counts are recomputed from the particles every frame and are not used by the simulation. P2G spreads each particle over $3\times3$ nodes, so the grid receives mass about one cell beyond the colored squares.</li>
    </ol>

    <h3>8. Realistic look</h3>
    <p><b>Realistic</b> (key <b>V</b>) changes only the rendering. It takes two GPU passes.</p>
    <p><b>Pass 1.</b> Each particle adds a smooth kernel to an offscreen image, one color channel per material:</p>
    $$\rho_m(\mathbf{x})=\sum_{p\in m} W\!\left(\frac{|\mathbf{x}-\mathbf{x}_p|}{h}\right),\qquad W(r)=\frac{\Delta x^2}{\pi h^2}\,(1-r^2)^3,\quad h=1.25\,\Delta x$$
    <p>This is the same kind of transfer as P2G, with pixels in place of grid nodes. The normalization gives $\rho\approx1$ inside the material.</p>
    <p><b>Pass 2.</b> Pixels where $\rho_{\text{water}}+\rho_{\text{jelly}}+\rho_{\text{snow}}$ exceeds a threshold are drawn as material, so the surface is a level set of $\rho$.
    $-\nabla\rho$ is used as the surface normal for lighting. The largest channel selects the shading:</p>
    <ul>
      <li><b>Water:</b> darker with depth, a lighter rim, specular highlights, and white foam where particles move faster than about 0.7 m/s.</li>
      <li><b>Jelly:</b> dark edge, light center, and a broad specular highlight.</li>
      <li><b>Snow:</b> matte. Compacted snow ($J_p&lt;1$) is whiter. Small grains are drawn at a subset of the particles so the motion stays visible.</li>
    </ul>
    <p>Color modes and the inspector apply only to the <b>Particles</b> look.</p>
  `,

  zhTW: String.raw`
    <h3>1. 粒子與網格</h3>
    <p>每顆粒子 $p$ 儲存位置 $\mathbf{x}_p$、速度 $\mathbf{v}_p$、質量 $m_p$、初始體積 $V_p^0$、
    <b>形變梯度</b> $\mathbf{F}_p$（從一開始到現在，周圍材料的拉伸和旋轉），以及<b>仿射速度</b> $\mathbf{C}_p$（周圍的速度梯度）。</p>
    <p>背景網格在子步驟之間不儲存資料。每個子步驟先從粒子填入網格，在網格上計算力和碰撞，然後清空。
    材料的歷史記錄在粒子上（拉格朗日描述），動量方程在網格上求解（歐拉描述）。</p>
    <p><b>單位。</b>方框寬 20 cm。程式內部以方框寬度為長度單位，所以 $1\,\text{box/s} = 0.2\,\text{m/s}$，
    重力為 $g = 9.8 / 0.2 = 49\,\text{box/s}^2$；時間單位是秒。
    頁面顯示物理單位，下面的公式使用方框單位，$\Delta x = 1/n$。</p>

    <h3>2. 二次 B-spline 權重</h3>
    <p>每顆粒子與周圍 $3\times3$ 個網格節點交換資料，權重是兩個一維二次 B-spline 的乘積：</p>
    $$N(x)=\begin{cases}\tfrac34-|x|^2 & |x|<\tfrac12\\[2pt] \tfrac12\left(\tfrac32-|x|\right)^2 & \tfrac12\le|x|<\tfrac32\\[2pt] 0&\text{其他}\end{cases}
    \qquad w_{ip}=N\!\left(\tfrac{x_p-x_i}{\Delta x}\right)N\!\left(\tfrac{y_p-y_i}{\Delta x}\right)$$
    <p>九個權重的和為 1。<b>Inspect</b> 工具可以顯示單一粒子的九個權重。</p>

    <h3>3. 子步驟的三個階段</h3>
    <p><b>P2G（粒子 → 網格）。</b>更新形變 $\mathbf{F}_p \leftarrow (\mathbf{I}+\Delta t\,\mathbf{C}_p)\mathbf{F}_p$，計算應力，再把質量和動量分配到網格。
    MLS-MPM 把內力和 APIC 項合併為一個矩陣 $\mathbf{A}_p$：</p>
    $$m_i=\sum_p w_{ip}m_p,\qquad
      (m\mathbf{v})_i=\sum_p w_{ip}\Big[m_p\mathbf{v}_p+\underbrace{\Big(m_p\mathbf{C}_p-\tfrac{4\Delta t\,V_p^0}{\Delta x^2}\,\mathbf{P}(\mathbf{F}_p)\mathbf{F}_p^{\mathsf T}\Big)}_{\mathbf{A}_p}(\mathbf{x}_i-\mathbf{x}_p)\Big]$$
    <p><b>網格更新。</b>動量除以質量得到速度，加上重力和滑鼠的力，再移除朝向牆內的速度分量：</p>
    $$\mathbf{v}_i=\frac{(m\mathbf{v})_i}{m_i}+\Delta t\,\mathbf{g},\qquad \mathbf{v}_i\cdot\mathbf{n}_{\text{wall}}\le 0$$
    <p>牆的摩擦採用庫倫摩擦：切向速度減少「被移除的法向速度 × $\mu$」，所以在地板上滑動的方塊以 $\mu g$ 減速。
    水沒有牆摩擦。真實水的邊界層遠比一個格子薄，這個解析度無法表示。</p>
    <p><b>G2P（網格 → 粒子）。</b>把新的速度和速度梯度內插回粒子，再移動粒子：</p>
    $$\mathbf{v}_p=\sum_i w_{ip}\mathbf{v}_i,\qquad
      \mathbf{C}_p=\frac{4}{\Delta x^2}\sum_i w_{ip}\,\mathbf{v}_i(\mathbf{x}_i-\mathbf{x}_p)^{\mathsf T},\qquad
      \mathbf{x}_p\mathrel{+}=\Delta t\,\mathbf{v}_p$$
    <pre><code class="language-js">${g2pCode}</code></pre>
    <p><b>Phase ›</b> 一次執行一個階段。把 <b>Grid view</b> 設為 <b>Velocity</b>，箭頭會顯示每個階段後的網格速度。</p>

    <h3>4. 材料模型</h3>
    <p>三種材料都使用 <b>fixed-corotated</b> 彈性模型。對 $\mathbf{F}$ 做 SVD：$\mathbf{F}=\mathbf{U}\boldsymbol\Sigma\mathbf{V}^{\mathsf T}$，旋轉部分為 $\mathbf{R}=\mathbf{U}\mathbf{V}^{\mathsf T}$：</p>
    $$\mathbf{P}\mathbf{F}^{\mathsf T}=2\mu(\mathbf{F}-\mathbf{R})\mathbf{F}^{\mathsf T}+\lambda J(J-1)\mathbf{I},\qquad
      \mu=\frac{E}{2(1+\nu)},\;\lambda=\frac{E\nu}{(1+\nu)(1-2\nu)},\; J=\det\mathbf{F}$$
    <ul>
      <li><b>水：</b>$\mu=0$，只有體積變化會產生應力。$\mathbf{F}$ 每一步重設為 $\sqrt{J}\,\mathbf{I}$，保留體積、捨棄形狀。</li>
      <li><b>果凍：</b>只有彈性，$\mu$ 和 $\lambda$ 乘上 0.3。變形後會回到原本的形狀。</li>
      <li><b>雪：</b>$\mathbf{F}$ 的奇異值限制在 $[1-\theta_c,\,1+\theta_s]$ 之間，超出的部分成為塑性變形，累積在 $J_p$。
          被壓縮的雪會變硬：$\mu$ 和 $\lambda$ 乘上 $h=e^{\xi(1-J_p)}$。$\xi=0$ 時沒有硬化，雪會像濕沙一樣流動。</li>
    </ul>

    <h3>5. 時間步長</h3>
    <p>這裡使用<b>顯式</b>積分，每一步必須夠短，讓彈性波（波速 $c\sim\sqrt{E/\rho}$）走不到一個格子：</p>
    $$\Delta t \lesssim \frac{\Delta x}{\sqrt{E/\rho}}$$
    <p>本頁使用 $\Delta t = 10^{-4}\cdot\frac{128}{n}\cdot\min\!\big(1,\sqrt{1000/E}\big)$。$E$ 越大或網格越細，<b>substeps/frame</b> 越多。
    <b>Time step</b> 滑桿會把這個 $\Delta t$ 乘上倍數；模擬爆炸時，頁面會自動停下來。
    隱式 MPM（例如 Newton 的 <code>SolverImplicitMPM</code>）每一步求解一個全域方程組，可以用大步長模擬很硬的材料而保持穩定，但每一步的計算量大得多。</p>

    <h3>6. 障礙物與餐具的碰撞</h3>
    <p>障礙物和餐具以<b>有號距離場</b> $\phi(\mathbf{x})$ 表示：內部為負、外部為正，法向量 $\mathbf{n}=\nabla\phi$。
    網格更新時，$\phi(\mathbf{x}_i)<\tfrac12\Delta x$ 的節點會依該點的剛體速度修正，
    $\mathbf{v}_b=\mathbf{v}_{\text{lin}}+\omega\times(\mathbf{x}_i-\mathbf{c})$（靜止障礙物 $\mathbf{v}_b=\mathbf{0}$）：</p>
    $$\mathbf{v}_r=\mathbf{v}_i-\mathbf{v}_b,\quad v_n=\mathbf{v}_r\cdot\mathbf{n},\quad
      \text{若 } v_n<0:\;\; \mathbf{v}_t=\mathbf{v}_r-v_n\mathbf{n},\;\;
      \mathbf{v}_r\leftarrow\max\!\Big(0,\,1+\mu\frac{v_n}{\lVert\mathbf{v}_t\rVert}\Big)\mathbf{v}_t$$
    $$\mathbf{v}_i\leftarrow\mathbf{v}_b+\mathbf{v}_r$$
    <p>材料可以沿表面滑動或離開表面，但不能進入表面；摩擦會降低滑動速度。
    G2P 再把修正後的速度傳回粒子。湯匙能把雪撈起來，是因為湯匙下方的網格節點跟著湯匙移動。
    每一幀中，餐具的位置和角度在各子步驟之間內插，快速移動時也不會跳過薄層材料。</p>

    <h3>7. 可以嘗試的操作</h3>
    <ol>
      <li>打開網格速度，一次執行一個階段。P2G 之後箭頭顯示 $(m\mathbf{v})_i/m_i$；網格更新之後加入了重力，朝向牆內的分量也被移除。</li>
      <li>在 <b>Dam break</b> 以 $J$ 上色。底部的水略微被壓縮，這個壓力支撐著水柱。</li>
      <li>在 <b>Snowball impact</b> 以 $J_p$ 上色，觀察雪被壓實的位置。</li>
      <li>用 Inspect 選一顆果凍粒子，再用 Brush 推它。金色橢圓是一個小圓經過 $\mathbf{F}$ 變換後的形狀。</li>
      <li>載入 <b>Snow mound</b>，選 <b>Spoon</b>，挖進雪裡，用滾輪調整角度後往上提。$\mu=0$ 時雪比較容易滑出湯匙。</li>
      <li>把 <b>Grid view</b> 設為 <b>Cells</b>。每個方塊是一個格子，顏色是格子內粒子最多的材料，不透明度隨粒子數增加，到 4 顆（靜止時一格的粒子數）為止。
          這些計數每一幀從粒子重新計算，模擬本身不使用。P2G 會把粒子分配到 $3\times3$ 個節點，所以網格上有質量的範圍比有顏色的方塊大約多一格。</li>
    </ol>

    <h3>8. 寫實外觀</h3>
    <p><b>Realistic</b>（按鍵 <b>V</b>）只改變繪製方式，模擬不變。繪製分兩個 GPU 步驟。</p>
    <p><b>第一步。</b>每顆粒子在一張離屏影像上加上一個平滑的核函數，三種材料各用一個顏色通道：</p>
    $$\rho_m(\mathbf{x})=\sum_{p\in m} W\!\left(\frac{|\mathbf{x}-\mathbf{x}_p|}{h}\right),\qquad W(r)=\frac{\Delta x^2}{\pi h^2}\,(1-r^2)^3,\quad h=1.25\,\Delta x$$
    <p>這與 P2G 是同一類轉換，只是目標從網格節點換成像素。前面的係數使材料內部 $\rho\approx1$。</p>
    <p><b>第二步。</b>$\rho_{\text{water}}+\rho_{\text{jelly}}+\rho_{\text{snow}}$ 超過門檻的像素畫成材料，所以表面是 $\rho$ 的等值線。
    以 $-\nabla\rho$ 作為表面法向量計算光照，數值最大的通道決定材料的著色：</p>
    <ul>
      <li><b>水：</b>越深越暗，邊緣較亮，有鏡面反光；粒子速度超過約 0.7 m/s 的地方顯示白色泡沫。</li>
      <li><b>果凍：</b>邊緣深、中心淺，有一塊較大的鏡面反光。</li>
      <li><b>雪：</b>霧面。被壓實的雪（$J_p&lt;1$）較白。部分粒子位置畫上小顆粒，讓雪的移動看得出來。</li>
    </ul>
    <p>上色模式和粒子檢視器只在 <b>Particles</b> 外觀下有作用。</p>
  `,
};
