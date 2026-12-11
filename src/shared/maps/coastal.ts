/** COASTAL RUN — a wide pastel island: beach straight, lagoon bridge, mountain pass, switchbacks. */
import { clamp, lerp, smax, smin, smoothstep } from '../math';
import { bumpFlat, mountain, sdCapsule, sdEllipse, shore } from '../terrain';
import type { MapDef } from './types';

/** Signed distance to the coastline: > 0 water, < 0 land (approximate units). */
function coastSdf(x: number, z: number) {
  const ax = 128, az = 84, n = 3.3;
  const nx = Math.abs(x) / ax, nz = Math.abs(z) / az;
  let d = ((nx ** n + nz ** n) ** (1 / n) - 1) * 80;
  // organic wobble of the shoreline
  d += 3.4 * Math.sin(x * 0.058 + 0.7) * Math.cos(z * 0.081 - 0.4);
  d += 2.1 * Math.sin(x * 0.13 + z * 0.09 + 1.9);
  d += 1.1 * Math.sin(x * 0.24 - z * 0.19 + 0.3);
  // promontory for the lighthouse (south-east)
  d = smin(d, sdEllipse(x - 117, z - 36, 13, 9), 6);
  // south-west headland
  d = smin(d, sdEllipse(x + 118, z - 60, 14, 13), 8);

  // carve water bodies: inner lagoon + channel to the northern sea + east cove
  const lagoon = sdEllipse(x - 66, z + 12, 20, 13.5) + 1.2 * Math.sin(x * 0.3 + z * 0.2);
  const channel = sdCapsule(x, z, 64, -14, 60, -100, 7.5);
  const cove = sdEllipse(x - 125, z + 4, 21, 14.5);
  const water = smin(smin(lagoon, channel, 5), cove, 4);
  d = smax(d, -water, 4);
  return d;
}

/** 0..1 — how much a point belongs to the sandy southern beach. */
function beachWeight(x: number, z: number) {
  const bx = Math.exp(-(((x - 38) / 46) ** 4));
  const bz = smoothstep(40, 64, z);
  return bx * bz;
}

/** Rough line of the road over the mountain's southern flank (east → west). */
const PASS_LINE: [number, number][] = [[-42, -42], [-54, -47], [-68, -49], [-86, -45], [-100, -41]];

/**
 * Height cap for an open-air pass through the mountain (no tunnel), so the road
 * stays visible: the camera-facing (south) side falls away gently, while the
 * mountain rises steeply behind the road.
 */
function mountainPass(x: number, z: number) {
  let best = Infinity, side = 0;
  for (let i = 0; i + 1 < PASS_LINE.length; i++) {
    const [ax, az] = PASS_LINE[i], [bx, bz] = PASS_LINE[i + 1];
    const sx = bx - ax, sz = bz - az;
    const t = clamp(((x - ax) * sx + (z - az) * sz) / (sx * sx + sz * sz), 0, 1);
    const px = ax + sx * t, pz = az + sz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) (best = d), (side = z - pz);
  }
  const slope = lerp(1.8, 0.35, smoothstep(-3, 3, side));
  return 10.5 + Math.max(0, best - 9) * slope;
}

function naturalHeight(x: number, z: number) {
  let land = 2.4;
  // northern highlands east of the mountain
  land += 4.4 * smoothstep(-28, -58, z) * smoothstep(-52, -28, x);
  // western foothills (switchback plateau)
  land += bumpFlat(x, z, -88, -30, 24, 50, 8.2);
  // mountain range with snowy peaks
  land += mountain(x, z, -70, -70, 38, 40, 0.95, 1.05);
  land += mountain(x, z, -40, -76, 24, 22, 1, 1);
  land += mountain(x, z, -102, -70, 22, 16, 1, 1);
  land = smin(land, mountainPass(x, z), 3);
  // gentle rounded hills
  land += bumpFlat(x, z, -116, 64, 4, 22, 5.5);
  land += bumpFlat(x, z, 96, -66, 6, 24, 4.2);
  land += bumpFlat(x, z, 24, -74, 8, 26, 2.2);
  // tiny undulation
  land += 0.28 * Math.sin(x * 0.09 + 0.5) * Math.sin(z * 0.11 - 0.8);
  return shore(coastSdf(x, z), land, beachWeight(x, z));
}

export const COASTAL: MapDef = {
  id: 'coastal',
  name: 'Coastal Run',
  blurb: 'Beach straights, a lagoon bridge and mountain switchbacks.',
  km: 3.2,
  elevation: 120,
  world: { minX: -160, maxX: 160, minZ: -112, maxZ: 112 },
  center: { x: 0, z: -2 },
  peaks: [[-70, 40, -70], [123, 22, 41]],
  control: [
    // start / finish straight (heading east along the south)
    [-84, 47], [-60, 48.5], [-36, 49], [-12, 49.5],
    // beach S-curves
    [6, 53], [26, 60.5], [44, 57.5], [62, 63], [80, 60],
    // south-east bend, lighthouse point
    [95, 52], [104, 38], [106, 24],
    // east coast viaduct over the cove
    [111, 10], [113, -4], [107, -20],
    // north-east corner
    [94, -33], [78, -42],
    // lagoon channel bridge
    [62, -44], [46, -45],
    // northern road past the construction yard
    [30, -50], [16, -47],
    // U-bend dipping into the town
    [3, -40], [-2, -26], [-5, -14], [-14, -5.5], [-25, -6], [-31, -15], [-33, -28],
    // climb over the mountain pass
    [-42, -42], [-54, -47], [-68, -49], [-86, -45],
    // switchbacks down the western foothills
    [-100, -41], [-112, -35], [-114, -24], [-106, -16], [-92, -15],
    [-78, -16], [-68, -15], [-58.5, -9.5], [-55, -0.5], [-59.5, 7], [-70, 9], [-84, 8],
    [-102, 12], [-111, 24], [-107, 39], [-97, 46],
  ],
  start: { x: -40, z: 49 },
  roadMin: 2.4,
  roadMax: 11.5,
  coastSdf,
  beachWeight,
  naturalHeight,
};
