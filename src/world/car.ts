/** Collectible-toy car models (one per grid slot) with suspension, steering and occlusion silhouette. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, damp } from '../shared/math';
import { CARS, type CarKind } from '../shared/protocol';
import { GeoBuilder } from './builder';
import { radialTexture } from './textures';

const geo = {
  flame: new THREE.ConeGeometry(0.2, 1.1, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.55),
  silhouette: new RoundedBoxGeometry(1.9, 1.2, 3.9, 2, 0.4),
  shadow: new THREE.PlaneGeometry(3.3, 5.6).rotateX(-Math.PI / 2),
};

const INK = {
  glass: '#2f3e57',
  screen: '#9cc3e0',
  trim: '#343944',
  chrome: '#dfe3ea',
  head: '#fff6d6',
  tail: '#ff5347',
  white: '#fbfaf6',
  tire: '#2a2d34',
};

// ---------------------------------------------------------------- shape helpers
const primCache = new Map<string, THREE.BufferGeometry>();
const cachedPrim = (key: string, make: () => THREE.BufferGeometry) => {
  let g = primCache.get(key);
  if (!g) primCache.set(key, (g = make()));
  return g;
};
/** Rounded box of an exact size (radius clamped so thin panels still work). */
const rb = (w: number, h: number, d: number, r = 0.08) =>
  cachedPrim(`rb${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) / 2 - 0.001)));
const box = (w: number, h: number, d: number) => cachedPrim(`bx${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
/** Cylinder whose axis points forward (+z): lamps, pipes. */
const cylZ = (r: number, len: number) => cachedPrim(`cz${r},${len}`, () => new THREE.CylinderGeometry(r, r, len, 16).rotateX(Math.PI / 2));
/** Cylinder whose axis points sideways (+x): door roundels. */
const cylX = (r: number, len: number) => cachedPrim(`cx${r},${len}`, () => new THREE.CylinderGeometry(r, r, len, 18).rotateZ(Math.PI / 2));
const ball = () => cachedPrim('ball', () => new THREE.SphereGeometry(0.5, 18, 12));

/**
 * Side profile (z forward, y up) with filleted corners, extruded across the car's width
 * and softly bevelled — gives each model its own silhouette.
 */
function profile(pts: [number, number][], width: number, round: number, bevel = 0.08) {
  const shape = new THREE.Shape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[i];
    const [ax, ay] = pts[(i + n - 1) % n];
    const [bx, by] = pts[(i + 1) % n];
    const da = Math.hypot(ax - px, ay - py), db = Math.hypot(bx - px, by - py);
    const r = Math.min(round, da / 2, db / 2);
    const x1 = px + ((ax - px) * r) / da, y1 = py + ((ay - py) * r) / da;
    const x2 = px + ((bx - px) * r) / db, y2 = py + ((by - py) * r) / db;
    if (i === 0) shape.moveTo(x1, y1);
    else shape.lineTo(x1, y1);
    shape.quadraticCurveTo(px, py, x2, y2);
  }
  shape.closePath();
  const depth = Math.max(0.01, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 5 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2); // profile x → world z, extrusion → world x
  return g;
}

/** Wheel-arch fender: a thick arc around a wheel (angles from the front, counter-clockwise over the top). */
function fender(cz: number, cy: number, ri: number, ro: number, a0: number, a1: number, width: number) {
  const s = new THREE.Shape();
  s.moveTo(cz + Math.cos(a0) * ro, cy + Math.sin(a0) * ro);
  s.absarc(cz, cy, ro, a0, a1, false);
  s.lineTo(cz + Math.cos(a1) * ri, cy + Math.sin(a1) * ri);
  s.absarc(cz, cy, ri, a1, a0, true);
  s.closePath();
  const bevel = 0.04;
  const depth = width - bevel * 2;
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 14 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------- models
interface WheelSpec {
  r: number;
  w: number;
  x: number;
  z: number;
  hub: string;
  hubR?: number; // default 0.5·r
  wall?: string; // whitewall / sidewall stripe colour
}

interface CarSpec {
  body: THREE.BufferGeometry;
  front: WheelSpec;
  rear: WheelSpec;
  exhaust: [number, number][]; // (x, y) of each boost flame
  exhaustZ: number;
}

type Build = (b: GeoBuilder, c: string) => Omit<CarSpec, 'body'>;
const sides = [-1, 1];

const MODELS: Record<CarKind, Build> = {
  /** 80s mid-engine spider: wedge nose, pop-up lamps, side strakes, open targa and a rear wing. */
  spider(b, c) {
    b.add(profile([[-2.2, 0.3], [2.18, 0.3], [2.3, 0.56], [1.05, 0.9], [0.3, 0.96], [-1.0, 1.0], [-2.22, 0.98]], 2.12, 0.22), c);
    b.add(rb(1.62, 0.22, 1.25), '#3a3b44', { y: 0.98, z: -0.15 });
    b.add(rb(1.74, 0.52, 0.06, 0.03), INK.screen, { y: 1.28, z: 0.5, rx: -0.55 });
    b.add(rb(1.8, 0.07, 0.1, 0.03), INK.trim, { y: 1.5, z: 0.37 });
    for (const s of sides) {
      b.add(rb(0.52, 0.5, 0.2), '#7a5040', { x: s * 0.4, y: 1.22, z: -0.62, rx: -0.2 });
      b.add(rb(0.42, 0.34, 0.95, 0.14), c, { x: s * 0.78, y: 1.12, z: -1.05 });
      for (let k = 0; k < 4; k++) b.add(box(0.05, 0.06, 1.3), INK.trim, { x: s * 1.07, y: 0.5 + k * 0.11, z: -0.55 });
      b.add(rb(0.5, 0.2, 0.32, 0.05), c, { x: s * 0.62, y: 0.98, z: 1.35 });
      b.add(rb(0.42, 0.13, 0.04, 0.02), INK.head, { x: s * 0.62, y: 0.99, z: 1.51 });
      b.add(rb(0.3, 0.08, 0.05, 0.02), INK.head, { x: s * 0.7, y: 0.5, z: 2.31 });
      b.add(rb(0.14, 0.1, 0.18, 0.04), c, { x: s * 1.0, y: 1.08, z: 0.42 });
      b.add(box(0.02, 0.14, 0.1), '#f4c236', { x: s * 1.075, y: 0.82, z: 1.55 });
      for (const k of [0, 1]) b.add(cylZ(0.12, 0.06), INK.tail, { x: s * (0.5 + k * 0.32), y: 0.72, z: -2.33 });
      b.add(box(0.1, 0.36, 0.12), INK.trim, { x: s * 0.7, y: 1.24, z: -1.95 });
      b.add(cylZ(0.09, 0.3), INK.chrome, { x: s * 0.4, y: 0.42, z: -2.28 });
    }
    b.add(rb(1.2, 0.1, 0.06, 0.03), INK.trim, { y: 0.45, z: 2.31 });
    b.add(rb(1.74, 0.3, 0.06, 0.04), INK.trim, { y: 0.72, z: -2.3 });
    for (let k = 0; k < 3; k++) b.add(box(1.0, 0.03, 0.1), INK.trim, { y: 1.09, z: -1.3 - k * 0.24 });
    b.add(rb(2.0, 0.08, 0.5, 0.03), c, { y: 1.45, z: -1.95 });
    return {
      front: { r: 0.45, w: 0.42, x: 1.0, z: 1.4, hub: '#d8dce3' },
      rear: { r: 0.47, w: 0.48, x: 1.0, z: -1.38, hub: '#d8dce3' },
      exhaust: [[-0.4, 0.42], [0.4, 0.42]],
      exhaustZ: -2.42,
    };
  },

  /** Open-wheel formula racer: narrow tub, sidepods, airbox, halo, front and rear wings. */
  formula(b, c) {
    b.add(profile([[-1.2, 0.28], [2.28, 0.28], [2.34, 0.4], [1.0, 0.66], [0.35, 0.78], [-1.2, 0.82]], 0.78, 0.18, 0.07), c);
    b.add(profile([[-1.95, 0.3], [0.4, 0.3], [0.3, 0.84], [-0.15, 1.28], [-0.5, 1.3], [-1.95, 0.72]], 0.52, 0.16, 0.06), c);
    b.add(rb(0.26, 0.16, 0.14, 0.05), INK.trim, { y: 1.26, z: -0.12 });
    b.add(rb(0.5, 0.1, 0.75, 0.05), INK.trim, { y: 0.87, z: 0.1 });
    b.add(ball(), '#f4c236', { y: 1.02, z: -0.02, sx: 0.44, sy: 0.44, sz: 0.44 });
    b.add(rb(0.3, 0.08, 0.05, 0.03), INK.trim, { y: 1.05, z: 0.19 });
    b.add(cachedPrim('halo', () => new THREE.TorusGeometry(0.28, 0.045, 6, 18)), INK.trim, { y: 1.13, z: 0.02, rx: Math.PI / 2, sy: 1.35 });
    b.add(box(0.08, 0.28, 0.08), INK.trim, { y: 0.99, z: 0.38 });
    b.add(rb(0.4, 0.04, 0.8, 0.02), INK.white, { y: 0.63, z: 1.6, rx: 0.19 });
    for (const s of sides) {
      b.add(rb(0.5, 0.42, 1.45, 0.16), c, { x: s * 0.62, y: 0.52, z: -0.15 });
      b.add(rb(0.38, 0.24, 0.05, 0.04), INK.trim, { x: s * 0.62, y: 0.56, z: 0.59 });
      b.add(box(0.06, 0.3, 0.55), INK.trim, { x: s * 1.16, y: 0.3, z: 2.18 });
      b.add(box(0.06, 0.62, 0.66), INK.trim, { x: s * 0.87, y: 1.2, z: -2.1 });
      b.add(rb(0.16, 0.08, 0.1, 0.03), c, { x: s * 0.5, y: 0.96, z: 0.35 });
      for (const z of [1.45, -1.35]) {
        b.add(box(0.62, 0.05, 0.08), INK.trim, { x: s * 0.66, y: 0.4, z });
        b.add(box(0.62, 0.05, 0.08), INK.trim, { x: s * 0.66, y: 0.54, z: z + 0.12 });
      }
    }
    b.add(rb(2.3, 0.07, 0.42, 0.03), c, { y: 0.2, z: 2.18 });
    b.add(rb(2.2, 0.06, 0.25, 0.03), INK.white, { y: 0.3, z: 2.05, rx: -0.3 });
    b.add(rb(1.7, 0.09, 0.42, 0.04), c, { y: 1.32, z: -2.1 });
    b.add(rb(1.7, 0.07, 0.3, 0.03), INK.white, { y: 1.46, z: -2.06, rx: -0.25 });
    b.add(box(0.1, 0.5, 0.14), INK.trim, { y: 1.03, z: -2.05 });
    b.add(rb(0.16, 0.1, 0.05, 0.03), INK.tail, { y: 0.45, z: -2.03 });
    b.add(cylZ(0.08, 0.25), INK.trim, { y: 0.62, z: -2.0 });
    return {
      front: { r: 0.44, w: 0.44, x: 1.0, z: 1.45, hub: '#3a3f4a', hubR: 0.3, wall: '#f4c236' },
      rear: { r: 0.52, w: 0.58, x: 1.0, z: -1.35, hub: '#3a3f4a', hubR: 0.36, wall: '#f4c236' },
      exhaust: [[0, 0.62]],
      exhaustZ: -2.12,
    };
  },

  /** Low V12 supercar roadster: sharp wedge, raked screen, engine humps and big intakes. */
  supercar(b, c) {
    b.add(profile([[-2.22, 0.34], [2.25, 0.28], [2.34, 0.46], [1.6, 0.66], [0.62, 0.86], [-0.2, 0.92], [-1.6, 0.98], [-2.26, 0.9]], 2.2, 0.14), c);
    b.add(rb(1.8, 0.55, 0.06, 0.03), INK.glass, { y: 1.08, z: 0.36, rx: -0.95 });
    b.add(rb(1.6, 0.2, 1.1), '#26272e', { y: 0.95, z: -0.35 });
    for (const s of sides) {
      b.add(rb(0.5, 0.5, 0.2), '#34302e', { x: s * 0.4, y: 1.14, z: -0.8, rx: -0.25 });
      b.add(rb(0.52, 0.26, 1.1, 0.12), c, { x: s * 0.45, y: 1.12, z: -1.45 });
      b.add(rb(0.05, 0.34, 0.85, 0.03), INK.trim, { x: s * 1.1, y: 0.68, z: -0.45 });
      b.add(rb(0.3, 0.14, 0.6, 0.05), INK.trim, { x: s * 0.94, y: 1.0, z: -0.75 });
      b.add(rb(0.55, 0.07, 0.26, 0.03), INK.head, { x: s * 0.68, y: 0.68, z: 1.85, rx: 0.26 });
      b.add(rb(0.6, 0.16, 0.06, 0.03), INK.trim, { x: s * 0.6, y: 0.42, z: 2.36 });
      b.add(rb(0.6, 0.07, 0.05, 0.03), INK.tail, { x: s * 0.6, y: 0.8, z: -2.33 });
      b.add(cylZ(0.12, 0.2), INK.chrome, { x: s * 0.18, y: 0.58, z: -2.33 });
      b.add(rb(0.2, 0.1, 0.14, 0.04), c, { x: s * 1.08, y: 0.98, z: 0.35 });
    }
    for (let k = 0; k < 4; k++) b.add(box(0.34, 0.03, 0.08), INK.trim, { y: 1.08, z: -1.1 - k * 0.22 });
    b.add(rb(1.6, 0.2, 0.08, 0.04), INK.trim, { y: 0.45, z: -2.33 });
    b.add(rb(1.9, 0.05, 0.2, 0.02), INK.trim, { y: 1.02, z: -2.15 });
    return {
      front: { r: 0.48, w: 0.48, x: 1.02, z: 1.42, hub: '#3a3f4a' },
      rear: { r: 0.5, w: 0.56, x: 1.02, z: -1.4, hub: '#3a3f4a' },
      exhaust: [[-0.18, 0.58], [0.18, 0.58]],
      exhaustZ: -2.44,
    };
  },

  /** 1960s grand-touring coupe: long bonnet, glasshouse with a white roof, chrome everywhere. */
  classic(b, c) {
    b.add(profile([[-2.2, 0.34], [2.18, 0.34], [2.26, 0.72], [1.2, 0.9], [-1.2, 0.92], [-2.24, 0.82]], 2.08, 0.32, 0.1), c);
    b.add(rb(1.68, 0.6, 1.95, 0.2), INK.glass, { y: 1.2, z: -0.35 });
    b.add(rb(1.72, 0.13, 1.5, 0.06), '#f3efe6', { y: 1.52, z: -0.42 });
    b.add(rb(0.8, 0.1, 1.2, 0.05), c, { y: 1.0, z: 1.3 });
    b.add(rb(0.9, 0.3, 0.06, 0.04), INK.chrome, { y: 0.6, z: 2.27 });
    b.add(rb(0.8, 0.24, 0.08, 0.04), INK.trim, { y: 0.6, z: 2.3 });
    for (const z of [2.28, -2.3]) b.add(rb(2.06, 0.14, 0.16, 0.06), INK.chrome, { y: 0.45, z });
    for (const s of sides) {
      b.add(box(0.1, 0.52, 0.12), c, { x: s * 0.82, y: 1.2, z: 0.5, rx: -0.45 });
      b.add(box(0.1, 0.52, 0.14), c, { x: s * 0.82, y: 1.2, z: -1.2, rx: 0.5 });
      b.add(cylZ(0.19, 0.1), INK.chrome, { x: s * 0.7, y: 0.74, z: 2.2 });
      b.add(cylZ(0.15, 0.1), INK.head, { x: s * 0.7, y: 0.74, z: 2.24 });
      b.add(box(0.03, 0.04, 3.4), INK.chrome, { x: s * 1.05, y: 0.74 });
      b.add(rb(0.35, 0.12, 0.05, 0.03), INK.tail, { x: s * 0.68, y: 0.72, z: -2.3 });
      b.add(rb(0.12, 0.1, 0.16, 0.04), INK.chrome, { x: s * 0.98, y: 1.04, z: 0.62 });
    }
    b.add(cylZ(0.08, 0.25), INK.chrome, { x: 0.55, y: 0.36, z: -2.25 });
    return {
      front: { r: 0.45, w: 0.38, x: 0.98, z: 1.42, hub: '#e6e8ec', hubR: 0.3 },
      rear: { r: 0.45, w: 0.38, x: 0.98, z: -1.42, hub: '#e6e8ec', hubR: 0.3 },
      exhaust: [[0.55, 0.36]],
      exhaustZ: -2.37,
    };
  },

  /** 1930s hot-rod coupe: chopped roof, upright chrome grille, separate fenders, whitewalls. */
  hotrod(b, c) {
    b.add(box(0.9, 0.14, 4.0), INK.trim, { y: 0.42 });
    b.add(rb(1.0, 0.56, 1.45, 0.16), c, { y: 0.98, z: 1.25 });
    b.add(rb(0.98, 0.9, 0.18, 0.3), INK.chrome, { y: 1.0, z: 2.0 });
    b.add(rb(0.74, 0.66, 0.06, 0.2), INK.trim, { y: 1.0, z: 2.08 });
    for (let k = -2; k <= 2; k++) b.add(box(0.04, 0.6, 0.04), INK.chrome, { x: k * 0.13, y: 1.0, z: 2.12 });
    b.add(rb(1.52, 0.8, 2.2, 0.22), c, { y: 0.98, z: -0.85 });
    b.add(rb(1.36, 0.46, 1.35, 0.12), INK.glass, { y: 1.58, z: -0.55 });
    b.add(rb(1.46, 0.16, 1.45, 0.1), c, { y: 1.86, z: -0.6 });
    b.add(rb(1.44, 0.5, 0.3, 0.1), c, { y: 1.58, z: -1.25 });
    b.add(rb(0.7, 0.2, 0.04, 0.03), INK.glass, { y: 1.62, z: -1.41 });
    b.add(rb(1.7, 0.1, 0.1, 0.04), INK.chrome, { y: 0.44, z: 2.25 });
    b.add(rb(1.6, 0.1, 0.1, 0.04), INK.chrome, { y: 0.5, z: -2.05 });
    for (const s of sides) {
      b.add(fender(1.5, 0.42, 0.5, 0.62, -0.2, Math.PI + 0.05, 0.42), c, { x: s * 0.98 });
      b.add(fender(-1.3, 0.54, 0.6, 0.74, 0, Math.PI, 0.52), c, { x: s * 0.98 });
      b.add(box(0.4, 0.07, 1.46), INK.trim, { x: s * 0.98, y: 0.42, z: 0.16 });
      b.add(box(0.1, 0.46, 0.1), c, { x: s * 0.69, y: 1.58, z: 0.12, rx: -0.15 });
      b.add(box(0.1, 0.46, 0.1), c, { x: s * 0.7, y: 1.58, z: -0.55 });
      b.add(box(0.05, 0.3, 0.05), INK.chrome, { x: s * 0.68, y: 1.08, z: 1.85 });
      b.add(ball(), INK.chrome, { x: s * 0.68, y: 1.28, z: 1.85, sx: 0.38, sy: 0.38, sz: 0.38 });
      b.add(cylZ(0.14, 0.06), INK.head, { x: s * 0.68, y: 1.28, z: 2.0 });
      for (let k = 0; k < 4; k++) b.add(box(0.03, 0.3, 0.06), INK.trim, { x: s * 0.505, y: 0.98, z: 0.85 + k * 0.18 });
      b.add(cylZ(0.09, 0.06), INK.tail, { x: s * 0.98, y: 1.08, z: -1.86 });
      b.add(cylZ(0.08, 0.3), INK.chrome, { x: s * 0.45, y: 0.4, z: -2.05 });
    }
    return {
      front: { r: 0.42, w: 0.34, x: 0.98, z: 1.5, hub: INK.chrome, hubR: 0.2, wall: '#f7f4ec' },
      rear: { r: 0.54, w: 0.46, x: 0.98, z: -1.3, hub: INK.chrome, hubR: 0.26, wall: '#f7f4ec' },
      exhaust: [[-0.45, 0.4], [0.45, 0.4]],
      exhaustZ: -2.18,
    };
  },

  /** Boxy 80s rally hatch: flared arches, spotlight pod, roof spoiler and a door roundel. */
  rally(b, c) {
    b.add(rb(2.02, 0.72, 4.1, 0.26), c, { y: 0.74 });
    b.add(rb(1.78, 0.72, 2.5, 0.2), INK.glass, { y: 1.38, z: -0.6 });
    b.add(rb(1.82, 0.14, 2.3, 0.07), c, { y: 1.76, z: -0.65 });
    b.add(rb(1.84, 0.08, 0.45, 0.03), INK.trim, { y: 1.82, z: -1.85, rx: 0.15 });
    b.add(rb(0.4, 0.14, 0.5, 0.06), INK.trim, { y: 1.88, z: -0.1 });
    b.add(rb(1.2, 0.18, 0.05, 0.03), INK.trim, { y: 0.58, z: 2.06 });
    b.add(box(1.7, 0.05, 0.06), INK.trim, { y: 0.84, z: 2.06 });
    for (const x of [-0.66, -0.22, 0.22, 0.66]) {
      b.add(cylZ(0.17, 0.12), INK.trim, { x, y: 0.84, z: 2.1 });
      b.add(cylZ(0.13, 0.06), '#fff2b0', { x, y: 0.84, z: 2.16 });
    }
    for (const z of [2.07, -2.07]) b.add(rb(2.04, 0.16, 0.14, 0.05), INK.trim, { y: 0.4, z });
    for (const s of sides) {
      for (const z of [1.38, -1.38]) b.add(rb(0.22, 0.42, 1.25, 0.1), c, { x: s * 1.03, y: 0.8, z });
      b.add(box(0.1, 0.72, 0.12), c, { x: s * 0.87, y: 1.38, z: 0.6 });
      b.add(box(0.1, 0.72, 0.14), c, { x: s * 0.87, y: 1.38, z: -0.4 });
      b.add(box(0.03, 0.14, 1.3), INK.white, { x: s * 1.015, y: 0.6, z: -0.1 });
      b.add(cylX(0.3, 0.03), INK.white, { x: s * 1.02, y: 0.86, z: -0.15 });
      b.add(box(0.02, 0.26, 0.07), INK.trim, { x: s * 1.04, y: 0.86, z: -0.15 });
      b.add(box(0.36, 0.3, 0.04), INK.trim, { x: s * 1.0, y: 0.28, z: -1.95 });
      b.add(rb(0.3, 0.16, 0.05, 0.03), INK.tail, { x: s * 0.72, y: 0.9, z: -2.06 });
    }
    b.add(cylZ(0.09, 0.25), INK.chrome, { x: -0.6, y: 0.36, z: -2.08 });
    return {
      front: { r: 0.46, w: 0.44, x: 1.0, z: 1.38, hub: '#f3efe6' },
      rear: { r: 0.46, w: 0.44, x: 1.0, z: -1.38, hub: '#f3efe6' },
      exhaust: [[-0.6, 0.36]],
      exhaustZ: -2.2,
    };
  },

  /** Fastback muscle car: long hood with a scoop, twin racing stripes, ducktail. */
  muscle(b, c) {
    const stripe = '#23426e';
    b.add(profile([[-2.22, 0.34], [2.22, 0.34], [2.3, 0.74], [1.4, 0.9], [0.5, 0.94], [-1.6, 0.96], [-2.28, 0.98]], 2.16, 0.22, 0.09), c);
    b.add(profile([[0.55, 0.9], [-0.05, 1.45], [-0.55, 1.52], [-2.0, 0.98], [-2.0, 0.9]], 1.76, 0.2, 0.06), INK.glass);
    b.add(rb(1.64, 0.1, 0.95, 0.05), c, { y: 1.53, z: -0.55 });
    b.add(rb(0.55, 0.2, 0.6, 0.08), c, { y: 1.07, z: 1.05 });
    b.add(rb(0.4, 0.1, 0.05, 0.03), INK.trim, { y: 1.1, z: 1.36 });
    b.add(rb(1.7, 0.28, 0.06, 0.04), INK.trim, { y: 0.6, z: 2.36 });
    for (const z of [2.38, -2.37]) b.add(rb(2.1, 0.12, 0.14, 0.05), INK.chrome, { y: 0.4, z });
    for (const s of sides) {
      b.add(profile([[-0.6, 1.5], [-2.05, 0.98], [-2.05, 0.9], [-1.1, 0.9]], 0.2, 0.1, 0.05), c, { x: s * 0.8 });
      b.add(rb(0.22, 0.04, 0.9, 0.02), stripe, { x: s * 0.2, y: 1.03, z: 0.55 });
      b.add(rb(0.22, 0.04, 0.95, 0.02), stripe, { x: s * 0.2, y: 0.93, z: 1.85, rx: 0.18 });
      b.add(rb(0.22, 0.03, 0.9, 0.02), stripe, { x: s * 0.2, y: 1.59, z: -0.55 });
      b.add(rb(0.22, 0.04, 0.35, 0.02), stripe, { x: s * 0.2, y: 1.08, z: -2.1 });
      b.add(cylZ(0.13, 0.06), INK.head, { x: s * 0.72, y: 0.62, z: 2.39 });
      b.add(rb(0.55, 0.16, 0.05, 0.03), INK.tail, { x: s * 0.5, y: 0.75, z: -2.36 });
      b.add(cylZ(0.1, 0.25), INK.chrome, { x: s * 0.6, y: 0.36, z: -2.34 });
      b.add(rb(0.04, 0.18, 0.35, 0.02), INK.trim, { x: s * 1.08, y: 0.72, z: -0.9 });
    }
    return {
      front: { r: 0.46, w: 0.42, x: 1.0, z: 1.45, hub: INK.chrome },
      rear: { r: 0.5, w: 0.54, x: 1.0, z: -1.38, hub: INK.chrome },
      exhaust: [[-0.6, 0.36], [0.6, 0.36]],
      exhaustZ: -2.46,
    };
  },

  /** Round city micro car: bubble glasshouse, white roof cap, big lamp "eyes". */
  bubble(b, c) {
    b.add(profile([[-2.0, 0.3], [2.0, 0.3], [2.12, 0.72], [1.4, 0.98], [-1.6, 1.0], [-2.08, 0.78]], 2.0, 0.45, 0.14), c);
    b.add(ball(), INK.glass, { y: 1.02, z: -0.2, sx: 1.76, sy: 1.16, sz: 2.6 });
    b.add(ball(), '#fbfaf6', { y: 1.56, z: -0.3, sx: 1.36, sy: 0.3, sz: 1.8 });
    for (const s of sides) b.add(box(0.08, 0.42, 0.12), c, { x: s * 0.8, y: 1.3, z: 0.62, rx: -0.5 });
    for (const z of [2.2, -2.18]) b.add(rb(1.9, 0.12, 0.14, 0.06), INK.chrome, { y: 0.42, z });
    b.add(box(0.8, 0.05, 0.04), INK.chrome, { y: 0.62, z: 2.15 });
    for (let k = 0; k < 3; k++) b.add(box(0.7, 0.035, 0.05), INK.trim, { y: 0.55 + k * 0.07, z: -2.17 });
    for (const s of sides) {
      b.add(cylZ(0.22, 0.1), INK.chrome, { x: s * 0.62, y: 0.86, z: 2.0 });
      b.add(cylZ(0.17, 0.08), INK.head, { x: s * 0.62, y: 0.86, z: 2.05 });
      b.add(cylZ(0.1, 0.06), INK.tail, { x: s * 0.72, y: 0.75, z: -2.14 });
      b.add(box(0.03, 0.08, 3.0), INK.white, { x: s * 1.01, y: 0.62 });
      b.add(ball(), c, { x: s * 0.95, y: 1.08, z: 0.7, sx: 0.18, sy: 0.14, sz: 0.18 });
    }
    b.add(cylZ(0.07, 0.2), INK.chrome, { x: 0.5, y: 0.34, z: -2.12 });
    return {
      front: { r: 0.4, w: 0.36, x: 0.95, z: 1.3, hub: '#fbfaf6' },
      rear: { r: 0.4, w: 0.36, x: 0.95, z: -1.3, hub: '#fbfaf6' },
      exhaust: [[0.5, 0.34]],
      exhaustZ: -2.22,
    };
  },
};

let shadowTex: THREE.Texture | null = null;

const stencilWrite = <T extends THREE.Material>(m: T) => {
  m.stencilWrite = true;
  m.stencilRef = 1;
  m.stencilFunc = THREE.AlwaysStencilFunc;
  m.stencilZPass = THREE.ReplaceStencilOp;
  return m;
};

// one shared material per part type: colours are baked into vertices
const bodyMat = stencilWrite(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.16 }));
const wheelMat = stencilWrite(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 }));

const wheelCache = new Map<string, THREE.BufferGeometry>();
function wheelGeometry(s: WheelSpec) {
  const key = `${s.r},${s.w},${s.hub},${s.hubR},${s.wall}`;
  let g = wheelCache.get(key);
  if (g) return g;
  const b = new GeoBuilder();
  const cyl = (r: number, w: number) => new THREE.CylinderGeometry(r, r, w, 18).rotateZ(Math.PI / 2);
  b.add(cyl(s.r, s.w), INK.tire);
  if (s.wall) b.add(cyl(s.r * 0.78, s.w + 0.02), s.wall);
  b.add(cyl(s.hubR ?? s.r * 0.5, s.w + 0.04), s.hub);
  b.add(cyl((s.hubR ?? s.r * 0.5) * 0.35, s.w + 0.06), INK.trim);
  g = b.build();
  wheelCache.set(key, g);
  return g;
}

const specCache = new Map<number, CarSpec>();
function carSpec(car: number): CarSpec {
  let spec = specCache.get(car);
  if (spec) return spec;
  const def = CARS[car] ?? CARS[0];
  const b = new GeoBuilder();
  const rest = MODELS[def.kind](b, def.hex);
  spec = { body: b.build(), ...rest };
  specCache.set(car, spec);
  return spec;
}

const flameCache = new Map<string, THREE.BufferGeometry>();
function flameGeometry(ex: [number, number][]) {
  const key = ex.join(';');
  let g = flameCache.get(key);
  if (g) return g;
  const m = new GeoBuilder();
  for (const [x, y] of ex) m.add(geo.flame, '#ffffff', { x, y, sx: ex.length === 1 ? 1.3 : 1, sy: ex.length === 1 ? 1.3 : 1 });
  g = m.build();
  flameCache.set(key, g);
  return g;
}

export interface CarVisualInput {
  speed: number; // forward speed (u/s)
  accel: number; // forward acceleration (u/s²)
  yawRate: number;
  steer: number;
  drift: number;
  boost: boolean;
  grade: number;
}

export class CarModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  private wheels: THREE.Object3D[] = [];
  private wheelR: number[] = [];
  private pivots: THREE.Object3D[] = [];
  private flames: THREE.Mesh;
  private flameMat: THREE.MeshBasicMaterial;
  readonly shadow: THREE.Mesh;
  readonly silhouette: THREE.Mesh;
  private pitch = 0;
  private roll = 0;
  private pitchV = 0;
  private rollV = 0;
  private t = Math.random() * 10;
  private spin = 0;
  hop = 0; // extra lift used for pick-up-and-place animation

  readonly colorHex: string;

  constructor(readonly car: number) {
    this.colorHex = (CARS[car] ?? CARS[0]).hex;
    const spec = carSpec(car);
    const body = new THREE.Mesh(spec.body, bodyMat);
    this.body.add(body);

    this.flameMat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.flames = new THREE.Mesh(flameGeometry(spec.exhaust), this.flameMat);
    this.flames.position.z = spec.exhaustZ; // scale pivot at the exhaust tips
    this.body.add(this.flames);

    // wheels (outside the sprung body)
    for (const w of [spec.front, spec.rear]) {
      const geom = wheelGeometry(w);
      for (const s of sides) {
        const pivot = new THREE.Group();
        pivot.position.set(s * w.x, w.r, w.z);
        const wheel = new THREE.Mesh(geom, wheelMat);
        pivot.add(wheel);
        this.root.add(pivot);
        this.wheels.push(wheel);
        this.wheelR.push(w.r);
        if (w === spec.front) this.pivots.push(pivot);
      }
    }
    this.root.add(this.body);

    shadowTex ??= radialTexture('rgba(20,30,45,0.6)', 'rgba(20,30,45,0)');
    this.shadow = new THREE.Mesh(
      geo.shadow,
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
    );
    this.shadow.position.y = 0.06;
    this.shadow.renderOrder = 1;
    this.root.add(this.shadow);

    // x-ray silhouette where the car is hidden (tunnel, trees)
    const sil = new THREE.MeshBasicMaterial({
      color: this.colorHex, transparent: true, opacity: 0.55, depthWrite: false, depthFunc: THREE.GreaterDepth,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
    });
    this.silhouette = new THREE.Mesh(geo.silhouette, sil);
    this.silhouette.position.y = 1.0;
    this.silhouette.renderOrder = 20;
    this.root.add(this.silhouette);
  }

  /** Visual-only suspension, wheel spin, steering and boost flame. */
  animate(dt: number, v: CarVisualInput) {
    this.t += dt;
    const targetPitch = clamp(-v.accel * 0.0045 + v.grade * 0.35, -0.12, 0.12);
    const lat = v.speed * v.yawRate;
    const targetRoll = clamp(lat * 0.0042 + v.drift * Math.sign(lat) * 0.02, -0.13, 0.13);
    // damped spring, sub-stepped so large frame times stay stable
    const k = 60, c = 9;
    const steps = Math.min(20, Math.ceil(dt / (1 / 90)));
    const h = dt / Math.max(1, steps);
    for (let i = 0; i < steps; i++) {
      this.pitchV += ((targetPitch - this.pitch) * k - this.pitchV * c) * h;
      this.rollV += ((targetRoll - this.roll) * k - this.rollV * c) * h;
      this.pitch += this.pitchV * h;
      this.roll += this.rollV * h;
    }
    const idle = Math.sin(this.t * 17) * 0.008 + Math.sin(this.t * 3.1) * 0.012 * clamp(Math.abs(v.speed) / 20, 0.3, 1);
    this.body.rotation.set(this.pitch, 0, this.roll);
    this.body.position.y = idle + this.hop;
    this.spin += v.speed * dt; // distance rolled; each wheel turns by its own radius
    this.wheels.forEach((w, i) => (w.rotation.x = this.spin / this.wheelR[i]));
    for (const p of this.pivots) p.rotation.y = damp(p.rotation.y, -v.steer * 0.42, 14, dt);
    this.flameMat.opacity = damp(this.flameMat.opacity, v.boost ? 0.95 : 0, 10, dt);
    this.flames.visible = this.flameMat.opacity > 0.02;
    this.flames.scale.set(1, 1, (0.8 + Math.sin(this.t * 40) * 0.2) * (0.6 + this.flameMat.opacity));
    this.shadow.position.y = 0.06 - this.hop;
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.85 / (1 + this.hop * 0.25);
  }

  dispose() {
    (this.shadow.material as THREE.Material).dispose();
    (this.silhouette.material as THREE.Material).dispose();
    this.flameMat.dispose();
  }
}
