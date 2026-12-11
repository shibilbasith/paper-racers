/**
 * Arcade car physics for the local player, autopilot and the menu's scenery cars.
 * Fixed-step (60 Hz) and deterministic given the same inputs.
 */
import { clamp, lerp, moveTowards } from './math';
import { heightAt, projectOnTrack, type Track, type TrackProjection } from './track';

export const PHYS_DT = 1 / 60;

export const CAR = {
  maxSpeed: 33,
  accel: 25,
  brake: 48,
  reverseAccel: 16,
  maxReverse: 11,
  coast: 5,
  turnRate: 2.5,
  grip: 13,
  driftGrip: 2.2,
  offroadMax: 0.58,
  boostMul: 1.24,
  radius: 1.95,
};

export interface CarInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 left .. +1 right
  drift: boolean;
}

export interface CarState {
  x: number;
  z: number;
  y: number;
  h: number; // heading: forward = (sin h, cos h)
  vx: number;
  vz: number;
  steer: number;
  yawRate: number;
  drifting: boolean;
  driftDir: number;
  driftTime: number;
  drift: number; // 0..1 smoothed
  boost: number; // seconds of boost left
  lastBoost: number; // strength of last granted boost (for fx)
  idx: number;
  lat: number;
  sLap: number;
  lap: number; // wrap counter (starts at -1 behind the line)
  progress: number; // continuous race distance
  offroad: boolean;
  wallHit: number;
  grade: number;
}

const _proj: TrackProjection = { idx: 0, t: 0, lat: 0, s: 0, dist: 0 };

export function createCar(tr: Track, x: number, z: number, h: number): CarState {
  const c: CarState = {
    x, z, y: 0, h, vx: 0, vz: 0, steer: 0, yawRate: 0,
    drifting: false, driftDir: 0, driftTime: 0, drift: 0, boost: 0, lastBoost: 0,
    idx: -1, lat: 0, sLap: 0, lap: 0, progress: 0, offroad: false, wallHit: 0, grade: 0,
  };
  placeCar(c, tr, x, z, h);
  return c;
}

/** Teleport a car (grid placement / reset) and re-derive its track progress. */
export function placeCar(c: CarState, tr: Track, x: number, z: number, h: number, keepProgress = false) {
  const p = projectOnTrack(tr, x, z, keepProgress ? c.idx : -1, 40, _proj);
  c.x = x;
  c.z = z;
  c.h = h;
  c.vx = c.vz = 0;
  c.steer = c.yawRate = 0;
  c.drifting = false;
  c.drift = c.driftTime = c.boost = 0;
  c.idx = p.idx;
  c.lat = p.lat;
  c.y = heightAt(tr, p.idx, p.t);
  if (!keepProgress) {
    c.sLap = p.s;
    c.lap = p.s > tr.length / 2 ? -1 : 0; // behind the start line counts as lap -1
    c.progress = c.lap * tr.length + c.sLap;
  } else {
    updateProgress(c, tr, p.s);
  }
}

function updateProgress(c: CarState, tr: Track, s: number) {
  const L = tr.length;
  const ds = s - c.sLap;
  if (ds < -L / 2) c.lap++;
  else if (ds > L / 2) c.lap--;
  c.sLap = s;
  c.progress = c.lap * L + s;
}

export function carSpeed(c: CarState) {
  return Math.hypot(c.vx, c.vz);
}
export function forwardSpeed(c: CarState) {
  return c.vx * Math.sin(c.h) + c.vz * Math.cos(c.h);
}

export function stepCar(c: CarState, inp: CarInput, tr: Track, dt = PHYS_DT, maxMul = 1) {
  const fx = Math.sin(c.h), fz = Math.cos(c.h);
  const rx = -fz, rz = fx;
  let vf = c.vx * fx + c.vz * fz;
  let vl = c.vx * rx + c.vz * rz;

  // --- steering input smoothing (quicker when centering / reversing direction)
  const target = clamp(inp.steer, -1, 1);
  const rate = target === 0 ? 7 : Math.sign(target) !== Math.sign(c.steer) && c.steer !== 0 ? 10 : 5.2;
  c.steer = moveTowards(c.steer, target, rate * dt);

  // --- drift
  if (!c.drifting && inp.drift && Math.abs(c.steer) > 0.3 && vf > 12) {
    c.drifting = true;
    c.driftDir = Math.sign(c.steer);
    c.driftTime = 0;
  }
  if (c.drifting && (!inp.drift || vf < 7 || c.wallHit > 6)) {
    c.drifting = false;
    if (c.driftTime > 0.6 && vf > 10) {
      c.boost = Math.min(1.5, 0.45 + c.driftTime * 0.45);
      c.lastBoost = c.boost;
    }
  }
  if (c.drifting) c.driftTime += dt;
  c.drift = moveTowards(c.drift, c.drifting ? 1 : 0, dt * 5);

  // --- engine / brakes
  const boosting = c.boost > 0;
  const maxV = CAR.maxSpeed * maxMul * (c.offroad ? CAR.offroadMax : 1) * (boosting ? CAR.boostMul : 1);
  const thr = boosting ? Math.max(inp.throttle, 0.6) : inp.throttle;
  if (thr > 0 && vf < maxV) {
    const taper = 1 - clamp(vf / maxV, 0, 1) * 0.62;
    vf += CAR.accel * thr * taper * (boosting ? 1.7 : 1) * dt;
  }
  if (inp.brake > 0) {
    if (vf > 0.6) vf -= CAR.brake * inp.brake * dt;
    else vf = Math.max(-CAR.maxReverse, vf - CAR.reverseAccel * inp.brake * dt);
  }
  if (thr <= 0 && inp.brake <= 0) vf = moveTowards(vf, 0, CAR.coast * dt);
  if (vf > maxV) vf = moveTowards(vf, maxV, (c.offroad ? 34 : 14) * dt);
  if (c.drifting) vf -= 2.2 * dt;

  // --- yaw
  const sAbs = Math.abs(vf);
  const turnFactor = clamp(sAbs / 8, 0, 1) * (1 - 0.32 * clamp(sAbs / CAR.maxSpeed, 0, 1));
  let yaw = -c.steer * CAR.turnRate * turnFactor * (vf < -0.2 ? -1 : 1);
  // drifting: always rotates into the drift; steering tightens (into) or widens (counter) the arc
  if (c.drifting) yaw = -(c.driftDir * 0.55 + c.steer * 0.45) * CAR.turnRate * turnFactor;
  c.yawRate = lerp(c.yawRate, yaw, 1 - Math.exp(-14 * dt));

  // --- lateral grip
  const grip = lerp(CAR.grip, CAR.driftGrip, c.drift) * (c.offroad ? 0.75 : 1);
  vl *= Math.exp(-grip * dt);

  c.vx = fx * vf + rx * vl;
  c.vz = fz * vf + rz * vl;
  c.h += c.yawRate * dt;

  // arcade drift: the tail may swing out, but never past ~34° (no spin-outs)
  const sp = Math.hypot(c.vx, c.vz);
  if (sp > 4 && vf > 0) {
    const vh = Math.atan2(c.vx, c.vz);
    let slip = c.h - vh;
    slip = Math.atan2(Math.sin(slip), Math.cos(slip));
    const maxSlip = 0.6;
    if (Math.abs(slip) > maxSlip) {
      const nh = c.h - Math.sign(slip) * maxSlip;
      const keep = 0.995;
      c.vx = Math.sin(nh) * sp * keep;
      c.vz = Math.cos(nh) * sp * keep;
    }
  }
  c.x += c.vx * dt;
  c.z += c.vz * dt;

  // --- track constraint (barriers / verges)
  const p = projectOnTrack(tr, c.x, c.z, c.idx, 14, _proj);
  c.idx = p.idx;
  const j = (p.idx + 1) % tr.n;
  const wall = lerp(tr.wall[p.idx], tr.wall[j], p.t);
  const nxv = lerp(tr.nx[p.idx], tr.nx[j], p.t), nzv = lerp(tr.nz[p.idx], tr.nz[j], p.t);
  c.wallHit = 0;
  let lat = p.lat;
  const lim = wall - 1.1; // car half-width
  if (Math.abs(lat) > lim) {
    const sg = Math.sign(lat);
    const over = Math.abs(lat) - lim;
    c.x -= nxv * sg * over;
    c.z -= nzv * sg * over;
    lat = sg * lim;
    const vn = (c.vx * nxv + c.vz * nzv) * sg;
    if (vn > 0) {
      c.vx -= nxv * sg * vn * 1.35;
      c.vz -= nzv * sg * vn * 1.35;
      const scrape = 1 - clamp(vn / 40, 0, 0.35);
      c.vx *= scrape;
      c.vz *= scrape;
      c.wallHit = vn;
      // nudge heading back along the road so walls feel forgiving
      const th = Math.atan2(tr.tx[p.idx], tr.tz[p.idx]);
      const fwd = Math.cos(c.h - th) > 0 ? th : th + Math.PI;
      let d = fwd - c.h;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      c.h += d * 0.12;
    }
  }
  c.lat = lat;
  c.offroad = Math.abs(lat) > tr.hw + 0.4;

  const ny = heightAt(tr, p.idx, p.t);
  c.grade = (tr.y[j] - tr.y[p.idx]) * Math.cos(c.h - Math.atan2(tr.tx[p.idx], tr.tz[p.idx]));
  c.y = ny;
  updateProgress(c, tr, p.s);
  if (c.boost > 0) c.boost = Math.max(0, c.boost - dt);
}

/** Push car `a` out of a circle at (bx,bz); returns impact speed. */
export function collideWithPoint(a: CarState, bx: number, bz: number, bvx: number, bvz: number, massShare = 0.5) {
  const dx = a.x - bx, dz = a.z - bz;
  const d = Math.hypot(dx, dz);
  const minD = CAR.radius * 2;
  if (d >= minD || d < 1e-4) return 0;
  const ux = dx / d, uz = dz / d;
  const push = (minD - d) * massShare * 1.05;
  a.x += ux * push;
  a.z += uz * push;
  const rel = (a.vx - bvx) * ux + (a.vz - bvz) * uz;
  if (rel < 0) {
    const j = -rel * (1 + 0.25) * massShare;
    a.vx += ux * j;
    a.vz += uz * j;
    return -rel;
  }
  return 0;
}

/** Put the car back on the road centre, facing forward (R key). */
export function resetCar(c: CarState, tr: Track) {
  const i = c.idx < 0 ? 0 : c.idx;
  const back = (i - 2 + tr.n) % tr.n;
  placeCar(c, tr, tr.x[back], tr.z[back], Math.atan2(tr.tx[back], tr.tz[back]), true);
}
