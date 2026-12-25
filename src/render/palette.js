import * as THREE from 'three';

// Flat 2D colors: keep every value in sRGB end to end (the shaders do no conversion).
// This module is imported before anything creates a THREE.Color, so the switch takes effect first.
THREE.ColorManagement.enabled = false;

// Catppuccin Mocha
export const PAL = {
  crust: '#11111b', mantle: '#181825', base: '#1e1e2e', surface0: '#313244', surface1: '#45475a',
  surface2: '#585b70', overlay0: '#6c7086', overlay1: '#7f849c', overlay2: '#9399b2',
  subtext0: '#a6adc8', subtext1: '#bac2de', text: '#cdd6f4',
  rosewater: '#f5e0dc', red: '#f38ba8', peach: '#fab387', yellow: '#f9e2af', green: '#a6e3a1',
  teal: '#94e2d5', sapphire: '#74c7ec', blue: '#89b4fa', lavender: '#b4befe', mauve: '#cba6f7',
};

export const hex = (h) => new THREE.Color(h);

/** Indexed by material id: water, jelly, snow. */
export const MAT_COLOR = [hex(PAL.sapphire), hex(PAL.red), hex(PAL.rosewater)];
export const RAMP_SEQ = [PAL.surface1, PAL.blue, PAL.teal, PAL.green, PAL.yellow].map(hex);
export const RAMP_DIV = [PAL.blue, PAL.lavender, PAL.text, PAL.peach, PAL.red].map(hex);

/** Piecewise-linear color ramp; t in [0, 1], writes rgb into out. */
export function ramp(stops, t, out) {
  t = Math.min(Math.max(t, 0), 1) * (stops.length - 1);
  const i = Math.min(Math.floor(t), stops.length - 2);
  const f = t - i, a = stops[i], b = stops[i + 1];
  out[0] = a.r + (b.r - a.r) * f; out[1] = a.g + (b.g - a.g) * f; out[2] = a.b + (b.b - a.b) * f;
  return out;
}
