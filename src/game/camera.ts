/**
 * Isometric diorama camera: a full-island overview that eases into a follow
 * framing (still showing most of the track), with look-ahead, drift and finish moves.
 */
import * as THREE from 'three';
import { clamp, easeInOutCubic, lerp, smoothDamp, wrapAngle } from '../shared/math';
import type { MapDef } from '../shared/maps';

const DEG = Math.PI / 180;
const BASE_YAW = 45 * DEG; // true diagonal isometric view
const OV_PITCH = 40 * DEG; // overview elevation
const FOLLOW_PITCH = 36 * DEG; // race elevation (lower = more cinematic)

export interface Focus {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  drift: number; // 0..1
  driftDir: number; // -1..1
  speed: number;
}

/** Outline points of the island (plus peaks) used to frame the overview. */
function islandHull(map: MapDef) {
  const pts: THREE.Vector3[] = [];
  const c = map.center;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 24) {
    let r = 30;
    while (r < 260 && map.coastSdf(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r) < 0) r += 2;
    pts.push(new THREE.Vector3(c.x + Math.cos(a) * r, 2, c.z + Math.sin(a) * r));
  }
  for (const [x, y, z] of map.peaks) pts.push(new THREE.Vector3(x, y, z));
  return pts;
}

export class CameraRig {
  readonly cam: THREE.PerspectiveCamera;
  private hull: THREE.Vector3[];
  private center: { x: number; z: number };
  private overview = { x: 0, z: 0, dist: 400 };
  // smoothed state
  private tx = 0;
  private tz = 0;
  private ty = 3;
  private dist = 420;
  private yaw = BASE_YAW;
  private pitch = OV_PITCH;
  private v = { tx: { v: 0 }, tz: { v: 0 }, ty: { v: 0 }, dist: { v: 0 }, yaw: { v: 0 }, pitch: { v: 0 } };
  private blend = 0; // 0 overview .. 1 follow
  private blendFrom = 0;
  private blendTo = 0;
  private blendT = 1;
  private blendDur = 2.6;
  private lookX = 0;
  private lookZ = 0;
  private insetTop = 0.1;
  private insetBottom = 0.12;
  private time = 0;
  private overviewZoom = 0.55;

  constructor(cam: THREE.PerspectiveCamera, map: MapDef) {
    this.cam = cam;
    this.hull = islandHull(map);
    this.center = map.center;
    this.fit();
    this.tx = this.overview.x;
    this.tz = this.overview.z;
    this.dist = this.overview.dist * 1.08;
  }

  /** Frame a different island; the camera glides there on its own. */
  setMap(map: MapDef) {
    this.hull = islandHull(map);
    this.center = map.center;
    this.fit();
  }

  /** Reserve screen space (fractions) for UI at top / bottom. */
  setInsets(top: number, bottom: number) {
    this.insetTop = top;
    this.insetBottom = bottom;
    this.fit();
  }

  /** Solve the distance/target that frames the whole island for the current aspect. */
  fit() {
    const cam = this.cam.clone();
    cam.aspect = this.cam.aspect;
    cam.updateProjectionMatrix();
    let cx = this.center.x, cz = this.center.z;
    const tmp = new THREE.Vector3();
    const measure = (d: number) => {
      this.place(cam, cx, 3, cz, d, BASE_YAW, OV_PITCH);
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of this.hull) {
        tmp.copy(p).project(cam);
        minX = Math.min(minX, tmp.x);
        maxX = Math.max(maxX, tmp.x);
        minY = Math.min(minY, tmp.y);
        maxY = Math.max(maxY, tmp.y);
      }
      return { minX, maxX, minY, maxY };
    };
    const limY0 = -1 + this.insetBottom * 2, limY1 = 1 - this.insetTop * 2;
    // portrait screens "cover" the island (sides may crop) instead of shrinking it to a dot
    const limX = cam.aspect < 1 ? 0.94 + (1 - cam.aspect) * 1.6 : 0.94;
    let d = 400;
    for (let iter = 0; iter < 3; iter++) {
      let lo = 80, hi = 4000;
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2;
        const b = measure(mid);
        const fits = b.minX > -limX && b.maxX < limX && b.minY > limY0 && b.maxY < limY1;
        if (fits) hi = mid;
        else lo = mid;
      }
      d = hi;
      // recentre: shift the target so the projected hull is centred in the free area
      const b = measure(d);
      const offX = (b.minX + b.maxX) / 2, offY = (b.minY + b.maxY) / 2 - (limY0 + limY1) / 2;
      const right = new THREE.Vector3(Math.cos(BASE_YAW), 0, -Math.sin(BASE_YAW));
      const fwd = new THREE.Vector3(-Math.sin(BASE_YAW), 0, -Math.cos(BASE_YAW));
      const halfW = d * Math.tan((cam.fov * DEG) / 2) * cam.aspect;
      const halfH = (d * Math.tan((cam.fov * DEG) / 2)) / Math.sin(OV_PITCH);
      cx += right.x * offX * halfW + fwd.x * offY * halfH;
      cz += right.z * offX * halfW + fwd.z * offY * halfH;
    }
    this.overview = { x: cx, z: cz, dist: d };
  }

  private place(cam: THREE.PerspectiveCamera, x: number, y: number, z: number, d: number, yaw: number, pitch: number) {
    const cp = Math.cos(pitch);
    cam.position.set(x + Math.sin(yaw) * cp * d, y + Math.sin(pitch) * d, z + Math.cos(yaw) * cp * d);
    cam.lookAt(x, y, z);
    cam.updateMatrixWorld();
  }

  /** 0 = island overview, 1 = follow framing. */
  transition(to: 0 | 1, duration = 2.6) {
    if (to === this.blendTo && this.blendT >= 1) return;
    this.blendFrom = this.blend;
    this.blendTo = to;
    this.blendT = 0;
    this.blendDur = duration;
  }

  get following() {
    return this.blendTo === 1;
  }

  snapOverview() {
    this.blend = this.blendFrom = this.blendTo = 0;
    this.blendT = 1;
  }

  update(dt: number, focus: Focus | null) {
    this.time += dt;
    if (this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + dt / this.blendDur);
      this.blend = lerp(this.blendFrom, this.blendTo, easeInOutCubic(this.blendT));
    }
    const aspect = this.cam.aspect;
    const portrait = aspect < 1;

    // overview: slightly zoomed-in, slowly panning across the island like a camera on a slider
    const ov = this.overview;
    const oz = this.overviewZoom;
    // zoomed-in "tour": the crop glides in a slow loop across the island (bigger loop when closer)
    const panAmt = Math.max(0, 1 - oz);
    const pa = this.time * 0.07;
    const panX = Math.sin(pa) * panAmt * 150, panZ = Math.sin(pa * 0.83 + 1) * panAmt * 95;
    const swayYaw = Math.sin(this.time * 0.05) * 4 * DEG;
    let tx = ov.x + panX, tz = ov.z + panZ, ty = 3;
    let dist = ov.dist * oz * (1 + Math.sin(this.time * 0.07) * 0.015);
    let yaw = BASE_YAW + swayYaw * (1 - this.blend), pitch = OV_PITCH;

    if (focus && this.blend > 0) {
      // lead the car: the view pans ahead in the direction of travel
      const la = clamp(focus.speed * 0.6, 0, 17);
      const sp = Math.hypot(focus.vx, focus.vz) || 1;
      this.lookX = lerp(this.lookX, (focus.vx / sp) * la, 1 - Math.exp(-2.2 * dt));
      this.lookZ = lerp(this.lookZ, (focus.vz / sp) * la, 1 - Math.exp(-2.2 * dt));
      const w = portrait ? 0.96 : 0.92;
      const fx = lerp(ov.x, focus.x + this.lookX, w);
      const fz = lerp(ov.z, focus.z + this.lookZ, w);
      // close follow framing with the same amount of road on screen on every island:
      // ~88 units across a wide screen, ~80 on narrower ones, ~76 in portrait
      const tanH = Math.tan((this.cam.fov * DEG) / 2);
      const halfWidth = portrait ? 38 : aspect < 1.4 ? 40 : 44;
      const base = Math.min(ov.dist, halfWidth / (tanH * aspect));
      const fd = base * (1 + clamp(focus.speed / 33, 0, 1.3) * 0.1 - focus.drift * 0.07);
      const fyaw = BASE_YAW + focus.drift * focus.driftDir * -4.5 * DEG;
      const b = this.blend;
      tx = lerp(tx, fx, b);
      tz = lerp(tz, fz, b);
      ty = lerp(ty, focus.y * 0.85, b);
      dist = lerp(dist, fd, b);
      yaw = lerp(yaw, fyaw, b);
      pitch = lerp(pitch, FOLLOW_PITCH, b);
    }

    const tt = this.blendT < 1 ? 0.25 : 0.42;
    this.tx = smoothDamp(this.tx, tx, this.v.tx, tt, dt);
    this.tz = smoothDamp(this.tz, tz, this.v.tz, tt, dt);
    this.ty = smoothDamp(this.ty, ty, this.v.ty, 0.6, dt);
    this.dist = smoothDamp(this.dist, dist, this.v.dist, this.blendT < 1 ? 0.3 : 0.9, dt);
    this.yaw = smoothDamp(this.yaw, this.yaw + wrapAngle(yaw - this.yaw), this.v.yaw, 0.9, dt);
    this.pitch = smoothDamp(this.pitch, pitch, this.v.pitch, 0.8, dt);
    this.place(this.cam, this.tx, this.ty, this.tz, this.dist, this.yaw, this.pitch);
  }

  /** Overview zoom: < 1 is closer than the fit-to-island framing (menu), 1 shows the whole track. */
  setOverviewZoom(z: number) {
    this.overviewZoom = z;
  }

  /** Current camera-to-target distance (used to scale atmospheric fog). */
  get distance() {
    return this.dist;
  }
}
