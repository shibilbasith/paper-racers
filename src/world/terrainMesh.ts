/** Heightfield mesh with painted vertex colours (grass, sand, cliffs, snow, fields, dirt). */
import * as THREE from 'three';
import { clamp, smoothstep } from '../shared/math';
import type { MapDef } from '../shared/maps';
import type { Ground } from './ground';
import type { Decor } from './decor';

const C = (hex: string) => new THREE.Color(hex);
const PAL = {
  grassA: C('#a4d483'),
  grassB: C('#8fc673'),
  grassC: C('#b9dc8e'),
  forest: C('#7fbb69'),
  sand: C('#f3e0b3'),
  wetSand: C('#e6cf9c'),
  seabed: C('#e9d8ae'),
  cliffA: C('#e2cfad'),
  cliffB: C('#cfb994'),
  rock: C('#b3b5b3'),
  rockDark: C('#9ea5a8'),
  snow: C('#fbfbf8'),
  dirt: C('#dcc18e'),
  fieldA: C('#f0d77a'),
  fieldB: C('#c7df86'),
  fieldC: C('#e9b774'),
};

function noise2(x: number, z: number) {
  return (
    Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2.1) * 0.5 +
    Math.sin(z * 0.13 - x * 0.05 + 1.7) * 0.35 +
    Math.sin((x + z) * 0.31) * 0.15
  );
}

export function buildTerrainMesh(ground: Ground, map: MapDef, decor: Decor) {
  const WORLD = map.world;
  const beachWeight = map.beachWeight;
  const cliffA = decor.cliff ? C(decor.cliff.a) : PAL.cliffA;
  const cliffB = decor.cliff ? C(decor.cliff.b) : PAL.cliffB;
  const rock = decor.cliff ? C(decor.cliff.rock) : PAL.rock;
  const { nx, nz, step, heights } = ground;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      pos[k * 3] = WORLD.minX + i * step;
      pos[k * 3 + 1] = heights[k];
      pos[k * 3 + 2] = WORLD.minZ + j * step;
    }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let p = 0;
  const deep = -2.4; // cells entirely deeper than this are never visible through the water
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      if (heights[a] < deep && heights[b] < deep && heights[c] < deep && heights[d] < deep) continue;
      // alternate diagonal for less directional artefacts
      if ((i + j) % 2) {
        idx[p++] = a; idx[p++] = c; idx[p++] = b;
        idx[p++] = b; idx[p++] = c; idx[p++] = d;
      } else {
        idx[p++] = a; idx[p++] = c; idx[p++] = d;
        idx[p++] = a; idx[p++] = d; idx[p++] = b;
      }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx.slice(0, p), 1));
  geo.computeVertexNormals();

  const nrm = geo.attributes.normal.array as Float32Array;
  const col = new Float32Array(nx * nz * 3);
  const c = new THREE.Color();
  const tmp = new THREE.Color();
  for (let k = 0; k < nx * nz; k++) {
    const x = pos[k * 3], h = pos[k * 3 + 1], z = pos[k * 3 + 2];
    const ny = nrm[k * 3 + 1];
    const n = noise2(x, z);
    // grass base with soft variation
    c.copy(PAL.grassA).lerp(PAL.grassB, clamp(0.5 + n * 0.6, 0, 1) * 0.6);
    c.lerp(PAL.grassC, clamp(n - 0.3, 0, 1) * 0.5);
    // farm fields (striped)
    const f = decor.fields;
    if (f && x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1) {
      const band = Math.floor((x - f.x0 + (z - f.z0) * 0.25) / 5) % 3;
      tmp.copy(band === 0 ? PAL.fieldA : band === 1 ? PAL.fieldB : PAL.fieldC);
      const edge = Math.min(x - f.x0, f.x1 - x, z - f.z0, f.z1 - z);
      c.lerp(tmp, smoothstep(0, 1.5, edge) * 0.9);
    }
    // construction dirt
    const cz = decor.construction;
    if (cz) c.lerp(PAL.dirt, 1 - smoothstep(0.8, 1.05, Math.hypot((x - cz.x) / cz.rx, (z - cz.z) / cz.rz)));
    // beaches & shorelines
    const beach = beachWeight(x, z);
    const shore = 1 - smoothstep(0.6, 1.6, h);
    c.lerp(PAL.sand, clamp(Math.max(shore, beach * (1 - smoothstep(1.2, 2.2, h))), 0, 1));
    if (h < 0.15) c.copy(PAL.wetSand).lerp(PAL.seabed, smoothstep(0.15, -2, h));
    // cliffs: steep slopes get layered rock
    const steep = 1 - smoothstep(0.55, 0.8, ny);
    if (steep > 0 && h > -1) {
      const strata = 0.5 + 0.5 * Math.sin(h * 2.1 + n * 0.8);
      tmp.copy(cliffA).lerp(cliffB, strata);
      if (h > 10) tmp.lerp(rock, smoothstep(10, 18, h));
      c.lerp(tmp, steep);
    }
    // high mountain: rock then snow caps
    if (h > 13) {
      tmp.copy(rock).lerp(PAL.rockDark, clamp(0.5 + Math.sin(h * 1.3 + n * 2) * 0.5, 0, 1) * (1 - ny) * 1.6);
      c.lerp(tmp, smoothstep(13, 21, h) * 0.9);
      const snow = smoothstep(29, 33, h + n * 2.5) * smoothstep(0.45, 0.8, ny);
      c.lerp(PAL.snow, snow);
    }
    col[k * 3] = c.r;
    col[k * 3 + 1] = c.g;
    col[k * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/** 8-bit height texture for the water shader (depth tint + shore foam). */
export function buildHeightTexture(ground: Ground) {
  const { nx, nz, heights } = ground;
  const data = new Uint8Array(nx * nz);
  for (let k = 0; k < nx * nz; k++) data[k] = clamp(Math.round(((heights[k] + 12) / 24) * 255), 0, 255);
  const t = new THREE.DataTexture(data, nx, nz, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
