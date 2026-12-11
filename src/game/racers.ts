/** Visual racers: local fixed-step driver, remote interpolation, parking & placement tweens. */
import * as THREE from 'three';
import { AIDriver } from '../shared/ai';
import { angleLerp, clamp, easeInOutCubic, lerp, wrapAngle } from '../shared/math';
import { createCar, forwardSpeed, PHYS_DT, placeCar, type CarInput, type CarState, stepCar, collideWithPoint } from '../shared/physics';
import { CARS, type PackedState, PF_BOOST, PF_FINISHED } from '../shared/protocol';
import { heightAt, projectOnTrack, type Track } from '../shared/track';
import { CarModel } from '../world/car';

export const INTERP_DELAY = 120; // ms behind the server clock for remote cars

interface Snap {
  t: number;
  x: number;
  z: number;
  y: number;
  h: number;
  vx: number;
  vz: number;
  steer: number;
  drift: number;
  progress: number;
  flags: number;
}

/** Fixed-timestep physics for a car simulated on this machine (player, demo or autopilot). */
export class LocalDriver {
  readonly car: CarState;
  private prev = { x: 0, z: 0, y: 0, h: 0 };
  private acc = 0;
  ai: AIDriver | null = null;
  maxMul = 1;
  lastAccel = 0;

  constructor(readonly track: Track, x: number, z: number, h: number) {
    this.car = createCar(track, x, z, h);
    this.syncPrev();
  }

  syncPrev() {
    const c = this.car;
    this.prev.x = c.x;
    this.prev.z = c.z;
    this.prev.y = c.y;
    this.prev.h = c.h;
  }

  place(x: number, z: number, h: number) {
    placeCar(this.car, this.track, x, z, h);
    this.syncPrev();
    this.acc = 0;
  }

  /** Advance the simulation; returns the interpolation alpha for rendering. */
  step(dt: number, input: CarInput | null, obstacles: { x: number; z: number; vx: number; vz: number }[]) {
    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= PHYS_DT) {
      this.acc -= PHYS_DT;
      this.syncPrev();
      const v0 = forwardSpeed(this.car);
      const inp = this.ai ? this.ai.update(this.car, this.track, PHYS_DT, obstacles) : input ?? IDLE;
      stepCar(this.car, inp, this.track, PHYS_DT, this.ai ? this.ai.speedMul : this.maxMul);
      for (const o of obstacles) {
        if (Math.abs(o.x - this.car.x) > 5 || Math.abs(o.z - this.car.z) > 5) continue;
        collideWithPoint(this.car, o.x, o.z, o.vx, o.vz, 0.5);
      }
      this.lastAccel = (forwardSpeed(this.car) - v0) / PHYS_DT;
    }
    return this.acc / PHYS_DT;
  }

  interp(alpha: number, out: { x: number; y: number; z: number; h: number }) {
    const c = this.car, p = this.prev;
    out.x = lerp(p.x, c.x, alpha);
    out.z = lerp(p.z, c.z, alpha);
    out.y = lerp(p.y, c.y, alpha);
    out.h = angleLerp(p.h, c.h, alpha);
    return out;
  }
}

const IDLE: CarInput = { throttle: 0, brake: 0, steer: 0, drift: false };

export type RacerMode = 'local' | 'remote' | 'parked';

export class RacerView {
  readonly model: CarModel;
  mode: RacerMode = 'parked';
  driver: LocalDriver | null = null;
  // displayed state
  x = 0;
  y = 0;
  z = 0;
  h = 0;
  vx = 0;
  vz = 0;
  speed = 0;
  steer = 0;
  drift = 0;
  boost = false;
  progress = 0;
  finished = false;
  accel = 0;
  yawRate = 0;
  grade = 0;
  lastSnapAt = 0;
  // remote smoothing
  private snaps: Snap[] = [];
  private err = { x: 0, z: 0, h: 0 };
  private lastTarget: { x: number; z: number; h: number } | null = null;
  private lastSpeed = 0;
  // pick-up-and-place tween
  private tween: { fx: number; fz: number; fy: number; fh: number; tx: number; tz: number; ty: number; th: number; t: number; dur: number; delay: number } | null = null;
  private parkedAt = { x: 0, z: 0, y: 0, h: 0 };
  private tmp = { x: 0, y: 0, z: 0, h: 0 };
  trackIdx = -1;
  visible = true;

  constructor(
    readonly id: string,
    public name: string,
    public color: number,
    readonly isLocal: boolean,
    private track: Track,
  ) {
    this.model = new CarModel(color);
  }

  get colorHex() {
    return CARS[this.color]?.hex ?? '#e8544a';
  }

  /** Park at a pose (immediately). */
  park(x: number, z: number, h: number) {
    this.mode = 'parked';
    const p = projectOnTrack(this.track, x, z, -1);
    const y = heightAt(this.track, p.idx, p.t);
    this.parkedAt = { x, z, y, h };
    this.x = x;
    this.z = z;
    this.y = y;
    this.h = h;
    this.vx = this.vz = this.speed = 0;
    this.tween = null;
  }

  /** Toy-like "lift and drop" onto a new pose. */
  placeTo(x: number, z: number, h: number, delay = 0, dur = 1.1) {
    const p = projectOnTrack(this.track, x, z, -1);
    const y = heightAt(this.track, p.idx, p.t);
    const d = Math.hypot(x - this.x, z - this.z);
    if (d < 0.5 && Math.abs(wrapAngle(h - this.h)) < 0.05) {
      this.park(x, z, h);
      return;
    }
    this.mode = 'parked';
    this.parkedAt = { x, z, y, h };
    this.tween = { fx: this.x, fz: this.z, fy: this.y, fh: this.h, tx: x, tz: z, ty: y, th: h, t: 0, dur: dur + Math.min(0.8, d / 200), delay };
  }

  /** Appear by dropping onto the current parked pose from above. */
  dropIn(delay = 0) {
    const p = this.parkedAt;
    this.tween = { fx: p.x, fz: p.z, fy: p.y + 16, fh: p.h + 0.6, tx: p.x, tz: p.z, ty: p.y, th: p.h, t: 0, dur: 0.75, delay };
    this.y = p.y + 16;
  }

  get placing() {
    return !!this.tween;
  }

  pushSnap(t: number, s: PackedState) {
    const snap: Snap = { t, x: s[0], z: s[1], y: s[2], h: s[3], vx: s[4], vz: s[5], steer: s[6], drift: s[7], progress: s[8], flags: s[9] };
    const last = this.snaps[this.snaps.length - 1];
    if (last && t <= last.t) return;
    this.snaps.push(snap);
    if (this.snaps.length > 40) this.snaps.shift();
    this.lastSnapAt = performance.now();
    this.progress = snap.progress;
    this.finished = !!(snap.flags & PF_FINISHED);
  }

  get hasFreshSnaps() {
    return performance.now() - this.lastSnapAt < 1500;
  }

  clearSnaps() {
    this.snaps.length = 0;
    this.lastTarget = null;
    this.err.x = this.err.z = this.err.h = 0;
  }

  /** Update displayed state. `renderTime` is server ms for remote interpolation. */
  update(dt: number, renderTime: number, alpha: number) {
    const px = this.x, pz = this.z, ph = this.h;
    if (this.tween) {
      const tw = this.tween;
      tw.t += dt;
      const k = clamp((tw.t - tw.delay) / tw.dur, 0, 1);
      const e = easeInOutCubic(k);
      this.x = lerp(tw.fx, tw.tx, e);
      this.z = lerp(tw.fz, tw.tz, e);
      this.y = lerp(tw.fy, tw.ty, e);
      this.h = angleLerp(tw.fh, tw.th, e);
      const lift = tw.fx === tw.tx && tw.fz === tw.tz ? 0 : Math.sin(Math.PI * k);
      this.model.hop = lift * 7;
      if (k >= 1) {
        this.tween = null;
        this.model.hop = 0;
      }
      this.vx = this.vz = this.speed = 0;
    } else if (this.mode === 'local' && this.driver) {
      const c = this.driver.car;
      this.driver.interp(alpha, this.tmp);
      this.x = this.tmp.x;
      this.y = this.tmp.y;
      this.z = this.tmp.z;
      this.h = this.tmp.h;
      this.vx = c.vx;
      this.vz = c.vz;
      this.speed = forwardSpeed(c);
      this.steer = c.steer;
      this.drift = c.drift;
      this.boost = c.boost > 0;
      this.progress = c.progress;
      this.accel = this.driver.lastAccel;
      this.grade = c.grade;
      this.trackIdx = c.idx;
    } else if (this.mode === 'remote') {
      this.sampleRemote(dt, renderTime);
    } else {
      const p = this.parkedAt;
      this.x = p.x;
      this.y = p.y;
      this.z = p.z;
      this.h = p.h;
      this.vx = this.vz = this.speed = 0;
      this.drift = 0;
      this.boost = false;
    }
    if (dt > 0) {
      this.yawRate = wrapAngle(this.h - ph) / dt;
      if (this.mode === 'remote') {
        const sp = Math.hypot(this.x - px, this.z - pz) / dt;
        this.accel = lerp(this.accel, (sp - this.lastSpeed) / dt, 0.2);
        this.lastSpeed = sp;
      }
    }
  }

  private sampleRemote(dt: number, rt: number) {
    const S = this.snaps;
    if (!S.length) return;
    let tx: number, tz: number, ty: number, th: number, vx: number, vz: number;
    let a: Snap, b: Snap | null = null;
    // find the pair around rt
    let i = S.length - 1;
    while (i > 0 && S[i].t > rt) i--;
    a = S[i];
    if (i < S.length - 1) b = S[i + 1];
    if (b && rt >= a.t) {
      const span = (b.t - a.t) / 1000;
      const u = clamp((rt - a.t) / (b.t - a.t), 0, 1);
      // cubic Hermite on position using velocities
      const u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      tx = h00 * a.x + h10 * span * a.vx + h01 * b.x + h11 * span * b.vx;
      tz = h00 * a.z + h10 * span * a.vz + h01 * b.z + h11 * span * b.vz;
      ty = lerp(a.y, b.y, u);
      th = angleLerp(a.h, b.h, u);
      vx = lerp(a.vx, b.vx, u);
      vz = lerp(a.vz, b.vz, u);
      this.steer = lerp(a.steer, b.steer, u);
      this.drift = lerp(a.drift, b.drift, u);
      this.boost = !!(b.flags & PF_BOOST);
    } else {
      // extrapolate briefly past the newest snapshot, then hold
      const last = S[S.length - 1];
      const ahead = clamp((rt - last.t) / 1000, 0, 0.35);
      tx = last.x + last.vx * ahead;
      tz = last.z + last.vz * ahead;
      ty = last.y;
      th = last.h;
      vx = last.vx;
      vz = last.vz;
      this.steer = last.steer;
      this.drift = last.drift;
      this.boost = !!(last.flags & PF_BOOST);
    }
    // absorb corrections smoothly (no visible teleports), snap only on huge jumps
    if (this.lastTarget) {
      const jx = tx - this.lastTarget.x, jz = tz - this.lastTarget.z;
      const expected = Math.hypot(vx, vz) * dt + 0.5;
      const jump = Math.hypot(jx, jz);
      if (jump > 25) {
        this.err.x = this.err.z = this.err.h = 0;
      } else if (jump > expected) {
        const excess = (jump - expected) / jump;
        this.err.x -= jx * excess;
        this.err.z -= jz * excess;
      }
    }
    this.lastTarget = { x: tx, z: tz, h: th };
    const k = Math.exp(-9 * dt);
    this.err.x *= k;
    this.err.z *= k;
    this.x = tx + this.err.x;
    this.z = tz + this.err.z;
    this.y = lerp(this.y || ty, ty, 1 - Math.exp(-20 * dt));
    this.h = angleLerp(this.h, th, 1 - Math.exp(-30 * dt));
    this.vx = vx;
    this.vz = vz;
    this.speed = Math.hypot(vx, vz) * (Math.cos(Math.atan2(vx, vz) - th) >= 0 ? 1 : -1);
    const p = projectOnTrack(this.track, this.x, this.z, this.trackIdx, this.trackIdx < 0 ? 0 : 20);
    this.trackIdx = p.idx;
    this.grade = this.track.y[(p.idx + 1) % this.track.n] - this.track.y[p.idx];
  }

  /** Push the display state into the 3D model. */
  apply(dt: number) {
    const m = this.model;
    m.root.position.set(this.x, this.y, this.z);
    m.root.rotation.y = this.h;
    m.root.visible = this.visible;
    m.animate(dt, {
      speed: this.speed,
      accel: this.accel,
      yawRate: this.yawRate,
      steer: this.steer,
      drift: this.drift,
      boost: this.boost,
      grade: this.grade,
    });
  }

  dispose(parent: THREE.Object3D) {
    parent.remove(this.model.root);
    this.model.dispose();
  }
}
