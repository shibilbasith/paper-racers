/**
 * Autopilot driver (menu scenery cars, cruising after you finish, ?autopilot test flag):
 * follows the racing line with lane changes, braking for corners.
 */
import { clamp, rng, type Rng, wrapAngle } from './math';
import { CAR, type CarInput, type CarState, forwardSpeed, resetCar } from './physics';
import type { Track } from './track';

export interface AIOptions {
  skill: number; // 0.8 .. 1
  seed: number;
}

export class AIDriver {
  skill: number;
  lane = 0;
  laneTarget = 0;
  private r: Rng;
  private laneTimer = 0;
  private stuck = 0;
  private reverseT = 0;
  speedMul = 1; // rubber-banding / cooldown
  readonly input: CarInput = { throttle: 0, brake: 0, steer: 0, drift: false };

  constructor(opts: AIOptions) {
    this.skill = opts.skill;
    this.r = rng(opts.seed);
    this.laneTarget = this.lane = (this.r() - 0.5) * 4;
  }

  update(c: CarState, tr: Track, dt: number, others?: ArrayLike<{ x: number; z: number }>): CarInput {
    const inp = this.input;
    const n = tr.n;
    const v = forwardSpeed(c);

    // lane wandering
    this.laneTimer -= dt;
    if (this.laneTimer <= 0) {
      this.laneTimer = 2.5 + this.r() * 4;
      this.laneTarget = (this.r() - 0.5) * tr.hw * 1.0;
    }
    // prefer the inside of upcoming corners
    const ahead = (c.idx + 18) % n;
    const bias = clamp(tr.curv[ahead] * 60, -1, 1) * tr.hw * 0.35;

    // simple avoidance: shift away from a car right in front
    let avoid = 0;
    if (others) {
      const fx = Math.sin(c.h), fz = Math.cos(c.h);
      for (let k = 0; k < others.length; k++) {
        const o = others[k];
        const dx = o.x - c.x, dz = o.z - c.z;
        const along = dx * fx + dz * fz;
        if (along < 1 || along > 11) continue;
        const side = dx * -fz + dz * fx;
        if (Math.abs(side) < 3.2) avoid += (side >= 0 ? -1 : 1) * (3.4 - Math.abs(side)) * 0.9;
      }
    }
    const laneGoal = clamp(this.laneTarget + bias + avoid, -tr.hw * 0.62, tr.hw * 0.62);
    this.lane += (laneGoal - this.lane) * (1 - Math.exp(-1.6 * dt));

    // steering towards a look-ahead point
    const look = 6 + Math.max(0, v) * 0.42;
    const ti = (c.idx + Math.round(look)) % n;
    const px = tr.x[ti] + tr.nx[ti] * this.lane, pz = tr.z[ti] + tr.nz[ti] * this.lane;
    const want = Math.atan2(px - c.x, pz - c.z);
    const err = wrapAngle(want - c.h);
    inp.steer = clamp(-err * 2.6, -1, 1);

    // speed target from upcoming curvature
    let maxK = 0;
    for (let d = 4; d < 12 + v * 1.25; d += 2) maxK = Math.max(maxK, Math.abs(tr.curv[(c.idx + d) % n]));
    const cornerV = maxK > 1e-4 ? (2.05 * this.skill) / maxK : 999;
    const vt = Math.min(CAR.maxSpeed * (0.9 + 0.1 * this.skill) * this.speedMul, cornerV);
    if (v > vt + 1.5) {
      inp.throttle = 0;
      inp.brake = clamp((v - vt) / 8, 0.25, 1);
    } else {
      inp.throttle = clamp((vt - v) / 4 + 0.35, 0, 1);
      inp.brake = 0;
    }
    inp.drift = false;

    // unstick: reverse out of walls, or reset when totally lost
    if (Math.abs(v) < 1.5 && inp.throttle > 0) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 1.2 && this.reverseT <= 0) this.reverseT = 0.9;
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      inp.throttle = 0;
      inp.brake = 1;
      inp.steer = -inp.steer;
      if (this.reverseT <= 0) this.stuck = 0;
    }
    if (this.stuck > 4 || Math.abs(err) > 2.4 && Math.abs(v) < 3 && this.stuck > 2) {
      resetCar(c, tr);
      this.stuck = 0;
    }
    return inp;
  }
}
