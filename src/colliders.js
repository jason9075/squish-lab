// Rigid shapes for the mouse utensils (in the tool's local frame, origin = grab point)
// and the static obstacle presets (in world coordinates, unit box).

const cap = (ax, ay, bx, by, r) => ({ kind: 'capsule', ax, ay, bx, by, r });
const box = (x, y, hx, hy, angle = 0) => ({ kind: 'box', x, y, hx, hy, angle });
const circ = (x, y, r) => ({ kind: 'circle', x, y, r });
const arc = (x, y, R, t, dir, half) => ({ kind: 'arc', x, y, R, t, dir, half });

const DOWN = -Math.PI / 2;

// spoon bowl: a cup opening upwards, handle leaving from its right rim
const SPOON_R = 0.06, SPOON_HALF = 1.3;
const spoonRim = [SPOON_R * Math.cos(DOWN + SPOON_HALF), SPOON_R * Math.sin(DOWN + SPOON_HALF)];

export const UTENSILS = {
  rod: {
    label: 'Rod',
    angle: 0.3,
    shapes: [cap(0, -0.17, 0, 0.17, 0.013)],
  },
  spatula: {
    label: 'Spatula',
    angle: 0,
    shapes: [
      box(0, 0, 0.08, 0.008),
      cap(0.07, 0.004, 0.2, 0.15, 0.009),
    ],
  },
  fork: {
    label: 'Fork',
    angle: 0,
    shapes: [
      cap(0, 0.05, 0, 0.3, 0.011),
      cap(-0.051, 0.05, 0.051, 0.05, 0.01),
      ...[-0.051, -0.017, 0.017, 0.051].map((x) => cap(x, 0.05, x, -0.07, 0.007)),
    ],
  },
  spoon: {
    label: 'Spoon',
    angle: 0,
    shapes: [
      arc(0, 0, SPOON_R, 0.009, DOWN, SPOON_HALF),
      cap(spoonRim[0], spoonRim[1], 0.2, 0.15, 0.008),
    ],
  },
};

export const OBSTACLES = {
  none: { label: 'None', shapes: [] },
  pegs: {
    label: 'Peg board',
    shapes: [
      ...[0.15, 0.29, 0.43, 0.57, 0.71, 0.85].map((x) => circ(x, 0.32, 0.028)),
      ...[0.22, 0.36, 0.5, 0.64, 0.78].map((x) => circ(x, 0.45, 0.028)),
      ...[0.15, 0.29, 0.43, 0.57, 0.71, 0.85].map((x) => circ(x, 0.58, 0.028)),
    ],
  },
  ramps: {
    label: 'Zig-zag ramps',
    shapes: [cap(0.04, 0.6, 0.64, 0.46, 0.014), cap(0.96, 0.36, 0.36, 0.2, 0.014)],
  },
  funnel: {
    label: 'Funnel',
    shapes: [cap(0.04, 0.64, 0.45, 0.4, 0.016), cap(0.96, 0.64, 0.55, 0.4, 0.016)],
  },
  bowl: {
    label: 'Bowl',
    shapes: [arc(0.5, 0.46, 0.22, 0.015, DOWN, 1.25)],
  },
  stairs: {
    label: 'Stairs',
    shapes: [box(0.84, 0.13, 0.16, 0.1), box(0.9, 0.32, 0.1, 0.09), box(0.62, 0.08, 0.06, 0.05)],
  },
};

export const isUtensil = (tool) => tool in UTENSILS;
