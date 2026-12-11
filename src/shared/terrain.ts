/**
 * Terrain-building helpers shared by every map (pure functions, no three.js).
 * World units: 1 unit ≈ 4.5 m. +x = east, +z = south.
 */
import { clamp, lerp, smoothstep } from './math';

export const SEA_LEVEL = 0;

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function sdEllipse(x: number, z: number, rx: number, rz: number) {
  const k = Math.hypot(x / rx, z / rz);
  return (k - 1) * Math.min(rx, rz);
}

export function sdCapsule(px: number, pz: number, ax: number, az: number, bx: number, bz: number, r: number) {
  const pax = px - ax, paz = pz - az, bax = bx - ax, baz = bz - az;
  const h = clamp((pax * bax + paz * baz) / (bax * bax + baz * baz), 0, 1);
  return Math.hypot(pax - bax * h, paz - baz * h) - r;
}

/** Superellipse "distance" (approximate), < 0 inside. */
export function sdSuperellipse(x: number, z: number, ax: number, az: number, n: number, scale: number) {
  const nx = Math.abs(x) / ax, nz = Math.abs(z) / az;
  return ((nx ** n + nz ** n) ** (1 / n) - 1) * scale;
}

/** Flat-topped plateau bump with a soft rim. */
export function bumpFlat(x: number, z: number, cx: number, cz: number, rIn: number, rOut: number, h: number) {
  const d = Math.hypot(x - cx, z - cz);
  return h * (1 - smoothstep(rIn, rOut, d));
}

/** Rounded mountain with ridges. */
export function mountain(x: number, z: number, cx: number, cz: number, R: number, H: number, sx = 1, sz = 1) {
  const dx = (x - cx) * sx, dz = (z - cz) * sz;
  const r = Math.hypot(dx, dz);
  if (r >= R) return 0;
  const u = 1 - r / R;
  const a = Math.atan2(dz, dx);
  const ridges = 1 + (0.13 * Math.sin(a * 5 + 1.3) + 0.08 * Math.sin(a * 9 - 0.4) + 0.05 * Math.sin(a * 17 + r * 0.3)) * u;
  const bumps = 1 + 0.06 * Math.sin(dx * 0.35 + dz * 0.2) * Math.sin(dz * 0.4 - dx * 0.1);
  return H * (u * u * (3 - 2 * u)) * ridges * bumps;
}

/**
 * Blend land height into the sea floor across the coastline.
 * `cliff` is the transition width (small = sheer cliffs), `beach` widens it into sand.
 */
export function shore(d: number, land: number, beach: number, cliff = 2.4) {
  const nearCoast = smoothstep(-18, 0, d);
  land = lerp(land, 0.9, beach * nearCoast);
  const w = lerp(cliff, 16, beach);
  const t = smoothstep(w * 0.5, -w * 0.5, d);
  const seabed = -1.4 - clamp(d, 0, 50) * 0.24;
  return lerp(seabed, land, t);
}
