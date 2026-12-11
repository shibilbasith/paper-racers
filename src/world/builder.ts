/**
 * Accumulates many small primitives (each with a flat colour) into one merged,
 * vertex-coloured BufferGeometry — the static diorama renders in a few draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();

export interface Place {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

export function placeMatrix(p: Place, out = _m) {
  _p.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
  _q.setFromEuler(_e.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0, 'YXZ'));
  _s.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
  return out.compose(_p, _q, _s);
}

// shared unit primitives (cloned per use)
const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry) {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}
export const prim = {
  box: () => cached('box', () => new THREE.BoxGeometry(1, 1, 1)),
  rbox: (r = 0.12, seg = 2) => cached(`rbox${r}-${seg}`, () => new RoundedBoxGeometry(1, 1, 1, seg, r)),
  cyl: (seg = 12) => cached(`cyl${seg}`, () => new THREE.CylinderGeometry(0.5, 0.5, 1, seg)),
  cone: (seg = 12) => cached(`cone${seg}`, () => new THREE.ConeGeometry(0.5, 1, seg)),
  sphere: (w = 12, h = 9) => cached(`sph${w}-${h}`, () => new THREE.SphereGeometry(0.5, w, h)),
  plane: () => cached('plane', () => new THREE.PlaneGeometry(1, 1)),
};

export class GeoBuilder {
  private parts: THREE.BufferGeometry[] = [];
  count = 0;

  /** Add a geometry with a flat colour and an optional transform. */
  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4 | Place) {
    const g = geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    if (!g.index) {
      const n = g.attributes.position.count;
      const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (m) g.applyMatrix4(m instanceof THREE.Matrix4 ? m : placeMatrix(m));
    _c.set(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = _c.r;
      col[i * 3 + 1] = _c.g;
      col[i * 3 + 2] = _c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts.push(g);
    this.count++;
    return this;
  }

  box(color: THREE.ColorRepresentation, p: Place) {
    return this.add(prim.box(), color, p);
  }
  rbox(color: THREE.ColorRepresentation, p: Place, r = 0.12) {
    return this.add(prim.rbox(r), color, p);
  }
  cyl(color: THREE.ColorRepresentation, p: Place, seg = 12) {
    return this.add(prim.cyl(seg), color, p);
  }
  cone(color: THREE.ColorRepresentation, p: Place, seg = 12) {
    return this.add(prim.cone(seg), color, p);
  }
  sphere(color: THREE.ColorRepresentation, p: Place) {
    return this.add(prim.sphere(), color, p);
  }

  /** Axis-aligned-in-local-space box between two points (for rails, beams). */
  beam(color: THREE.ColorRepresentation, a: THREE.Vector3, b: THREE.Vector3, w: number, h: number) {
    const len = a.distanceTo(b);
    if (len < 1e-3) return this;
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const m = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0));
    m.scale(new THREE.Vector3(w, h, len));
    m.setPosition(mid);
    return this.add(prim.box(), color, m);
  }

  build() {
    if (!this.parts.length) return new THREE.BufferGeometry();
    const merged = mergeGeometries(this.parts, false)!;
    this.parts = [];
    merged.computeBoundingSphere();
    return merged;
  }

  mesh(material: THREE.Material, shadows: { cast?: boolean; receive?: boolean } = { cast: true, receive: true }) {
    const m = new THREE.Mesh(this.build(), material);
    m.castShadow = !!shadows.cast;
    m.receiveShadow = !!shadows.receive;
    return m;
  }
}

/**
 * Sweep a 2D profile (u = lateral, v = up) along a path with per-edge hard normals.
 * Path points carry their own right vector so bridges follow the road's frame.
 */
export interface PathPt {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
}
export function sweepGeometry(path: PathPt[], profile: [number, number][], closedProfile = true) {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const edges = closedProfile ? profile.length : profile.length - 1;
  for (let e = 0; e < edges; e++) {
    const [u0, v0] = profile[e];
    const [u1, v1] = profile[(e + 1) % profile.length];
    // edge normal in (u, v) space, pointing outward for CCW profiles
    let nu = v1 - v0, nv = -(u1 - u0);
    const nl = Math.hypot(nu, nv) || 1;
    nu /= nl;
    nv /= nl;
    const base = pos.length / 3;
    for (const p of path) {
      pos.push(p.x + p.rx * u0, p.y + v0, p.z + p.rz * u0);
      pos.push(p.x + p.rx * u1, p.y + v1, p.z + p.rz * u1);
      nor.push(p.rx * nu, nv, p.rz * nu, p.rx * nu, nv, p.rz * nu);
    }
    for (let i = 0; i < path.length - 1; i++) {
      const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}
