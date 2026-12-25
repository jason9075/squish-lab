/** Numbers on the 3×3 nodes of the inspected particle, shown when a lesson zooms in close enough. */
export function createWeightLabels({ sim, ui, stage }, container) {
  const root = document.createElement('div');
  root.className = 'weight-labels';
  root.setAttribute('aria-hidden', 'true');
  const labels = Array.from({ length: 9 }, () => root.appendChild(document.createElement('span')));
  container.append(root);

  function update() {
    const p = ui.selected;
    const on = p >= 0 && p < sim.count && !!stage.focus && stage.focus.size <= 8 * sim.dx;
    root.hidden = !on;
    if (!on) return;
    sim.stencil(p).forEach((nd, k) => {
      const [x, y] = stage.toPixels(nd.i * sim.dx, nd.j * sim.dx);
      labels[k].textContent = nd.w.toFixed(2);
      labels[k].style.transform = `translate(${x}px, ${y}px) translate(6px, 6px)`; // below and right of the node, clear of the particle
    });
  }

  return { update };
}
