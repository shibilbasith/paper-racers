/**
 * Final ground heights = natural terrain + road corridor shaping.
 * Also provides fast lookups (height, road distance) for placing props.
 */
import { clamp, lerp, smoothstep } from '../shared/math';
import type { MapDef } from '../shared/maps';
import { FLAG_BRIDGE, FLAG_TUNNEL, SHOULDER, type Track } from '../shared/track';

export const GRID_STEP = 0.8;
const FLAT_PAD = 0.7;
const FALL = 11;

export interface Ground {
  nx: number;
  nz: number;
  step: number;
  heights: Float32Array; // final
  natural: Float32Array;
  roadDist: Float32Array; // distance to nearest road centreline (non-bridge/tunnel aware)
  roadIdx: Int32Array;
  height(x: number, z: number): number;
  distToRoad(x: number, z: number): number;
  nearestRoadIdx(x: number, z: number): number;
}

export function buildGround(tr: Track, map: MapDef, step = GRID_STEP): Ground {
  const WORLD = map.world;
  const naturalHeight = map.naturalHeight;
  const nx = Math.round((WORLD.maxX - WORLD.minX) / step) + 1;
  const nz = Math.round((WORLD.maxZ - WORLD.minZ) / step) + 1;
  const heights = new Float32Array(nx * nz);
  const natural = new Float32Array(nx * nz);
  const roadDist = new Float32Array(nx * nz).fill(999);
  const roadIdx = new Int32Array(nx * nz).fill(-1);

  // spatial hash of samples
  const CELL = 10;
  const hx = Math.ceil((WORLD.maxX - WORLD.minX) / CELL), hz = Math.ceil((WORLD.maxZ - WORLD.minZ) / CELL);
  const buckets: number[][] = Array.from({ length: hx * hz }, () => []);
  for (let i = 0; i < tr.n; i++) {
    const cx = Math.floor((tr.x[i] - WORLD.minX) / CELL), cz = Math.floor((tr.z[i] - WORLD.minZ) / CELL);
    buckets[cz * hx + cx].push(i);
  }
  const flat = tr.hw + SHOULDER + FLAT_PAD;
  const range = flat + FALL;
  const cand: number[] = [];
  const candD: number[] = [];
  const n = tr.n;
  const circ = (a: number, b: number) => {
    const d = Math.abs(a - b);
    return Math.min(d, n - d);
  };

  // Around tunnels, cap the mountain so it rises from the portal as a sloped face
  // (instead of a sheer wall) and slopes down beside the approach cuttings.
  const tunnelCap = new Float32Array(n).fill(Infinity);
  {
    const inT = (i: number) => !!(tr.flags[(i + n) % n] & FLAG_TUNNEL);
    for (let i = 0; i < n; i++) {
      let d = 0;
      while (d < 60 && inT(i + d) === inT(i) && inT(i - d) === inT(i)) d++;
      if (inT(i)) tunnelCap[i] = tr.y[i] + 7.8 + d * 1.3;
      else if (d <= 16) tunnelCap[i] = tr.y[i] + 7.8 - d * 0.8;
    }
  }

  const segInfo = (i: number, px: number, pz: number) => {
    // distance to the polyline around sample i, plus interpolated height
    let best = Infinity, by = tr.y[i];
    for (const a of [(i - 1 + n) % n, i]) {
      const b = (a + 1) % n;
      const sx = tr.x[b] - tr.x[a], sz = tr.z[b] - tr.z[a];
      const l2 = sx * sx + sz * sz || 1;
      const t = clamp(((px - tr.x[a]) * sx + (pz - tr.z[a]) * sz) / l2, 0, 1);
      const d = Math.hypot(px - tr.x[a] - sx * t, pz - tr.z[a] - sz * t);
      if (d < best) (best = d), (by = lerp(tr.y[a], tr.y[b], t));
    }
    return { d: best, y: by };
  };

  for (let j = 0; j < nz; j++) {
    const z = WORLD.minZ + j * step;
    for (let i = 0; i < nx; i++) {
      const x = WORLD.minX + i * step;
      const k = j * nx + i;
      const nat = naturalHeight(x, z);
      natural[k] = nat;
      // gather candidate samples
      cand.length = candD.length = 0;
      const cx0 = Math.floor((x - range - WORLD.minX) / CELL), cx1 = Math.floor((x + range - WORLD.minX) / CELL);
      const cz0 = Math.floor((z - range - WORLD.minZ) / CELL), cz1 = Math.floor((z + range - WORLD.minZ) / CELL);
      for (let bz = Math.max(0, cz0); bz <= Math.min(hz - 1, cz1); bz++)
        for (let bx = Math.max(0, cx0); bx <= Math.min(hx - 1, cx1); bx++)
          for (const si of buckets[bz * hx + bx]) {
            const d2 = (tr.x[si] - x) ** 2 + (tr.z[si] - z) ** 2;
            if (d2 < (range + 1) ** 2) {
              cand.push(si);
              candD.push(d2);
            }
          }
      let h = nat;
      if (cand.length) {
        // pick up to 3 distinct road "pieces"
        const pieces: number[] = [];
        for (let p = 0; p < 3; p++) {
          let bi = -1, bd = Infinity;
          for (let c = 0; c < cand.length; c++) {
            if (candD[c] >= bd) continue;
            if (pieces.some((q) => circ(q, cand[c]) < 28)) continue;
            bd = candD[c];
            bi = cand[c];
          }
          if (bi < 0) break;
          pieces.push(bi);
        }
        let hardY = NaN, hardD = Infinity, maxA = 0, sumA = 0, sumAY = 0;
        const infos = pieces.map((si) => ({ si, ...segInfo(si, x, z) }));
        let base = nat;
        for (const { si, d } of infos) {
          if (tunnelCap[si] < Infinity) base = Math.min(base, tunnelCap[si] + Math.max(0, d - (tr.hw + 1.5)) * 1.05);
        }
        for (const { si, d, y } of infos) {
          if (d < roadDist[k]) {
            roadDist[k] = d;
            roadIdx[k] = si;
          }
          if (tr.flags[si] & (FLAG_BRIDGE | FLAG_TUNNEL)) continue;
          const a = 1 - smoothstep(flat, range, d);
          if (a <= 0) continue;
          if (d <= flat && d < hardD) (hardD = d), (hardY = y);
          maxA = Math.max(maxA, a);
          sumA += a;
          sumAY += a * y;
        }
        if (!Number.isNaN(hardY)) h = hardY - 0.1;
        else if (maxA > 0) h = lerp(base, sumAY / sumA - 0.1, maxA);
        else h = base;
      }
      heights[k] = h;
    }
  }

  const sample = (arr: Float32Array, x: number, z: number) => {
    const fx = clamp((x - WORLD.minX) / step, 0, nx - 1.001), fz = clamp((z - WORLD.minZ) / step, 0, nz - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const k = j * nx + i;
    return lerp(lerp(arr[k], arr[k + 1], tx), lerp(arr[k + nx], arr[k + nx + 1], tx), tz);
  };
  return {
    nx, nz, step, heights, natural, roadDist, roadIdx,
    height: (x, z) => sample(heights, x, z),
    distToRoad: (x, z) => sample(roadDist, x, z),
    nearestRoadIdx: (x, z) => {
      const i = Math.round(clamp((x - WORLD.minX) / step, 0, nx - 1)), j = Math.round(clamp((z - WORLD.minZ) / step, 0, nz - 1));
      return roadIdx[j * nx + i];
    },
  };
}
