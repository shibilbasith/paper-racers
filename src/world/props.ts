/**
 * Static diorama dressing: buildings, landmarks, beach, docks and forests.
 * Most geometry is merged into the shared static builder; animated parts are
 * returned as handles for the ambient animator.
 */
import * as THREE from 'three';
import { pick, range, rng, type Rng } from '../shared/math';
import type { MapDef } from '../shared/maps';
import { SHOULDER, type Track } from '../shared/track';
import { GeoBuilder, type Place, placeMatrix, prim, sweepGeometry } from './builder';
import type { Ground } from './ground';
import type { Decor } from './decor';
import { signTexture, waterfallTexture } from './textures';

export const PAL = {
  cream: '#f6eedf',
  white: '#f8f6f1',
  stone: '#e3d9c8',
  plinth: '#d6cbb8',
  glass: '#7ea5cf',
  glassLight: '#b7d3ec',
  frame: '#ffffff',
  door: '#8b6a52',
  roofs: ['#ef7d62', '#f19a55', '#e2674f', '#6f8fb3', '#e98a73'],
  walls: ['#f6eedf', '#fbe6c8', '#f2d7cf', '#e6eef2', '#fff4dc'],
  apts: ['#f5ecdc', '#c9e6d4', '#f3cabd', '#c3dbf0', '#f6de9f', '#e8e2f3', '#fbd9a8'],
  yellow: '#f4c236',
  red: '#e8544a',
  navy: '#23426e',
  blue: '#3f86e0',
  grey: '#c9c7c2',
  dark: '#3d4350',
  wood: '#c9a27a',
  woodDark: '#9b7653',
  sand: '#ecd6a4',
};

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const ONE = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** Local frame for composing objects from primitives. */
export class Local {
  constructor(public b: GeoBuilder, public m: THREE.Matrix4) {}
  static at(b: GeoBuilder, x: number, y: number, z: number, ry = 0) {
    return new Local(b, new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromAxisAngle(UP, ry), ONE));
  }
  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, p: Place = {}) {
    this.b.add(geo, color, this.m.clone().multiply(placeMatrix(p)));
    return this;
  }
  box(c: THREE.ColorRepresentation, p: Place) {
    return this.add(prim.box(), c, p);
  }
  rbox(c: THREE.ColorRepresentation, p: Place, r = 0.12) {
    return this.add(prim.rbox(r), c, p);
  }
  cyl(c: THREE.ColorRepresentation, p: Place, seg = 12) {
    return this.add(prim.cyl(seg), c, p);
  }
  cone(c: THREE.ColorRepresentation, p: Place, seg = 12) {
    return this.add(prim.cone(seg), c, p);
  }
  sphere(c: THREE.ColorRepresentation, p: Place) {
    return this.add(prim.sphere(), c, p);
  }
  child(p: Place) {
    return new Local(this.b, this.m.clone().multiply(placeMatrix(p)));
  }
}

function roofGeo(w: number, d: number, h: number, over = 0.35) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 - over, 0);
  s.lineTo(w / 2 + over, 0);
  s.lineTo(0, h);
  s.lineTo(-w / 2 - over, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: d + over * 2, bevelEnabled: false });
  g.translate(0, 0, -(d / 2 + over));
  return g;
}

/** Windows on the four faces of a w×d block, `rows` floors starting at y0. */
function windows(L: Local, w: number, d: number, rows: number, y0: number, floorH: number, r: Rng, glass = PAL.glass) {
  const faces: [number, number, number, number][] = [
    [0, d / 2, w, 0], [0, -d / 2, w, Math.PI], [w / 2, 0, d, Math.PI / 2], [-w / 2, 0, d, -Math.PI / 2],
  ];
  for (const [fx, fz, len, rot] of faces) {
    const cols = Math.max(1, Math.floor((len - 0.6) / 1.7));
    const spacing = len / cols;
    for (let row = 0; row < rows; row++)
      for (let c = 0; c < cols; c++) {
        const off = -len / 2 + spacing * (c + 0.5);
        const lx = fx + (rot === Math.PI / 2 || rot === -Math.PI / 2 ? 0 : off);
        const lz = fz + (rot === Math.PI / 2 || rot === -Math.PI / 2 ? off : 0);
        const y = y0 + row * floorH + floorH * 0.5;
        const F = L.child({ x: lx, y, z: lz, ry: rot });
        F.add(prim.plane(), PAL.frame, { z: 0.03, sx: 0.95, sy: 1.15 });
        F.add(prim.plane(), r() < 0.15 ? PAL.glassLight : glass, { z: 0.05, sx: 0.72, sy: 0.92 });
      }
  }
}

export interface PropHandles {
  group: THREE.Group;
  turbines: THREE.Object3D[];
  craneTop: THREE.Object3D | null;
  excavatorArm: THREE.Object3D | null;
  windmillSails: THREE.Object3D | null;
  lighthouseBeam: THREE.Object3D | null;
  blinkers: THREE.Mesh[];
  fountainJets: THREE.Object3D[];
  serviceRoad: THREE.CatmullRomCurve3 | null;
  flags: THREE.Object3D[];
  waterfalls: { tex: THREE.Texture; foam: THREE.Vector3 }[];
}

export function buildProps(tr: Track, map: MapDef, D: Decor, ground: Ground, stat: GeoBuilder, worldMat: THREE.Material, seed = 7): PropHandles {
  const naturalHeight = map.naturalHeight;
  const r = rng(seed);
  const group = new THREE.Group();
  group.name = 'props';
  const gy = (x: number, z: number) => ground.height(x, z);
  const hwWall = tr.hw + SHOULDER;

  // ---- occupancy grid so trees don't grow through buildings
  const OCC = 2;
  const occ = new Set<number>();
  const key = (i: number, j: number) => i * 10007 + j;
  const reserve = (x: number, z: number, rad: number) => {
    for (let i = Math.floor((x - rad) / OCC); i <= Math.floor((x + rad) / OCC); i++)
      for (let j = Math.floor((z - rad) / OCC); j <= Math.floor((z + rad) / OCC); j++) occ.add(key(i, j));
  };
  const isFree = (x: number, z: number) => !occ.has(key(Math.floor(x / OCC), Math.floor(z / OCC)));
  const roadClear = (x: number, z: number, pad: number) => ground.distToRoad(x, z) > hwWall + pad;

  /** Base height for a footprint: sits on the highest corner, with a plinth down to the lowest. */
  const footing = (x: number, z: number, w: number, d: number, ry: number) => {
    let lo = Infinity, hi = -Infinity;
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
      const lx = (a * w) / 2, lz = (b * d) / 2;
      const h = gy(x + lx * c + lz * s, z - lx * s + lz * c);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return { y: hi, lo };
  };

  const blinkers: THREE.Mesh[] = [];
  const blinkMat = () => new THREE.MeshBasicMaterial({ color: '#ff4a3d' });
  const addBlinker = (parent: THREE.Object3D, x: number, y: number, z: number, rad = 0.28) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(rad, 10, 8), blinkMat());
    m.position.set(x, y, z);
    m.userData.phase = r() * 6;
    parent.add(m);
    blinkers.push(m);
    return m;
  };

  // ------------------------------------------------------------------ builders
  const house = (x: number, z: number, ry: number, w = range(r, 3.6, 5), d = range(r, 4, 5.6), floors = r() < 0.3 ? 2 : 1) => {
    const h = floors * 2.4 + 0.3;
    const f = footing(x, z, w, d, ry);
    const L = Local.at(stat, x, f.y, z, ry);
    const wall = pick(r, PAL.walls), roof = pick(r, PAL.roofs);
    L.box(PAL.plinth, { y: (f.lo - f.y) / 2 - 0.1, sx: w + 0.4, sy: f.y - f.lo + 0.6, sz: d + 0.4 });
    L.rbox(wall, { y: h / 2, sx: w, sy: h, sz: d }, 0.14);
    L.add(roofGeo(w, d, Math.min(2.4, w * 0.5)), roof, { y: h - 0.05 });
    L.box(PAL.door, { y: 0.85, z: d / 2 + 0.03, sx: 0.9, sy: 1.7, sz: 0.1 });
    if (r() < 0.7) L.box(pick(r, ['#c86a55', '#b9b2a7', '#a88a73']), { x: w * 0.22, y: h + 1.2, z: -d * 0.2, sx: 0.55, sy: 1.6, sz: 0.55 });
    // a couple of windows on the long faces
    for (const s of [-1, 1])
      for (let fl = 0; fl < floors; fl++) {
        const F = L.child({ y: 1.4 + fl * 2.4, ry: s > 0 ? Math.PI / 2 : -Math.PI / 2, x: (s * w) / 2 });
        for (const o of [-d * 0.22, d * 0.22]) {
          F.add(prim.plane(), PAL.frame, { x: o, z: 0.03, sx: 0.95, sy: 1.05 });
          F.add(prim.plane(), PAL.glass, { x: o, z: 0.05, sx: 0.7, sy: 0.8 });
        }
      }
    if (floors === 1) {
      const F = L.child({ y: 1.4, z: d / 2 });
      for (const o of [-w * 0.3, w * 0.3]) {
        F.add(prim.plane(), PAL.frame, { x: o, z: 0.03, sx: 0.9, sy: 0.95 });
        F.add(prim.plane(), PAL.glass, { x: o, z: 0.05, sx: 0.66, sy: 0.72 });
      }
    }
    reserve(x, z, Math.max(w, d) * 0.75);
  };

  const apartment = (x: number, z: number, ry: number, w: number, d: number, floors: number, color = pick(r, PAL.apts)) => {
    const fh = 2.3;
    const h = floors * fh + 0.8;
    const f = footing(x, z, w, d, ry);
    const L = Local.at(stat, x, f.y, z, ry);
    L.box(PAL.plinth, { y: (f.lo - f.y) / 2 - 0.1, sx: w + 0.5, sy: f.y - f.lo + 0.6, sz: d + 0.5 });
    L.rbox(color, { y: h / 2, sx: w, sy: h, sz: d }, 0.2);
    L.rbox(PAL.white, { y: h + 0.15, sx: w + 0.25, sy: 0.4, sz: d + 0.25 }, 0.12);
    // ground floor band
    L.rbox(PAL.white, { y: 1.5, sx: w + 0.12, sy: 0.25, sz: d + 0.12 }, 0.08);
    windows(L, w, d, floors, 0.4, fh, r);
    L.box(PAL.door, { y: 0.9, z: d / 2 + 0.05, sx: 1.4, sy: 1.8, sz: 0.1 });
    // rooftop clutter
    L.rbox(PAL.grey, { x: w * 0.2, y: h + 0.8, z: -d * 0.15, sx: 1.8, sy: 1.2, sz: 1.4 }, 0.1);
    if (r() < 0.6) L.cyl('#dfe3e6', { x: -w * 0.22, y: h + 1.1, z: d * 0.15, sx: 1.2, sy: 1.6, sz: 1.2 });
    if (r() < 0.5) L.box('#9fb4c8', { x: -w * 0.15, y: h + 0.55, z: -d * 0.25, sx: 1.2, sy: 0.5, sz: 0.8 });
    reserve(x, z, Math.max(w, d) * 0.8);
  };

  const shop = (x: number, z: number, ry: number, w = 5, d = 4.5) => {
    const f = footing(x, z, w, d, ry);
    const L = Local.at(stat, x, f.y, z, ry);
    const h = 3.2;
    L.box(PAL.plinth, { y: (f.lo - f.y) / 2 - 0.1, sx: w + 0.4, sy: f.y - f.lo + 0.6, sz: d + 0.4 });
    L.rbox(pick(r, PAL.walls), { y: h / 2, sx: w, sy: h, sz: d }, 0.14);
    L.rbox(PAL.white, { y: h + 0.15, sx: w + 0.2, sy: 0.35, sz: d + 0.2 }, 0.1);
    L.box(PAL.glassLight, { y: 1.3, z: d / 2 + 0.04, sx: w * 0.75, sy: 1.6, sz: 0.08 });
    const [a, b] = pick(r, [[PAL.red, PAL.white], [PAL.blue, PAL.white], ['#58b86a', PAL.white], [PAL.yellow, PAL.white]]);
    const stripes = 7;
    for (let k = 0; k < stripes; k++)
      L.box(k % 2 ? a : b, { x: -w / 2 + (w / stripes) * (k + 0.5), y: 2.55, z: d / 2 + 0.55, rx: 0.45, sx: w / stripes + 0.01, sy: 0.08, sz: 1.3 });
    reserve(x, z, Math.max(w, d) * 0.8);
  };

  const tree = { list: [] as { x: number; z: number; y: number; s: number; type: number; c: number }[] };
  const addTree = (x: number, z: number, type: number, s = range(r, 0.8, 1.25)) => {
    tree.list.push({ x, z, y: gy(x, z), s, type, c: r() });
  };

  // ------------------------------------------------------------------ PIT STOP
  if (D.pitStop) {
    const { x, z, ry } = D.pitStop;
    const f = footing(x, z, 18, 12, ry);
    const L = Local.at(stat, x, f.y, z, ry);
    L.rbox('#e7e3da', { y: 0.05, z: 1.2, sx: 20, sy: 0.3, sz: 12 }, 0.1);
    L.rbox(PAL.white, { y: 2.4, z: -2.5, sx: 15, sy: 4.8, sz: 6 }, 0.2);
    L.rbox(PAL.blue, { y: 5.0, z: -2.5, sx: 15.3, sy: 0.6, sz: 6.3 }, 0.12);
    for (let k = -1; k <= 1; k++) {
      L.box('#3b4250', { x: k * 4.3, y: 1.7, z: 0.52, sx: 3.4, sy: 3.2, sz: 0.1 });
      L.box('#566072', { x: k * 4.3, y: 1.7, z: 0.56, sx: 3.2, sy: 0.08, sz: 0.06 });
    }
    // canopy
    L.rbox(PAL.white, { y: 5.4, z: 4.4, sx: 16, sy: 0.55, sz: 6.4 }, 0.15);
    L.rbox('#f28c38', { y: 5.05, z: 4.4, sx: 16.2, sy: 0.25, sz: 6.6 }, 0.08);
    for (const px of [-7, 7]) for (const pz of [2, 6.8]) L.cyl('#dcdad4', { x: px, y: 2.6, z: pz, sx: 0.4, sy: 5.2, sz: 0.4 }, 8);
    for (const px of [-3, 3]) {
      L.rbox(PAL.red, { x: px, y: 0.9, z: 4.4, sx: 0.9, sy: 1.6, sz: 0.7 }, 0.12);
      L.rbox(PAL.white, { x: px, y: 1.3, z: 4.8, sx: 0.6, sy: 0.4, sz: 0.1 }, 0.05);
    }
    for (const [tx, tz] of [[-9.5, -1], [-9.5, 1.2], [9.6, 0]])
      for (let t = 0; t < 3; t++) L.cyl(t === 1 ? PAL.white : '#2d3036', { x: tx, y: 0.3 + t * 0.42, z: tz, sx: 1.1, sy: 0.4, sz: 1.1 }, 12);
    const signFrame = new THREE.Group();
    signFrame.position.set(x, f.y, z);
    signFrame.rotation.y = ry;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.5), new THREE.MeshStandardMaterial({ map: signTexture('PIT STOP', '#3f86e0', '#ffffff', 768, 128, 88), roughness: 0.6 }));
    sign.position.set(0, 6.35, 7.62);
    const signBack = new THREE.Mesh(new THREE.BoxGeometry(9.3, 1.7, 0.2), new THREE.MeshStandardMaterial({ color: PAL.white }));
    signBack.position.set(0, 6.35, 7.5);
    signBack.castShadow = true;
    signFrame.add(sign, signBack);
    group.add(signFrame);
    reserve(x, z + 1, 10);
  }

  // ------------------------------------------------------------------ CITY blocks
  const cityRot = -0.3;
  const city = (z0: { x0: number; x1: number; z0: number; z1: number }, cellW: number, cellD: number) => {
    for (let x = z0.x0 + cellW / 2; x < z0.x1; x += cellW)
      for (let z = z0.z0 + cellD / 2; z < z0.z1; z += cellD) {
        const jx = x + range(r, -1, 1), jz = z + range(r, -1, 1);
        if (!roadClear(jx, jz, 5) || !isFree(jx, jz)) continue;
        const roll = r();
        if (roll < 0.55) apartment(jx, jz, cityRot, range(r, 5.5, 7.5), range(r, 5.5, 7), 2 + Math.floor(r() * 4));
        else if (roll < 0.8) shop(jx, jz, cityRot);
        else house(jx, jz, cityRot + (r() < 0.5 ? 0 : Math.PI / 2));
      }
  };
  for (const c of D.cities) city(c, 11, 10.5);
  for (const [x, z, fl] of D.apartments) if (roadClear(x, z, 4) && isFree(x, z)) apartment(x, z, cityRot, 6.5, 6, fl);

  // ------------------------------------------------------------------ VILLAGE
  for (const v of D.villages) {
    for (let k = 0; k < 16; k++) {
      const x = range(r, v.x0, v.x1), z = range(r, v.z0, v.z1);
      if (!roadClear(x, z, 3) || !isFree(x, z)) continue;
      house(x, z, range(r, -0.9, 0.5));
    }
    // church-ish tower
    const cx = (v.x0 + v.x1) / 2 + 2, cz = (v.z0 + v.z1) / 2;
    if (isFree(cx, cz)) {
      const f = footing(cx, cz, 5, 8, -0.3);
      const L = Local.at(stat, cx, f.y, cz, -0.3);
      L.rbox(PAL.cream, { y: 2.2, sx: 5, sy: 4.4, sz: 8 }, 0.15);
      L.add(roofGeo(5, 8, 2.6), '#d8664f', { y: 4.35 });
      L.rbox(PAL.cream, { y: 4.5, z: 4.5, sx: 2.6, sy: 9, sz: 2.6 }, 0.15);
      L.cone('#d8664f', { y: 10.4, z: 4.5, sx: 3.2, sy: 3, sz: 3.2, ry: Math.PI / 4 }, 4);
      reserve(cx, cz, 6);
    }
  }

  // ------------------------------------------------------------------ FARM + fields fences
  if (D.farm) {
    const { x, z, ry } = D.farm;
    const f = footing(x, z, 7, 5, ry);
    const L = Local.at(stat, x, f.y, z, ry);
    L.rbox('#d9574b', { y: 2, sx: 7, sy: 4, sz: 5 }, 0.15);
    L.add(roofGeo(7, 5, 2.4, 0.3), '#5b6475', { y: 3.95, ry: Math.PI / 2 });
    L.box(PAL.white, { y: 1.5, z: 2.53, sx: 2.4, sy: 3, sz: 0.08 });
    L.cyl('#e9e4d8', { x: 5.5, y: 3.5, sx: 2.6, sy: 7, sz: 2.6 }, 16);
    L.sphere('#b8c3cf', { x: 5.5, y: 7, sx: 2.6, sy: 2.2, sz: 2.6 });
    reserve(x + 2, z, 6);
  }

  // ------------------------------------------------------------------ SPORTS field
  if (D.sports) {
    const { x, z } = D.sports;
    const ry = -0.3;
    const f = footing(x, z, 22, 13, ry);
    const L = Local.at(stat, x, f.y, z, ry);
    L.rbox('#82c46b', { y: 0.05, sx: 22, sy: 0.3, sz: 13 }, 0.1);
    const line = (p: Place) => L.box(PAL.white, { y: 0.22, ...p });
    line({ sx: 20, sy: 0.04, sz: 0.2, z: 5.6 });
    line({ sx: 20, sy: 0.04, sz: 0.2, z: -5.6 });
    line({ sx: 0.2, sy: 0.04, sz: 11.4, x: 10 });
    line({ sx: 0.2, sy: 0.04, sz: 11.4, x: -10 });
    line({ sx: 0.2, sy: 0.04, sz: 11.4 });
    L.cyl(PAL.white, { y: 0.21, sx: 4, sy: 0.04, sz: 4 }, 24);
    L.cyl('#82c46b', { y: 0.22, sx: 3.6, sy: 0.05, sz: 3.6 }, 24);
    for (const s of [-1, 1]) {
      L.box(PAL.white, { x: s * 10.2, y: 1, z: -1.5, sx: 0.15, sy: 2, sz: 0.15 });
      L.box(PAL.white, { x: s * 10.2, y: 1, z: 1.5, sx: 0.15, sy: 2, sz: 0.15 });
      L.box(PAL.white, { x: s * 10.2, y: 2, sx: 0.15, sy: 0.15, sz: 3.1 });
    }
    // bleachers
    for (let k = 0; k < 3; k++) L.box(k % 2 ? '#3f86e0' : '#f4c236', { y: 0.4 + k * 0.5, z: -8 - k * 0.8, sx: 14, sy: 0.8 + k, sz: 0.9 });
    reserve(x, z - 2, 13);
  }

  // ------------------------------------------------------------------ PARK + fountain
  const fountainJets: THREE.Object3D[] = [];
  if (D.park) {
    const { x, z, r: pr } = D.park;
    const y = gy(x, z);
    const L = Local.at(stat, x, y, z, 0);
    L.cyl('#ece6da', { y: 0.05, sx: pr * 2, sy: 0.3, sz: pr * 2 }, 36);
    L.cyl('#9fd08a', { y: 0.12, sx: pr * 2 - 3, sy: 0.3, sz: pr * 2 - 3 }, 36);
    L.box('#ece6da', { y: 0.2, sx: pr * 2 - 1, sy: 0.3, sz: 1.8 });
    L.box('#ece6da', { y: 0.2, sx: 1.8, sy: 0.3, sz: pr * 2 - 1 });
    L.cyl(PAL.stone, { y: 0.45, sx: 6.4, sy: 0.7, sz: 6.4 }, 28);
    L.cyl('#8fd6e8', { y: 0.72, sx: 5.6, sy: 0.2, sz: 5.6 }, 28);
    L.cyl(PAL.stone, { y: 1.3, sx: 0.8, sy: 1.6, sz: 0.8 }, 12);
    L.cyl(PAL.stone, { y: 2.05, sx: 2.6, sy: 0.3, sz: 2.6 }, 20);
    L.cyl('#8fd6e8', { y: 2.2, sx: 2.2, sy: 0.12, sz: 2.2 }, 20);
    const jetMat = new THREE.MeshStandardMaterial({ color: '#dff4fb', transparent: true, opacity: 0.85, roughness: 0.2 });
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, 1.6, 10), jetMat);
    jet.position.set(x, y + 3, z);
    group.add(jet);
    fountainJets.push(jet);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), jetMat);
      drop.position.set(x + Math.cos(a) * 1.4, y + 2.6, z + Math.sin(a) * 1.4);
      drop.userData = { a, cx: x, cy: y + 2.6, cz: z };
      group.add(drop);
      fountainJets.push(drop);
    }
    // flower beds & benches
    for (let k = 0; k < 24; k++) {
      const a = r() * Math.PI * 2, d = range(r, 4.2, pr - 2);
      const fx = Math.cos(a) * d, fz = Math.sin(a) * d;
      if (Math.abs(fx) < 1.4 || Math.abs(fz) < 1.4) continue;
      L.sphere(pick(r, ['#f28aa0', '#ffffff', '#f4c236', '#f59a6a', '#c49ae8']), { x: fx, y: 0.45, z: fz, sx: 0.8, sy: 0.6, sz: 0.8 });
    }
    for (const a of [0.8, 2.4, 3.9, 5.5]) {
      const bx = Math.cos(a) * 3.8, bz = Math.sin(a) * 3.8;
      L.box(PAL.wood, { x: bx, y: 0.6, z: bz, ry: -a, sx: 0.5, sy: 0.15, sz: 1.6 });
    }
    reserve(x, z, pr);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.3;
      addTree(x + Math.cos(a) * (pr - 1.3), z + Math.sin(a) * (pr - 1.3), 0, range(r, 0.7, 0.95));
    }
  }

  // ------------------------------------------------------------------ SERVICE ROAD (small traffic)
  const serviceRoad = D.serviceRoad ? new THREE.CatmullRomCurve3(D.serviceRoad.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal') : null;
  if (serviceRoad) {
    const pts = serviceRoad.getSpacedPoints(360);
    const path = pts.slice(0, -1).map((p, i, arr) => {
      const q = arr[(i + 1) % arr.length], o = arr[(i - 1 + arr.length) % arr.length];
      const tx = q.x - o.x, tz = q.z - o.z, l = Math.hypot(tx, tz) || 1;
      return { x: p.x, y: gy(p.x, p.z) + 0.06, z: p.z, rx: -tz / l, rz: tx / l };
    });
    path.push(path[0]);
    stat.add(sweepGeometry(path, [[-2.4, -0.3], [2.4, -0.3], [2.4, 0.02], [-2.4, 0.02]]), '#9aa1ab');
    for (const s of [-1, 1]) {
      const [a, b] = s < 0 ? [-3.5, -2.4] : [2.4, 3.5];
      stat.add(sweepGeometry(path, [[a, -0.3], [b, -0.3], [b, 0.12], [a, 0.12]]), '#efeae0');
    }
    for (let i = 0; i < path.length - 1; i += 5) {
      const p = path[i], q = path[i + 1];
      stat.beam(PAL.white, new THREE.Vector3(p.x, p.y + 0.04, p.z), new THREE.Vector3(q.x, q.y + 0.04, q.z).lerp(new THREE.Vector3(p.x, p.y + 0.04, p.z), -0.8), 0.16, 0.03);
    }
    for (const p of path) reserve(p.x, p.z, 3.4);
    // street lamps
    for (let i = 0; i < path.length - 1; i += 16) {
      const p = path[i];
      const lx = p.x + p.rx * 4, lz = p.z + p.rz * 4;
      if (!isFree(lx, lz) && ground.distToRoad(lx, lz) < hwWall + 1) continue;
      stat.cyl('#5d6573', { x: lx, y: p.y + 2, z: lz, sx: 0.16, sy: 4, sz: 0.16 }, 6);
      stat.sphere('#fff6d8', { x: lx, y: p.y + 4.1, z: lz, sx: 0.55, sy: 0.55, sz: 0.55 });
    }
  }

  // ------------------------------------------------------------------ LIGHTHOUSE
  let lighthouseBeam: THREE.Object3D | null = null;
  if (D.lighthouse) {
    const { x, z } = D.lighthouse;
    const y = gy(x, z);
    const L = Local.at(stat, x, y, z, 0);
    L.cyl(PAL.stone, { y: 0.3, sx: 6, sy: 1, sz: 6 }, 20);
    const bands = 7, bh = 2;
    for (let k = 0; k < bands; k++) {
      const r0 = 2.1 - (k / bands) * 0.7, r1 = 2.1 - ((k + 1) / bands) * 0.7;
      L.add(new THREE.CylinderGeometry(r1, r0, bh, 20), k % 2 ? PAL.white : PAL.red, { y: 0.8 + k * bh + bh / 2 });
    }
    const top = 0.8 + bands * bh;
    L.cyl(PAL.navy, { y: top + 0.15, sx: 4, sy: 0.3, sz: 4 }, 20);
    L.cyl(PAL.white, { y: top + 0.55, sx: 3.7, sy: 0.5, sz: 3.7 }, 20);
    L.cyl(PAL.red, { y: top + 2.3, sx: 2.6, sy: 0.3, sz: 2.6 }, 16);
    L.cone(PAL.red, { y: top + 3.1, sx: 3, sy: 1.4, sz: 3 }, 16);
    L.sphere(PAL.navy, { y: top + 3.9, sx: 0.4, sy: 0.4, sz: 0.4 });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.5, 14), new THREE.MeshBasicMaterial({ color: '#fff3b0' }));
    lamp.position.set(x, y + top + 1.3, z);
    group.add(lamp);
    const beam = new THREE.Group();
    beam.position.copy(lamp.position);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(3.2, 26, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: '#fff6c8', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    cone.rotation.z = Math.PI / 2;
    cone.position.x = -13;
    beam.add(cone);
    group.add(beam);
    lighthouseBeam = beam;
    // keeper's house
    house(x - 6, z + 3.5, 0.5, 4, 4.6, 1);
    reserve(x, z, 4);
  }

  // ------------------------------------------------------------------ WIND TURBINES
  const turbines: THREE.Object3D[] = [];
  for (const t of D.turbines) {
    const y = gy(t.x, t.z);
    if (y < 1.5) continue;
    const L = Local.at(stat, t.x, y, t.z, 0);
    L.cyl(PAL.stone, { y: 0.2, sx: 2.2, sy: 0.6, sz: 2.2 }, 12);
    L.add(new THREE.CylinderGeometry(0.34, 0.72, 17, 14), PAL.white, { y: 8.5 });
    const yaw = 0.5 + range(r, -0.25, 0.25); // rotor faces roughly toward the camera
    const head = new THREE.Group();
    head.position.set(t.x, y + 17.2, t.z);
    head.rotation.y = yaw;
    const hb = new GeoBuilder();
    hb.rbox(PAL.white, { z: -0.4, sx: 1.1, sy: 1.1, sz: 2.8 }, 0.35);
    const headMesh = hb.mesh(worldMat);
    head.add(headMesh);
    const rotor = new THREE.Group();
    rotor.position.z = 1.15;
    const rb = new GeoBuilder();
    rb.sphere(PAL.white, { sx: 0.9, sy: 0.9, sz: 1.2 });
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const m = new THREE.Matrix4().makeRotationZ(a).multiply(placeMatrix({ y: 3.9, sx: 0.55, sy: 7.2, sz: 0.14 }));
      rb.add(prim.rbox(0.06), PAL.white, m);
    }
    const rotorMesh = rb.mesh(worldMat);
    rotor.add(rotorMesh);
    rotor.userData.speed = range(r, 0.9, 1.3);
    head.add(rotor);
    addBlinker(head, 0, 0.7, -1.3, 0.18);
    group.add(head);
    turbines.push(rotor);
    reserve(t.x, t.z, 2.5);
  }

  // ------------------------------------------------------------------ CONSTRUCTION yard
  let craneTop: THREE.Object3D | null = null;
  let excavatorArm: THREE.Object3D | null = null;
  if (D.construction) {
    const c = D.construction;
    const y = gy(c.x, c.z);
    const ry = -0.3;
    const L = Local.at(stat, c.x, y, c.z, ry);
    // concrete frame building
    for (let fl = 0; fl < 3; fl++) {
      L.box('#dedcd6', { x: -6, y: 0.2 + fl * 2.6, sx: 9, sy: 0.35, sz: 7 });
      for (const cx of [-10, -6, -2]) for (const cz of [-3.2, 0, 3.2]) if (fl < 2 || cx !== -10) L.box('#c9c7c1', { x: cx, y: 1.5 + fl * 2.6, z: cz, sx: 0.45, sy: 2.6, sz: 0.45 });
    }
    L.box('#dedcd6', { x: -4, y: 7.9, sx: 5, sy: 0.35, sz: 7 });
    // block pallets, pipes, sand piles
    for (let k = 0; k < 5; k++) L.box(pick(r, ['#c9c7c1', '#d8c49a', '#b7c0c9']), { x: 3 + (k % 3) * 2.2, y: 0.55, z: -4.5 + Math.floor(k / 3) * 2.2, sx: 1.8, sy: 1.1, sz: 1.8 });
    for (let k = 0; k < 3; k++) L.cyl('#f28c38', { x: 5, y: 0.45 + k * 0.8, z: 3.5, rz: Math.PI / 2, sx: 0.8, sy: 5, sz: 0.8 }, 10);
    L.sphere('#e3c88f', { x: 9, y: 0, z: -2, sx: 6, sy: 3.4, sz: 5 });
    L.sphere('#d9bb80', { x: 11.5, y: 0, z: 2.5, sx: 4, sy: 2.4, sz: 4 });
    // site cabin
    L.rbox('#6fa3d8', { x: -13.5, y: 1.2, z: 5, sx: 5, sy: 2.4, sz: 2.4 }, 0.1);
    L.box(PAL.white, { x: -13.5, y: 1.5, z: 6.25, sx: 3, sy: 0.8, sz: 0.06 });
    // barrier fence along the front
    for (let k = -8; k <= 8; k++) L.box(k % 2 ? '#f28c38' : PAL.white, { x: k * 1.7, y: 0.5, z: 8.2, sx: 1.6, sy: 0.6, sz: 0.2 });
    // tower crane (static mast, rotating top)
    const mx = 2, mz = -1;
    const cc = Math.cos(ry), cs = Math.sin(ry);
    const wx = c.x + mx * cc + mz * cs, wz = c.z - mx * cs + mz * cc;
    for (let k = 0; k < 9; k++) {
      L.box(PAL.yellow, { x: mx, y: 1 + k * 2, z: mz, sx: 1.1, sy: 1.8, sz: 1.1 });
      L.box('#d9a91e', { x: mx, y: 2 + k * 2, z: mz, sx: 1.25, sy: 0.2, sz: 1.25 });
    }
    const top = new THREE.Group();
    top.position.set(wx, y + 18.5, wz);
    const tb = new GeoBuilder();
    tb.box(PAL.yellow, { x: 5, y: 0.8, sx: 17, sy: 0.7, sz: 0.8 });
    tb.box(PAL.yellow, { x: -3.5, y: 0.8, sx: 7, sy: 0.7, sz: 0.9 });
    tb.box('#b7b6b1', { x: -6, y: 0.1, sx: 2, sy: 1.4, sz: 1.4 });
    tb.box('#f7f4ec', { x: 0.6, y: -0.3, sx: 1.4, sy: 1.2, sz: 1.3 });
    tb.box(PAL.yellow, { y: 2.2, sx: 0.8, sy: 3, sz: 0.8 });
    tb.beam(PAL.yellow, new THREE.Vector3(0, 3.6, 0), new THREE.Vector3(12, 1.2, 0), 0.12, 0.12);
    tb.beam(PAL.yellow, new THREE.Vector3(0, 3.6, 0), new THREE.Vector3(-6, 1.2, 0), 0.12, 0.12);
    tb.box('#5d6573', { x: 9, y: -4, sx: 0.08, sy: 9, sz: 0.08 });
    tb.box(PAL.red, { x: 9, y: -8.6, sx: 0.8, sy: 0.6, sz: 0.8 });
    top.add(tb.mesh(worldMat));
    addBlinker(top, 13.4, 1.3, 0, 0.22);
    group.add(top);
    craneTop = top;
    // excavator
    const ex = -3, ez = 4.5;
    const exw = c.x + ex * cc + ez * cs, ezw = c.z - ex * cs + ez * cc;
    const E = Local.at(stat, exw, y, ezw, ry + 0.8);
    E.rbox('#3d4350', { y: 0.45, x: -0.9, sx: 0.8, sy: 0.9, sz: 3.2 }, 0.3);
    E.rbox('#3d4350', { y: 0.45, x: 0.9, sx: 0.8, sy: 0.9, sz: 3.2 }, 0.3);
    E.rbox(PAL.yellow, { y: 1.35, sx: 2.4, sy: 0.9, sz: 2.8 }, 0.2);
    E.rbox(PAL.yellow, { y: 2.3, x: 0.5, z: 0.4, sx: 1.2, sy: 1.2, sz: 1.3 }, 0.15);
    E.box(PAL.glass, { y: 2.4, x: 0.5, z: 1.06, sx: 0.9, sy: 0.7, sz: 0.06 });
    const arm = new THREE.Group();
    arm.position.set(exw, y + 1.6, ezw);
    arm.rotation.y = ry + 0.8;
    const pivot = new THREE.Group();
    pivot.position.set(-0.5, 0, 1.1);
    const ab = new GeoBuilder();
    ab.box(PAL.yellow, { y: 1.4, z: 1.2, rx: -0.9, sx: 0.4, sy: 0.5, sz: 3.4 });
    ab.box(PAL.yellow, { y: 1.5, z: 3.6, rx: 0.9, sx: 0.35, sy: 0.4, sz: 2.4 });
    ab.box('#5d6573', { y: 0.5, z: 4.4, rx: 0.3, sx: 0.9, sy: 0.6, sz: 0.7 });
    pivot.add(ab.mesh(worldMat));
    arm.add(pivot);
    group.add(arm);
    excavatorArm = pivot;
    reserve(c.x, c.z, 14);
  }

  // ------------------------------------------------------------------ RADIO TOWER
  if (D.radioTower) {
    const { x, z } = D.radioTower;
    const y = gy(x, z);
    const L = Local.at(stat, x, y, z, 0.3);
    L.rbox(PAL.stone, { y: 0.4, sx: 4, sy: 0.8, sz: 4 }, 0.1);
    for (let k = 0; k < 6; k++) L.add(new THREE.CylinderGeometry(0.9 - (k + 1) * 0.12, 0.9 - k * 0.12, 2.6, 4), k % 2 ? PAL.white : PAL.red, { y: 0.8 + 1.3 + k * 2.6, ry: Math.PI / 4 });
    L.cyl(PAL.white, { y: 17.2, sx: 0.12, sy: 2.6, sz: 0.12 }, 6);
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    addBlinker(holder, 0, 18.6, 0, 0.3);
    group.add(holder);
    reserve(x, z, 3);
    L.rbox('#e9e4d8', { x: 3.4, y: 1.2, sx: 3, sy: 2.4, sz: 2.6 }, 0.12);
  }

  // ------------------------------------------------------------------ WINDMILL
  let windmillSails: THREE.Object3D | null = null;
  if (D.windmill) {
    const { x, z } = D.windmill;
    const y = gy(x, z);
    const L = Local.at(stat, x, y, z, 0);
    L.add(new THREE.CylinderGeometry(1.4, 2.3, 7, 10), PAL.cream, { y: 3.5 });
    L.cone('#b8694f', { y: 7.9, sx: 3.2, sy: 2, sz: 3.2 }, 10);
    L.box(PAL.door, { y: 0.9, z: 2.1, sx: 0.9, sy: 1.8, sz: 0.2 });
    const sails = new THREE.Group();
    sails.position.set(x + 0.9, y + 7.4, z + 1.4);
    sails.rotation.y = 0.55;
    const sb = new GeoBuilder();
    sb.cyl(PAL.woodDark, { rx: Math.PI / 2, sx: 0.5, sy: 0.8, sz: 0.5 }, 8);
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Matrix4().makeRotationZ((k * Math.PI) / 2);
      sb.add(prim.box(), PAL.woodDark, m.clone().multiply(placeMatrix({ y: 2.6, z: 0.3, sx: 0.18, sy: 5.2, sz: 0.1 })));
      sb.add(prim.box(), PAL.white, m.clone().multiply(placeMatrix({ y: 3, x: 0.55, z: 0.3, sx: 0.9, sy: 3.6, sz: 0.06 })));
    }
    sails.add(sb.mesh(worldMat));
    group.add(sails);
    windmillSails = sails;
    reserve(x, z, 3);
  }

  // ------------------------------------------------------------------ BEACH
  if (D.beach) {
    const b = D.beach;
    const umbrellaCols = ['#e8544a', '#3f86e0', '#f4c236', '#58b86a', '#f28c38', '#9a6fe0'];
    for (let k = 0; k < 26; k++) {
      const x = range(r, b.x0, b.x1), z = range(r, b.z0, b.z1);
      const h = gy(x, z);
      if (h < 0.35 || h > 2.2 || !roadClear(x, z, 2) || !isFree(x, z)) continue;
      const L = Local.at(stat, x, h, z, r() * 6);
      L.cyl(PAL.white, { y: 1.1, sx: 0.12, sy: 2.2, sz: 0.12 }, 6);
      L.cone(pick(r, umbrellaCols), { y: 2.35, sx: 2.8, sy: 0.7, sz: 2.8 }, 10);
      L.rbox(pick(r, [PAL.white, '#fbe0a0', '#bfe0f5']), { x: 1.2, y: 0.2, z: 0.4, sx: 0.7, sy: 0.18, sz: 1.8 }, 0.06);
      L.rbox(pick(r, ['#f28aa0', '#86c8f0', '#fff']), { x: -1.1, y: 0.05, z: -0.6, ry: 0.4, sx: 1.2, sy: 0.05, sz: 1.9 }, 0.03);
      reserve(x, z, 1.6);
    }
    // beach huts
    for (let k = 0; k < 6; k++) {
      const x = b.x0 + 8 + k * 5.5, z = b.z0 + 2;
      const h = gy(x, z);
      if (h < 0.8 || !roadClear(x, z, 2) || !isFree(x, z)) continue;
      const L = Local.at(stat, x, h, z, 0.15);
      L.rbox(pick(r, ['#f3a6a0', '#a8d4f2', '#f7dc8a', '#b7e3c0', '#fff']), { y: 1.2, sx: 2.4, sy: 2.4, sz: 2.2 }, 0.1);
      L.add(roofGeo(2.4, 2.2, 1, 0.2), PAL.white, { y: 2.38 });
      L.box(PAL.white, { y: 1.1, z: 1.12, sx: 0.8, sy: 1.6, sz: 0.06 });
      reserve(x, z, 1.8);
    }
    // lifeguard tower
    if (D.lifeguard) {
      const { x, z } = D.lifeguard;
      const h = gy(x, z);
      const L = Local.at(stat, x, h, z, 0.3);
      for (const [a, c] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) L.box(PAL.white, { x: a, y: 1.6, z: c, sx: 0.18, sy: 3.2, sz: 0.18 });
      L.rbox(PAL.red, { y: 3.8, sx: 2.2, sy: 1.6, sz: 2.2 }, 0.1);
      L.add(roofGeo(2.2, 2.2, 0.8, 0.25), PAL.white, { y: 4.6 });
      reserve(x, z, 2);
    }
  }

  // ------------------------------------------------------------------ PIERS / docks
  const pier = (x: number, z0: number, len: number, ry: number, width = 2.8) => {
    const L = Local.at(stat, x, 0, z0, ry);
    L.box(PAL.wood, { y: 1.15, z: len / 2, sx: width, sy: 0.3, sz: len });
    for (let k = 0; k <= len; k += 3)
      for (const s of [-1, 1]) {
        const lz = k;
        L.cyl(PAL.woodDark, { x: (s * width) / 2, y: -0.4, z: lz, sx: 0.35, sy: 3.4, sz: 0.35 }, 6);
      }
    for (let k = 0; k < len; k += 1.2) L.box('#b88f66', { y: 1.31, z: k + 0.5, sx: width + 0.02, sy: 0.02, sz: 0.08 });
    return L;
  };
  for (const p of D.piers) {
    const L = pier(p.x, p.z, p.len, p.ry, p.width ?? 2.6);
    if (p.hut) {
      L.rbox(PAL.white, { y: 2.5, z: p.len - 1.5, sx: 2.6, sy: 2.4, sz: 2.4 }, 0.1);
      L.add(roofGeo(2.6, 2.4, 1, 0.2), PAL.red, { y: 3.68, z: p.len - 1.5 });
    }
  }
  for (const [bx, bz, br] of D.moored) {
    const B = Local.at(stat, bx, 0.25, bz, br);
    B.rbox(pick(r, [PAL.white, '#f3efe6']), { y: 0.3, sx: 1.6, sy: 0.8, sz: 4 }, 0.35);
    B.rbox(pick(r, [PAL.blue, PAL.red, '#58b86a']), { y: 0.05, sx: 1.65, sy: 0.3, sz: 4.05 }, 0.12);
    B.rbox(PAL.white, { y: 1, z: -0.4, sx: 1.2, sy: 0.7, sz: 1.5 }, 0.2);
  }

  // ------------------------------------------------------------------ OBSERVATORY domes
  for (const d of D.domes) {
    const f = footing(d.x, d.z, d.r * 2, d.r * 2, 0);
    const L = Local.at(stat, d.x, f.y, d.z, 0.4);
    L.cyl('#cfcac0', { y: (f.lo - f.y) / 2 + 0.2, sx: d.r * 2.6, sy: f.y - f.lo + 1.2, sz: d.r * 2.6 }, 20);
    L.cyl(PAL.white, { y: 1.2 + d.r * 0.45, sx: d.r * 2, sy: d.r * 0.9, sz: d.r * 2 }, 24);
    L.add(new THREE.SphereGeometry(d.r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), '#e9edf1', { y: 1.2 + d.r * 0.9 });
    L.box('#4a5463', { y: 1.2 + d.r * 1.25, z: d.r * 0.55, rx: -0.55, sx: d.r * 0.42, sy: d.r * 0.95, sz: 0.12 });
    L.box(PAL.door, { y: 1.9, z: d.r * 0.98, sx: 1, sy: 1.6, sz: 0.2 });
    reserve(d.x, d.z, d.r * 1.6);
  }

  // ------------------------------------------------------------------ WATERFALLS
  const waterfalls: PropHandles['waterfalls'] = [];
  for (let w of D.waterfalls) {
    // walk from (x, z) towards the water (facing +z rotated by ry) to find the cliff edge,
    // then pour from the cliff top down to the water
    const fx = Math.sin(w.ry), fz = Math.cos(w.ry);
    let ex = w.x, ez = w.z;
    for (let k = 0; k < 60 && gy(ex, ez) > 1; k++) {
      ex += fx * 0.5;
      ez += fz * 0.5;
    }
    ex -= fx * 1.2;
    ez -= fz * 1.2;
    const top = Math.max(gy(ex - fx * 5, ez - fz * 5), 3) + 0.3;
    w = { ...w, x: ex, z: ez };
    const tex = waterfallTexture();
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.94, roughness: 0.3, side: THREE.DoubleSide });
    const geo = new THREE.PlaneGeometry(w.width, top + 1, 1, 8);
    // bow it out a little at the bottom like water leaving a ledge
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const v = (pos.getY(i) + (top + 1) / 2) / (top + 1); // 0 bottom .. 1 top
      pos.setZ(i, Math.pow(1 - v, 2) * 2.2);
    }
    geo.computeVertexNormals();
    const fall = new THREE.Mesh(geo, mat);
    fall.position.set(w.x, (top - 1) / 2, w.z);
    fall.rotation.y = w.ry;
    group.add(fall);
    // rim & splash pool
    const L = Local.at(stat, w.x, 0, w.z, w.ry);
    L.rbox('#bcd9e6', { y: top - 0.1, z: -1.2, sx: w.width + 0.6, sy: 0.4, sz: 2.4 }, 0.15);
    L.add(prim.cyl(20), '#e7f6fb', { y: 0.12, z: 2.6, sx: w.width * 1.3, sy: 0.12, sz: 3.4 });
    waterfalls.push({ tex, foam: new THREE.Vector3(w.x + Math.sin(w.ry) * 2.4, 0.4, w.z + Math.cos(w.ry) * 2.4) });
  }

  // ------------------------------------------------------------------ FORESTS
  // mountain pines, lowland round trees, stylised teardrops near town
  let attempts = 0;
  const want = 760;
  while (tree.list.length < want && attempts++ < 26000) {
    const W0 = map.world;
    const x = range(r, W0.minX + 12, W0.maxX - 12), z = range(r, W0.minZ + 12, W0.maxZ - 12);
    const h = gy(x, z);
    if (h < 1.3 || h > 26) continue;
    const nat = naturalHeight(x, z);
    if (Math.abs(nat - h) > 4 && ground.distToRoad(x, z) < 22) continue; // embankments
    if (!roadClear(x, z, 2.6) || !isFree(x, z)) continue;
    // density: forests on hills/mountains and edges, sparse in town
    const inRect = (q: { x0: number; x1: number; z0: number; z1: number } | undefined) => !!q && x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1;
    const mountain = h > 7 ? 1 : 0;
    const inTown = inRect(D.town);
    const beach = D.noTrees.some(inRect);
    const inFields = inRect(D.fields);
    let density = 0.45 + mountain * 0.4;
    if (inTown) density = 0.12;
    if (beach) density = 0.05;
    if (inFields) density = 0.03;
    const cz = D.construction;
    if (cz && Math.hypot((x - cz.x) / cz.rx, (z - cz.z) / cz.rz) < 1.15) continue;
    if (r() > density) continue;
    const type = h > D.pineHeight || D.pineZones.some(inRect) ? 1 : inTown ? (r() < 0.5 ? 2 : 0) : r() < 0.25 ? 1 : r() < 0.12 ? 2 : 0;
    addTree(x, z, type);
    reserve(x, z, 0.9);
  }

  const forest = buildForest(tree.list);
  group.add(forest);

  // checkered flags by the gantry
  const flags: THREE.Object3D[] = [];
  {
    const i0 = 0;
    for (const s of [-1, 1]) {
      const lat = s * (tr.hw + 3.6);
      const fx = tr.x[i0] + tr.nx[i0] * lat - tr.tx[i0] * 2, fz = tr.z[i0] + tr.nz[i0] * lat - tr.tz[i0] * 2;
      const fy = tr.y[i0];
      stat.cyl(PAL.white, { x: fx, y: fy + 2.6, z: fz, sx: 0.14, sy: 5.2, sz: 0.14 }, 6);
      const flag = new THREE.Group();
      flag.position.set(fx, fy + 4.6, fz);
      flag.rotation.y = Math.atan2(tr.tx[i0], tr.tz[i0]) + Math.PI / 2;
      const fb = new GeoBuilder();
      for (let a = 0; a < 4; a++) for (let b2 = 0; b2 < 3; b2++) fb.box((a + b2) % 2 ? '#22272e' : '#ffffff', { x: 0.35 + a * 0.5, y: 0.5 - b2 * 0.5, sx: 0.5, sy: 0.5, sz: 0.05 });
      flag.add(fb.mesh(worldMat));
      group.add(flag);
      flags.push(flag);
    }
  }

  return { group, turbines, craneTop, excavatorArm, windmillSails, lighthouseBeam, blinkers, fountainJets, serviceRoad, flags, waterfalls };
}

// ------------------------------------------------------------------ instanced trees with gentle sway
export const treeUniforms = { uTime: { value: 0 } };

function swayMaterial(color: THREE.ColorRepresentation) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = treeUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 ip = instanceMatrix[3].xyz;
        #else
          vec3 ip = vec3(0.0);
        #endif
        float sw = sin(uTime * 1.3 + ip.x * 0.35 + ip.z * 0.27) * 0.045 + sin(uTime * 2.1 + ip.z * 0.5) * 0.02;
        float hgt = max(position.y - 0.8, 0.0);
        transformed.x += sw * hgt;
        transformed.z += sw * 0.6 * hgt;`,
      );
  };
  return m;
}

function buildForest(list: { x: number; z: number; y: number; s: number; type: number; c: number }[]) {
  const g = new THREE.Group();
  g.name = 'forest';
  // canopy geometries
  const round = new THREE.SphereGeometry(1.35, 11, 8);
  round.scale(1, 1.08, 1);
  round.translate(0, 2.5, 0);
  const pine = (() => {
    const a = new THREE.ConeGeometry(1.35, 2.6, 12);
    a.translate(0, 2.3, 0);
    const b = new THREE.ConeGeometry(1.05, 2.1, 12);
    b.translate(0, 3.5, 0);
    const c = new THREE.ConeGeometry(0.7, 1.5, 12);
    c.translate(0, 4.5, 0);
    const pts: THREE.BufferGeometry[] = [a, b, c].map((x) => x.toNonIndexed());
    const pos = pts.flatMap((p) => Array.from(p.attributes.position.array as Float32Array));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  })();
  const tear = (() => {
    const prof: THREE.Vector2[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const y = t * 3.6;
      const rr = Math.sin(Math.PI * Math.pow(t, 0.75)) * 1.25 * (1 - t * 0.15);
      prof.push(new THREE.Vector2(Math.max(0.001, rr), y));
    }
    const geo = new THREE.LatheGeometry(prof, 16);
    geo.translate(0, 1.2, 0);
    return geo;
  })();
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.28, 1.6, 7);
  trunkGeo.translate(0, 0.8, 0);

  const types = [
    { geo: round, cols: ['#7cc26a', '#6cb35f', '#8fcb70', '#9bd27c', '#5fa65a'] },
    { geo: pine, cols: ['#4f9a63', '#5aa56b', '#468d5a', '#63ad6f'] },
    { geo: tear, cols: ['#7fd0b0', '#9adcb9', '#6cc3a2'] },
  ];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  const trunks = new THREE.InstancedMesh(trunkGeo, swayMaterial('#a47b58'), list.length);
  trunks.castShadow = true;
  trunks.receiveShadow = true;
  list.forEach((t, i) => {
    m4.compose(new THREE.Vector3(t.x, t.y - 0.1, t.z), q.setFromAxisAngle(UP, t.c * 6.28), new THREE.Vector3(t.s, t.s, t.s));
    trunks.setMatrixAt(i, m4);
  });
  g.add(trunks);
  types.forEach((ty, k) => {
    const mine = list.filter((t) => t.type === k);
    if (!mine.length) return;
    const im = new THREE.InstancedMesh(ty.geo, swayMaterial('#ffffff'), mine.length);
    mine.forEach((t, i) => {
      m4.compose(new THREE.Vector3(t.x, t.y - 0.1, t.z), q.setFromAxisAngle(UP, t.c * 6.28), new THREE.Vector3(t.s, t.s * (0.9 + t.c * 0.25), t.s));
      im.setMatrixAt(i, m4);
      im.setColorAt(i, col.set(ty.cols[Math.floor(t.c * ty.cols.length) % ty.cols.length]));
    });
    im.castShadow = true;
    im.receiveShadow = true;
    g.add(im);
  });
  return g;
}
