/**
 * Track sampling and spatial queries for any map (see ./maps).
 * Pure TS (no three.js) so the server can use the same track data.
 */
import { clamp, lerp } from './math';
import type { MapDef } from './maps/types';

export const MAX_PLAYERS = 8;
export const ROAD_HALF_WIDTH = 5;
export const SHOULDER = 3.2; // grass verge the car can use (slow)
export const SPACING = 1; // sample spacing in world units

export const FLAG_BRIDGE = 1;
export const FLAG_TUNNEL = 2;

export interface TrackProjection {
  idx: number; // segment start sample
  t: number; // 0..1 along segment
  lat: number; // signed lateral offset (+ = right side of travel)
  s: number; // distance along the lap
  dist: number;
}

export interface Track {
  mapId: string;
  n: number;
  length: number;
  hw: number;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  tx: Float32Array; // unit tangent
  tz: Float32Array;
  nx: Float32Array; // unit right normal
  nz: Float32Array;
  s: Float32Array;
  curv: Float32Array; // signed curvature (1/radius), + = turning right
  wall: Float32Array; // max |lateral| allowed
  flags: Uint8Array;
  checkpoints: number[]; // sample indices
}

/** Centripetal Catmull-Rom through a closed loop of 2D points. */
function catmullRomClosed(pts: [number, number][], samplesPerSeg: number) {
  const out: [number, number][] = [];
  const n = pts.length;
  const alpha = 0.5;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const tj = (a: [number, number], b: [number, number], t: number) =>
      t + Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), alpha);
    const t0 = 0, t1 = tj(p0, p1, t0), t2 = tj(p1, p2, t1), t3 = tj(p2, p3, t2);
    for (let k = 0; k < samplesPerSeg; k++) {
      const t = lerp(t1, t2, k / samplesPerSeg);
      const A1 = mix2(p0, p1, (t1 - t) / (t1 - t0), (t - t0) / (t1 - t0));
      const A2 = mix2(p1, p2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1));
      const A3 = mix2(p2, p3, (t3 - t) / (t3 - t2), (t - t2) / (t3 - t2));
      const B1 = mix2(A1, A2, (t2 - t) / (t2 - t0), (t - t0) / (t2 - t0));
      const B2 = mix2(A2, A3, (t3 - t) / (t3 - t1), (t - t1) / (t3 - t1));
      out.push(mix2(B1, B2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1)));
    }
  }
  return out;
}
const mix2 = (a: [number, number], b: [number, number], wa: number, wb: number): [number, number] => [
  a[0] * wa + b[0] * wb,
  a[1] * wa + b[1] * wb,
];

/** Resample a closed polyline to uniform spacing. */
function resample(pts: [number, number][], spacing: number) {
  const n = pts.length;
  const cum = [0];
  for (let i = 1; i <= n; i++) {
    const a = pts[i - 1], b = pts[i % n];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[n];
  const count = Math.round(total / spacing);
  const step = total / count;
  const out: [number, number][] = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const d = k * step;
    while (cum[seg + 1] < d) seg++;
    const a = pts[seg], b = pts[(seg + 1) % n];
    const t = (d - cum[seg]) / (cum[seg + 1] - cum[seg] || 1);
    out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
  }
  return { out, step };
}

function smoothCircular(arr: Float32Array, radius: number, passes: number) {
  const n = arr.length;
  let src = arr.slice();
  for (let p = 0; p < passes; p++) {
    const dst = new Float32Array(n);
    let acc = 0;
    for (let k = -radius; k <= radius; k++) acc += src[(k + n) % n];
    for (let i = 0; i < n; i++) {
      dst[i] = acc / (2 * radius + 1);
      acc += src[(i + radius + 1) % n] - src[(i - radius + n) % n];
    }
    src = dst;
  }
  arr.set(src);
}

/** Collapse runs of a flag shorter than minLen; bridge gaps shorter than gap. */
function cleanRuns(mask: Uint8Array, minLen: number, gap: number) {
  const n = mask.length;
  const fill = (v: number, maxLen: number) => {
    // find runs of value v (circularly) shorter than maxLen and invert them
    const start = mask.findIndex((m) => m !== v);
    if (start < 0) return;
    let i = 0;
    while (i < n) {
      const idx = (start + i) % n;
      if (mask[idx] === v) {
        let len = 0;
        while (len < n && mask[(idx + len) % n] === v) len++;
        if (len < maxLen) for (let k = 0; k < len; k++) mask[(idx + k) % n] = v ? 0 : 1;
        i += len;
      } else i++;
    }
  };
  fill(0, gap);
  fill(1, minLen);
}

const cache = new Map<string, Track>();

export function buildTrack(map: MapDef): Track {
  const hit = cache.get(map.id);
  if (hit) return hit;
  const naturalHeight = map.naturalHeight;
  const START_POINT = map.start;
  const dense = catmullRomClosed(map.control, 40);
  const { out: raw } = resample(dense, SPACING);

  // rotate so sample 0 is the start line
  let best = 0, bestD = Infinity;
  raw.forEach(([x, z], i) => {
    const d = (x - START_POINT.x) ** 2 + (z - START_POINT.z) ** 2;
    if (d < bestD) (bestD = d), (best = i);
  });
  const pts = raw.slice(best).concat(raw.slice(0, best));
  const { out: P, step } = resample(pts, SPACING);
  const n = P.length;

  const x = new Float32Array(n), z = new Float32Array(n), y = new Float32Array(n);
  const tx = new Float32Array(n), tz = new Float32Array(n), nx = new Float32Array(n), nz = new Float32Array(n);
  const s = new Float32Array(n), curv = new Float32Array(n), wall = new Float32Array(n);
  const flags = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    x[i] = P[i][0];
    z[i] = P[i][1];
    s[i] = i * step;
  }
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    let dx = x[b] - x[a], dz = z[b] - z[a];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    tx[i] = dx;
    tz[i] = dz;
    nx[i] = -dz;
    nz[i] = dx;
  }
  // curvature from heading change over a small window
  const W = 4;
  for (let i = 0; i < n; i++) {
    const a = (i - W + n) % n, b = (i + W) % n;
    const ha = Math.atan2(tx[a], tz[a]), hb = Math.atan2(tx[b], tz[b]);
    let dh = hb - ha;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    curv[i] = -dh / (2 * W * step); // heading (atan2(x,z)) decreases when turning right
  }

  // --- height profile: follow the terrain, span water, tunnel through mountains
  const nat = new Float32Array(n);
  for (let i = 0; i < n; i++) nat[i] = naturalHeight(x[i], z[i]);
  const prof = new Float32Array(n);
  const wet = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    // sample across the road so narrow water is detected too
    let minH = nat[i];
    for (const o of [-ROAD_HALF_WIDTH, ROAD_HALF_WIDTH]) minH = Math.min(minH, naturalHeight(x[i] + nx[i] * o, z[i] + nz[i] * o));
    wet[i] = minH < 0.9 ? 1 : 0;
    prof[i] = clamp(nat[i], map.roadMin, map.roadMax);
  }
  cleanRuns(wet, 3, 6);
  // interpolate heights across water spans (plus a little clearance)
  for (let i = 0; i < n; i++) {
    if (!wet[i] || wet[(i - 1 + n) % n]) continue;
    let j = i;
    while (wet[j % n]) j++;
    const a = prof[(i - 1 + n) % n], b = prof[j % n];
    const len = j - i + 1;
    for (let k = i; k < j; k++) {
      const t = (k - i + 1) / len;
      prof[k % n] = Math.max(lerp(a, b, t), 5.2);
    }
  }
  smoothCircular(prof, 16, 4);
  // lift water crossings so bridges have proper clearance, easing in over the approach
  const lift = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (!wet[i] || wet[(i - 1 + n) % n]) continue;
    let j = i, lo = Infinity;
    while (wet[j % n]) lo = Math.min(lo, prof[j++ % n]);
    const need = Math.max(0, 5.4 - lo);
    const ramp = 26;
    for (let k = i - ramp; k < j + ramp; k++) {
      const edge = k < i ? (k - (i - ramp)) / ramp : k >= j ? (j + ramp - k) / ramp : 1;
      const w = 0.5 - 0.5 * Math.cos(Math.PI * clamp(edge, 0, 1));
      const m = ((k % n) + n) % n;
      lift[m] = Math.max(lift[m], need * w);
    }
  }
  for (let i = 0; i < n; i++) y[i] = prof[i] + lift[i];

  // flags
  const bridge = new Uint8Array(n), tunnel = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    bridge[i] = (nat[i] < y[i] - 2.4 && wet[i]) || (map.landBridges && nat[i] < y[i] - 7) ? 1 : 0;
    tunnel[i] = nat[i] > y[i] + 5.5 ? 1 : 0;
  }
  cleanRuns(bridge, 6, 8);
  cleanRuns(tunnel, 10, 6);
  for (let i = 0; i < n; i++) {
    flags[i] = (bridge[i] ? FLAG_BRIDGE : 0) | (tunnel[i] ? FLAG_TUNNEL : 0);
    wall[i] = flags[i] ? ROAD_HALF_WIDTH - 0.9 : ROAD_HALF_WIDTH + SHOULDER;
  }
  // soften wall transitions so cars aren't snapped when entering a bridge
  const w2 = wall.slice();
  for (let i = 0; i < n; i++) {
    let m = w2[i];
    for (let k = -6; k <= 6; k++) m = Math.min(m, w2[(i + k + n) % n] + Math.abs(k) * 0.55);
    wall[i] = m;
  }

  const length = n * step;
  const checkpoints = [0.25, 0.5, 0.75].map((f) => Math.round(f * n));
  const track: Track = { mapId: map.id, n, length, hw: ROAD_HALF_WIDTH, x, z, y, tx, tz, nx, nz, s, curv, wall, flags, checkpoints };
  cache.set(map.id, track);
  return track;
}

/**
 * Nearest point on the track to (px, pz), searching a window around a hint
 * (keeps cars on "their" section where the road passes near itself).
 */
export function projectOnTrack(tr: Track, px: number, pz: number, hint: number, window = 14, out?: TrackProjection): TrackProjection {
  const n = tr.n;
  let bi = -1, bd = Infinity;
  if (hint < 0) {
    for (let i = 0; i < n; i++) {
      const d = (tr.x[i] - px) ** 2 + (tr.z[i] - pz) ** 2;
      if (d < bd) (bd = d), (bi = i);
    }
  } else {
    for (let k = -window; k <= window; k++) {
      const i = (hint + k + n) % n;
      const d = (tr.x[i] - px) ** 2 + (tr.z[i] - pz) ** 2;
      if (d < bd) (bd = d), (bi = i);
    }
  }
  // refine on the adjacent segments
  const r = out ?? { idx: 0, t: 0, lat: 0, s: 0, dist: 0 };
  let bestDist = Infinity;
  for (const a of [(bi - 1 + n) % n, bi]) {
    const b = (a + 1) % n;
    const sx = tr.x[b] - tr.x[a], sz = tr.z[b] - tr.z[a];
    const l2 = sx * sx + sz * sz || 1;
    const t = clamp(((px - tr.x[a]) * sx + (pz - tr.z[a]) * sz) / l2, 0, 1);
    const cx = tr.x[a] + sx * t, cz = tr.z[a] + sz * t;
    const d = Math.hypot(px - cx, pz - cz);
    if (d < bestDist) {
      bestDist = d;
      r.idx = a;
      r.t = t;
      const nxv = lerp(tr.nx[a], tr.nx[b], t), nzv = lerp(tr.nz[a], tr.nz[b], t);
      r.lat = (px - cx) * nxv + (pz - cz) * nzv;
      r.s = (tr.s[a] + t * Math.sqrt(l2)) % tr.length;
    }
  }
  r.dist = bestDist;
  return r;
}

export function heightAt(tr: Track, idx: number, t: number) {
  return lerp(tr.y[idx], tr.y[(idx + 1) % tr.n], t);
}

/** Sample position/tangent at an arbitrary lap distance. */
export function pointAt(tr: Track, dist: number) {
  const L = tr.length;
  const d = ((dist % L) + L) % L;
  const f = d / (L / tr.n);
  const i = Math.floor(f) % tr.n, j = (i + 1) % tr.n, t = f - Math.floor(f);
  return {
    i,
    x: lerp(tr.x[i], tr.x[j], t),
    z: lerp(tr.z[i], tr.z[j], t),
    y: lerp(tr.y[i], tr.y[j], t),
    tx: lerp(tr.tx[i], tr.tx[j], t),
    tz: lerp(tr.tz[i], tr.tz[j], t),
    nx: lerp(tr.nx[i], tr.nx[j], t),
    nz: lerp(tr.nz[i], tr.nz[j], t),
  };
}

/** Starting grid: two staggered columns behind the line. */
export function gridSlot(tr: Track, slot: number) {
  const row = Math.floor(slot / 2), col = slot % 2;
  const back = 7 + row * 7.5 + col * 3.6;
  const p = pointAt(tr, -back);
  const lat = (col === 0 ? -1 : 1) * tr.hw * 0.46;
  return { x: p.x + p.nx * lat, z: p.z + p.nz * lat, y: p.y, h: Math.atan2(p.tx, p.tz) };
}
