import { WATER, JELLY, SNOW } from './mpm.js';

// Initial conditions. Coordinates are in the unit box; walls are 3 cells thick.
// Particles that would start inside an obstacle are dropped by the simulator.
// `lesson: true` scenes are used by the guided lessons only and stay out of the Preset menu.
// `pick` selects the particle nearest to that point for the inspector.
export const SCENES = {
  three: {
    label: 'Three materials',
    build(sim) {
      sim.addBox(0.30, 0.05, 0.2, 0.2, WATER);
      sim.addBox(0.40, 0.37, 0.2, 0.2, JELLY);
      sim.addBox(0.50, 0.69, 0.2, 0.2, SNOW);
    },
  },
  pour: {
    label: 'Pour from above',
    build(sim) {
      sim.addBox(0.07, 0.72, 0.26, 0.2, WATER);
      sim.addBox(0.38, 0.72, 0.24, 0.2, JELLY);
      sim.addBox(0.67, 0.72, 0.26, 0.2, SNOW);
    },
  },
  dam: {
    label: 'Dam break',
    build(sim) {
      sim.addBox(0.04, 0.04, 0.32, 0.62, WATER);
    },
  },
  jelly: {
    label: 'Jelly drop',
    build(sim) {
      sim.addBox(0.12, 0.45, 0.22, 0.22, JELLY);
      sim.addBox(0.55, 0.05, 0.16, 0.34, JELLY);
      sim.addDisk(0.63, 0.72, 0.09, JELLY);
    },
  },
  snow: {
    label: 'Snowball impact',
    build(sim) {
      sim.addBox(0.50, 0.04, 0.42, 0.14, SNOW);
      sim.addDisk(0.22, 0.55, 0.11, SNOW, 2.5, -1.0);
    },
  },
  mound: {
    label: 'Snow mound (scoop it)',
    build(sim) {
      sim.addDisk(0.5, 0.0, 0.32, SNOW);
      sim.addBox(0.05, 0.04, 0.12, 0.1, WATER);
    },
  },
  empty: {
    label: 'Empty box',
    build() {},
  },
  blob: {
    label: 'Jelly hitting the floor',
    lesson: true,
    build(sim) {
      sim.addBox(0.42, 0.05, 0.16, 0.12, JELLY, 1.5, -3);
    },
  },
  single: {
    label: 'One particle',
    lesson: true,
    pick: [0.5, 0.5],
    build(sim) {
      sim.addParticle(0.5 + 0.3 * sim.dx, 0.5 + 0.2 * sim.dx, JELLY);
    },
  },
  block: {
    label: 'Jelly block',
    lesson: true,
    pick: [0.5, 0.2],
    build(sim) {
      sim.addBox(0.35, 0.05, 0.3, 0.3, JELLY);
    },
  },
};
