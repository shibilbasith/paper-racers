/** The living diorama: boats, clouds, birds, balloon, town traffic and landmark motion. */
import * as THREE from 'three';
import { rng, range } from '../shared/math';
import { GeoBuilder } from './builder';
import type { Particles } from './effects';
import type { Ground } from './ground';
import type { MapDef } from '../shared/maps';
import type { Decor } from './decor';
import type { PropHandles } from './props';

interface Mover {
  obj: THREE.Object3D;
  update(dt: number, t: number): void;
}


function sailboat(mat: THREE.Material, sailColor: string, hullStripe: string) {
  const b = new GeoBuilder();
  b.rbox('#fbfaf6', { y: 0.35, sx: 1.5, sy: 0.7, sz: 4.2 }, 0.32);
  b.rbox(hullStripe, { y: 0.12, sx: 1.54, sy: 0.22, sz: 4.24 }, 0.1);
  b.rbox('#c9a27a', { y: 0.74, sx: 1.2, sy: 0.08, sz: 3.2 }, 0.03);
  b.cyl('#e9e4d8', { y: 3.2, z: 0.3, sx: 0.12, sy: 5.2, sz: 0.12 }, 6);
  const g = new THREE.Group();
  g.add(b.mesh(mat));
  // triangular sails
  const sail = new THREE.BufferGeometry();
  sail.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.9, 0.2, 0, 5.6, 0.35, 0, 0.9, -1.9], 3));
  sail.computeVertexNormals();
  const sm = new THREE.MeshStandardMaterial({ color: sailColor, side: THREE.DoubleSide, roughness: 0.7 });
  const s1 = new THREE.Mesh(sail, sm);
  s1.castShadow = true;
  g.add(s1);
  const jib = new THREE.BufferGeometry();
  jib.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.9, 0.55, 0, 4.8, 0.4, 0, 0.9, 2.0], 3));
  jib.computeVertexNormals();
  const s2 = new THREE.Mesh(jib, new THREE.MeshStandardMaterial({ color: '#ffffff', side: THREE.DoubleSide, roughness: 0.7 }));
  s2.castShadow = true;
  g.add(s2);
  g.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).castShadow = true) : 0));
  return g;
}

function motorboat(mat: THREE.Material) {
  const b = new GeoBuilder();
  b.rbox('#ffffff', { y: 0.35, sx: 1.7, sy: 0.75, sz: 4.6 }, 0.35);
  b.rbox('#e8544a', { y: 0.1, sx: 1.74, sy: 0.25, sz: 4.64 }, 0.1);
  b.rbox('#7ea5cf', { y: 1.05, z: -0.3, sx: 1.3, sy: 0.7, sz: 1.6 }, 0.25);
  const m = b.mesh(mat);
  const g = new THREE.Group();
  g.add(m);
  return g;
}

function vehicle(mat: THREE.Material, kind: number) {
  const b = new GeoBuilder();
  const cols = ['#f4c236', '#3f86e0', '#ffffff', '#e8544a', '#58b86a'];
  const c = cols[kind % cols.length];
  if (kind === 0) {
    // bus
    b.rbox(c, { y: 1.15, sx: 2, sy: 1.8, sz: 5.4 }, 0.3);
    b.box('#7ea5cf', { y: 1.5, sx: 2.04, sy: 0.6, sz: 4.4 });
  } else if (kind === 1) {
    // truck
    b.rbox(c, { y: 1.0, z: 1.8, sx: 1.9, sy: 1.5, sz: 1.5 }, 0.25);
    b.rbox('#f3efe6', { y: 1.3, z: -0.8, sx: 2.0, sy: 2.1, sz: 3.6 }, 0.15);
    b.box('#7ea5cf', { y: 1.35, z: 2.56, sx: 1.5, sy: 0.55, sz: 0.04 });
  } else {
    b.rbox(c, { y: 0.75, sx: 1.7, sy: 0.8, sz: 3.4 }, 0.3);
    b.rbox('#7ea5cf', { y: 1.35, z: -0.2, sx: 1.4, sy: 0.6, sz: 1.7 }, 0.25);
  }
  for (const [x, z] of [[0.85, 1.2], [-0.85, 1.2], [0.85, -1.3], [-0.85, -1.3]]) b.cyl('#2a2d34', { x, y: 0.35, z, rz: Math.PI / 2, sx: 0.7, sy: 0.3, sz: 0.7 }, 10);
  const g = new THREE.Group();
  const m = b.mesh(mat);
  g.add(m);
  return g;
}

const puff = new THREE.IcosahedronGeometry(1, 2);
function cloud(mat: THREE.Material, r: () => number) {
  const n = 4 + Math.floor(r() * 3);
  const b = new GeoBuilder();
  for (let i = 0; i < n; i++) {
    const s = 3 + r() * 3.5;
    b.add(puff, '#ffffff', { x: (i - n / 2) * 3.6 + r() * 1.5, y: r() * 1.5 + (i > 0 && i < n - 1 ? 1.4 : 0), z: r() * 2.5, sx: s, sy: s * 0.8, sz: s });
  }
  const g = new THREE.Group();
  g.add(b.mesh(mat, {}));
  return g;
}

function bird(mat: THREE.Material) {
  const g = new THREE.Group();
  const wingGeo = new THREE.BoxGeometry(1.1, 0.06, 0.45);
  wingGeo.translate(0.55, 0, 0);
  const l = new THREE.Mesh(wingGeo, mat);
  const r = new THREE.Mesh(wingGeo, mat);
  r.scale.x = -1;
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), mat);
  body.scale.z = 2;
  g.add(l, r, body);
  g.userData.wings = [l, r];
  return g;
}

function balloon(mat: THREE.Material) {
  const cols = ['#e8544a', '#f4c236', '#ffffff', '#3f86e0'];
  const segs = 12;
  const b = new GeoBuilder();
  for (let i = 0; i < segs; i++) {
    const seg = new THREE.SphereGeometry(3, 3, 16, (i / segs) * Math.PI * 2, (Math.PI * 2) / segs);
    b.add(seg, cols[i % cols.length], { sy: 1.2 });
  }
  b.add(new THREE.CylinderGeometry(1.1, 0.6, 1.4, 12), '#e8544a', { y: -3.8 });
  b.add(new THREE.BoxGeometry(1.2, 0.9, 1.2), '#b98b5e', { y: -5.6 });
  for (const [x, z] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
    b.beam('#8a7a68', new THREE.Vector3(x, -5.2, z), new THREE.Vector3(x * 1.6, -4.3, z * 1.6), 0.06, 0.06);
  }
  const g = new THREE.Group();
  g.add(b.mesh(mat, {}));
  return g;
}

export class Ambient {
  readonly group = new THREE.Group();
  private movers: Mover[] = [];
  private props: PropHandles;
  private birds: THREE.Group;
  private birdT = -10;
  private birdPath = { ax: 0, az: 0, bx: 0, bz: 0, y: 30, dur: 30 };
  private r = rng(99);
  private particles: Particles;
  private birdBounds = { minX: -160, maxX: 160, minZ: -112, maxZ: 112 };
  private foamT = 0;
  checkpointSprites: THREE.Object3D[] = [];

  constructor(map: MapDef, decor: Decor, props: PropHandles, ground: Ground, worldMat: THREE.Material, particles: Particles) {
    const W0 = map.world, C0 = map.center;
    this.birdBounds = W0;
    this.props = props;
    this.particles = particles;
    this.group.name = 'ambient';
    const r = this.r;

    // --- sailboats on gentle loops around the island + one in the lagoon
    const loops = decor.boats;
    for (const L of loops) {
      const boat = sailboat(worldMat, L.sail, L.stripe);
      const phase = r() * Math.PI * 2;
      this.group.add(boat);
      this.movers.push({
        obj: boat,
        update: (_dt, t) => {
          const a = phase + t * L.speed;
          const x = L.cx + Math.cos(a) * L.rx, z = L.cz + Math.sin(a) * L.rz;
          const tx = -Math.sin(a) * L.rx * Math.sign(L.speed), tz = Math.cos(a) * L.rz * Math.sign(L.speed);
          boat.position.set(x, 0.05 + Math.sin(t * 1.4 + phase) * 0.12, z);
          boat.rotation.set(Math.sin(t * 1.1 + phase) * 0.03, Math.atan2(tx, tz), Math.sin(t * 0.9 + phase) * 0.06);
        },
      });
    }
    // --- motorboat with a wake, weaving along the south coast
    {
      const boat = motorboat(worldMat);
      this.group.add(boat);
      let lastEmit = 0;
      const col = new THREE.Color('#ffffff');
      this.movers.push({
        obj: boat,
        update: (_dt, t) => {
          const a = t * 0.06;
          const x = C0.x + Math.sin(a) * decor.motorboat.amp, z = decor.motorboat.z + Math.sin(a * 2.3) * 5;
          const dx = Math.cos(a) * decor.motorboat.amp * 0.06, dz = Math.cos(a * 2.3) * 5 * 0.06 * 2.3;
          boat.position.set(x, 0.1 + Math.sin(t * 3) * 0.08, z);
          boat.rotation.set(-0.04, Math.atan2(dx, dz), 0);
          if (t - lastEmit > 0.05) {
            lastEmit = t;
            const bx = x - Math.sin(boat.rotation.y) * 2.4, bz = z - Math.cos(boat.rotation.y) * 2.4;
            this.particles.emit(bx + range(r, -0.4, 0.4), 0.2, bz + range(r, -0.4, 0.4), range(r, -0.8, 0.8), 0.1, range(r, -0.8, 0.8), 3.2, 1.5, col, 3.2);
          }
        },
      });
    }

    // --- town traffic on the service road
    const curve = props.serviceRoad;
    for (let k = 0; curve && k < 5; k++) {
      const v = vehicle(worldMat, k);
      v.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).castShadow = true) : 0));
      this.group.add(v);
      let u = k / 5;
      const speed = range(r, 5, 7.5) / curve.getLength();
      const p = new THREE.Vector3(), tan = new THREE.Vector3();
      this.movers.push({
        obj: v,
        update: (dt) => {
          u = (u + speed * dt) % 1;
          curve.getPointAt(u, p);
          curve.getTangentAt(u, tan);
          // drive on the right-hand lane
          const rx = -tan.z, rz = tan.x;
          const x = p.x + rx * 1.15, z = p.z + rz * 1.15;
          v.position.set(x, ground.height(x, z) + 0.08, z);
          v.rotation.y = Math.atan2(tan.x, tan.z);
        },
      });
    }

    // --- clouds drifting around the edges (kept off the track)
    const cloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.92, emissive: '#dfe8f2', emissiveIntensity: 0.25 });
    // no clouds: the island is a model on a table (birds and the balloon still fly over it)
    const cloudRows: { z: number; y: number; speed: number }[] = [];
    const half = 0;
    for (const row of cloudRows) {
      for (let k = 0; k < 3; k++) {
        const c = cloud(cloudMat, r);
        const span = half * 2;
        let x = C0.x - half + (k / 3) * span + r() * 60;
        c.position.set(x, row.y + r() * 6, row.z + r() * 14);
        c.scale.setScalar(0.9 + r() * 0.5);
        this.group.add(c);
        this.movers.push({
          obj: c,
          update: (dt, t) => {
            x += row.speed * dt;
            if (x > C0.x + half) x -= span;
            if (x < C0.x - half) x += span;
            c.position.x = x;
            c.position.y += Math.sin(t * 0.3 + k) * 0.002;
          },
        });
      }
    }

    // --- hot air balloon
    {
      const b = balloon(worldMat);
      b.scale.setScalar(0.9);
      this.group.add(b);
      this.movers.push({
        obj: b,
        update: (_dt, t) => {
          const a = t * 0.012 + 1.2;
          b.position.set(C0.x - 30 + Math.cos(a) * (W0.maxX - W0.minX) * 0.47, 46 + Math.sin(t * 0.25) * 2.5, C0.z - 25 + Math.sin(a) * (W0.maxZ - W0.minZ) * 0.42);
          b.rotation.y = t * 0.05;
        },
      });
    }

    // --- birds
    const birdMat = new THREE.MeshStandardMaterial({ color: '#f7f7f5', roughness: 0.8 });
    this.birds = new THREE.Group();
    for (let k = 0; k < 6; k++) {
      const b = bird(birdMat);
      b.position.set(-(k % 3) * 2.2 - Math.floor(k / 3) * 1.4, Math.sin(k) * 0.8, (k % 2 ? 1 : -1) * (k * 1.3));
      b.userData.phase = r() * 6;
      this.birds.add(b);
    }
    this.birds.visible = false;
    this.group.add(this.birds);
  }

  update(dt: number, t: number) {
    for (const m of this.movers) m.update(dt, t);
    const P = this.props;
    for (const rot of P.turbines) rot.rotation.z += dt * 1.1 * (rot.userData.speed ?? 1);
    if (P.craneTop) P.craneTop.rotation.y = 0.4 + Math.sin(t * 0.09) * 1.3;
    if (P.excavatorArm) P.excavatorArm.rotation.x = Math.sin(t * 0.55) * 0.32 - 0.1;
    if (P.windmillSails) P.windmillSails.rotation.z += dt * 0.7;
    if (P.lighthouseBeam) P.lighthouseBeam.rotation.y += dt * 0.9;
    for (const b of P.blinkers) b.visible = Math.sin(t * 2.6 + (b.userData.phase ?? 0)) > 0.35;
    P.fountainJets.forEach((j, i) => {
      if (i === 0) {
        j.scale.y = 1 + Math.sin(t * 5) * 0.15;
        return;
      }
      const { a, cx, cy, cz } = j.userData as { a: number; cx: number; cy: number; cz: number };
      const k = (t * 0.9 + i * 0.17) % 1;
      const rr = 0.5 + k * 1.6;
      j.position.set(cx + Math.cos(a) * rr, cy + 0.9 * Math.sin(Math.PI * k) - k * 0.6, cz + Math.sin(a) * rr);
    });
    for (const w of P.waterfalls) {
      w.tex.offset.y = (t * 0.9) % 1;
    }
    this.foamT += dt;
    if (this.foamT > 0.06 && P.waterfalls.length) {
      this.foamT = 0;
      const col = new THREE.Color('#ffffff');
      for (const w of P.waterfalls) {
        const r = this.r;
        this.particles.emit(w.foam.x + range(r, -2.5, 2.5), w.foam.y, w.foam.z + range(r, -1, 1), range(r, -1.2, 1.2), 1.4 + r() * 1.5, range(r, -0.5, 1.5), 1.4, 1.4, col, 2.4, 1.5);
      }
    }
    for (const f of P.flags) f.rotation.y = (f.userData.base ?? (f.userData.base = f.rotation.y)) + Math.sin(t * 2.4 + f.id) * 0.18;
    for (const s of this.checkpointSprites) s.position.y = s.userData.baseY + Math.sin(t * 2 + s.id) * 0.3;

    // birds: occasional flock crossing the scene
    if (!this.birds.visible && t > this.birdT) {
      const r = this.r;
      const side = r() < 0.5 ? -1 : 1;
      const B = this.birdBounds;
      this.birdPath = { ax: -200 * side, az: range(r, B.minZ * 0.7, B.maxZ * 0.5), bx: 200 * side, bz: range(r, B.minZ * 0.7, B.maxZ * 0.5), y: range(r, 26, 36), dur: range(r, 26, 34) };
      this.birdT = t;
      this.birds.visible = true;
    }
    if (this.birds.visible) {
      const bp = this.birdPath;
      const k = (t - this.birdT) / bp.dur;
      if (k >= 1) {
        this.birds.visible = false;
        this.birdT = t + range(this.r, 18, 38);
      } else {
        this.birds.position.set(bp.ax + (bp.bx - bp.ax) * k, bp.y + Math.sin(k * 9) * 1.2, bp.az + (bp.bz - bp.az) * k);
        this.birds.rotation.y = Math.atan2(bp.bx - bp.ax, bp.bz - bp.az);
        for (const b of this.birds.children) {
          const [l, rr] = b.userData.wings as THREE.Object3D[];
          const f = Math.sin(t * 9 + b.userData.phase) * 0.6;
          l.rotation.z = f;
          rr.rotation.z = -f;
        }
      }
    }
  }
}
