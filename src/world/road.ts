/** Road surface, curbs, bridges, tunnel, start gantry, checkpoints and roadside furniture. */
import * as THREE from 'three';
import { FLAG_BRIDGE, FLAG_TUNNEL, SHOULDER, type Track } from '../shared/track';
import { GeoBuilder, type PathPt, prim, sweepGeometry } from './builder';
import type { MapDef } from '../shared/maps';
import type { Ground } from './ground';
import { arrowTexture, bannerTexture, checkerTexture, checkpointTexture, chevronBoardTexture, curbTexture, roadTexture } from './textures';

const COL = {
  stone: '#efe5d3',
  stoneDark: '#dccfb8',
  red: '#e0564b',
  white: '#f7f4ec',
  navy: '#23426e',
  post: '#e9e4d8',
  rail: '#d9dde3',
  tire: '#2d3036',
};

export interface RoadBuild {
  group: THREE.Group;
  setStartLights(stage: number): void; // 0 off, 1..3 red count, 4 green
  setCheckpointPassed(i: number, passed: boolean): void;
  bridges: { a: number; b: number; kind: 'arch' | 'viaduct' }[];
  tunnels: { a: number; b: number }[];
}

function runs(tr: Track, pred: (i: number) => boolean) {
  const n = tr.n;
  const out: { a: number; b: number }[] = [];
  let start = -1;
  // start scanning from a sample where pred is false so runs aren't split at the wrap
  let s0 = 0;
  while (s0 < n && pred(s0)) s0++;
  for (let k = 1; k <= n; k++) {
    const i = (s0 + k) % n;
    if (pred(i)) {
      if (start < 0) start = s0 + k;
    } else if (start >= 0) {
      out.push({ a: start % n, b: (s0 + k - 1) % n });
      start = -1;
    }
  }
  return out;
}

function span(a: number, b: number, n: number) {
  const out: number[] = [];
  for (let i = a; ; i = (i + 1) % n) {
    out.push(i);
    if (i === b) break;
  }
  return out;
}

function pathAlong(tr: Track, idxs: number[], lat = 0, dy = 0): PathPt[] {
  return idxs.map((i) => ({
    x: tr.x[i] + tr.nx[i] * lat,
    y: tr.y[i] + dy,
    z: tr.z[i] + tr.nz[i] * lat,
    rx: tr.nx[i],
    rz: tr.nz[i],
  }));
}

export function buildRoad(tr: Track, map: MapDef, _ground: Ground, stat: GeoBuilder): RoadBuild {
  const naturalHeight = map.naturalHeight;
  const group = new THREE.Group();
  group.name = 'road';
  const n = tr.n, hw = tr.hw;

  // ------------------------------------------------------------ asphalt ribbon
  {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let k = 0; k <= n; k++) {
      const i = k % n;
      const y = tr.y[i] + 0.03;
      pos.push(tr.x[i] - tr.nx[i] * hw, y, tr.z[i] - tr.nz[i] * hw);
      pos.push(tr.x[i] + tr.nx[i] * hw, y, tr.z[i] + tr.nz[i] * hw);
      const v = (k * tr.length) / n / 8;
      uv.push(0, v, 1, v);
      if (k < n) {
        const a = k * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: roadTexture(), roughness: 0.88, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.name = 'asphalt';
    group.add(m);
  }

  const bridgeRuns = runs(tr, (i) => !!(tr.flags[i] & FLAG_BRIDGE));
  const tunnelRuns = runs(tr, (i) => !!(tr.flags[i] & FLAG_TUNNEL));
  const onStructure = (i: number) => !!tr.flags[i];

  // ------------------------------------------------------------ curbs
  {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const addStrip = (idxs: number[], side: number) => {
      const base = pos.length / 3;
      idxs.forEach((i, k) => {
        const y = tr.y[i] + 0.07;
        const l0 = side * (hw - 0.05), l1 = side * (hw + 1.05);
        pos.push(tr.x[i] + tr.nx[i] * l0, y, tr.z[i] + tr.nz[i] * l0);
        pos.push(tr.x[i] + tr.nx[i] * l1, y - 0.02, tr.z[i] + tr.nz[i] * l1);
        const v = (tr.s[i] / 2) % 1e4;
        uv.push(0, v, 1, v);
        if (k < idxs.length - 1) {
          const a = base + k * 2;
          if (side > 0) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      });
    };
    for (const side of [1, -1]) {
      // inside of corners on this side (+ = right turns), or both sides of hairpins
      const cr = runs(tr, (i) => {
        let k = 0;
        for (let d = -6; d <= 6; d++) {
          const c = tr.curv[(i + d + n) % n];
          if (Math.sign(c) === side ? Math.abs(c) > 1 / 32 : Math.abs(c) > 1 / 15) k++;
        }
        return k > 0 && !onStructure(i);
      });
      for (const r of cr) addStrip(span(r.a, r.b, n), side);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: curbTexture(), roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    m.receiveShadow = true;
    group.add(m);
  }

  // ------------------------------------------------------------ bridges
  const bridges: RoadBuild['bridges'] = [];
  for (const r of bridgeRuns) {
    const idxs = span((r.a - 2 + n) % n, (r.b + 2) % n, n);
    // tall or long crossings get stone arches; short low ones the red tied-arch bridge
    const meanY = idxs.reduce((s, i) => s + tr.y[i], 0) / idxs.length;
    const kind: 'arch' | 'viaduct' = meanY > 7.5 || idxs.length > 22 ? 'viaduct' : 'arch';
    bridges.push({ a: r.a, b: r.b, kind });
    const W = hw + 1.0;
    const path = pathAlong(tr, idxs);
    stat.add(sweepGeometry(path, [[-W, -1.5], [W, -1.5], [W, 0.02], [-W, 0.02]]), COL.stone);
    // sidewalk ledge + parapets
    for (const s of [-1, 1]) {
      const inner = s * (hw + 0.05), outer = s * W;
      const [u0, u1] = s < 0 ? [outer, inner] : [inner, outer];
      stat.add(sweepGeometry(path, [[u0, 0], [u1, 0], [u1, 0.14], [u0, 0.14]]), COL.stoneDark);
      const p0 = s * (W - 0.35), p1 = s * W;
      const [q0, q1] = s < 0 ? [p1, p0] : [p0, p1];
      stat.add(sweepGeometry(path, [[q0, 0.14], [q1, 0.14], [q1, 1.0], [q0, 1.0]]), kind === 'arch' ? COL.white : COL.stone);
      if (kind === 'arch') stat.add(sweepGeometry(path, [[q0 - 0.05, 1.0], [q1 + 0.05, 1.0], [q1 + 0.05, 1.18], [q0 - 0.05, 1.18]]), COL.red);
    }
    // piers / arches
    const len = idxs.length;
    const spanLen = kind === 'viaduct' ? 7 : len - 1;
    for (let k = 0; k <= len - 1; k += spanLen) {
      const i = idxs[Math.min(k, len - 1)];
      const top = tr.y[i] - 1.5;
      const bottom = Math.min(naturalHeight(tr.x[i], tr.z[i]), 0) - 1.5;
      const h = top - bottom;
      stat.rbox(COL.stoneDark, { x: tr.x[i], y: bottom + h / 2, z: tr.z[i], ry: Math.atan2(tr.tx[i], tr.tz[i]), sx: 2 * W - 1, sy: h, sz: 1.8 }, 0.2);
    }
    if (kind === 'viaduct') {
      // stone arches between piers
      for (let k = 0; k + spanLen <= len - 1; k += spanLen) {
        const i0 = idxs[k], i1 = idxs[k + spanLen];
        const cx = (tr.x[i0] + tr.x[i1]) / 2, cz = (tr.z[i0] + tr.z[i1]) / 2;
        const top = (tr.y[i0] + tr.y[i1]) / 2 - 1.5;
        const chord = Math.hypot(tr.x[i1] - tr.x[i0], tr.z[i1] - tr.z[i0]);
        const ang = Math.atan2(tr.x[i1] - tr.x[i0], tr.z[i1] - tr.z[i0]);
        const shape = new THREE.Shape();
        const hx = chord / 2 + 0.2, bottom = -1.2, height = top - bottom;
        shape.moveTo(-hx, 0);
        shape.lineTo(hx, 0);
        shape.lineTo(hx, -height);
        shape.lineTo(hx - 0.9, -height);
        const rr = hx - 0.9;
        const spring = -height + Math.max(0.5, height - rr - 0.6);
        shape.lineTo(rr, spring);
        shape.absarc(0, spring, rr, 0, Math.PI, false);
        shape.lineTo(-rr, -height);
        shape.lineTo(-hx, -height);
        shape.lineTo(-hx, 0);
        const eg = new THREE.ExtrudeGeometry(shape, { depth: 2 * W - 1.4, bevelEnabled: false, curveSegments: 14 });
        eg.translate(0, 0, -(2 * W - 1.4) / 2);
        // shape x → along road, extrude z → across road
        const m = new THREE.Matrix4().makeRotationY(ang - Math.PI / 2);
        m.setPosition(cx, top, cz);
        stat.add(eg, COL.stone, m);
      }
    } else {
      // red tied-arch trusses over the channel bridge
      const tubeMat = new THREE.MeshStandardMaterial({ color: COL.red, roughness: 0.5 });
      for (const s of [-1, 1]) {
        const pts: THREE.Vector3[] = [];
        const lat = s * (W - 0.18);
        for (let k = 0; k < len; k++) {
          const i = idxs[k];
          const t = k / (len - 1);
          pts.push(new THREE.Vector3(tr.x[i] + tr.nx[i] * lat, tr.y[i] + 1.1 + Math.sin(Math.PI * t) * 5.2, tr.z[i] + tr.nz[i] * lat));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.32, 8, false), tubeMat);
        tube.castShadow = true;
        group.add(tube);
        for (let k = 2; k < len - 2; k += 2) {
          const i = idxs[k];
          const t = k / (len - 1);
          const x = tr.x[i] + tr.nx[i] * lat, z = tr.z[i] + tr.nz[i] * lat;
          const h = Math.sin(Math.PI * t) * 5.2;
          stat.cyl(COL.white, { x, y: tr.y[i] + 1.1 + h / 2, z, sx: 0.12, sy: h, sz: 0.12 }, 6);
        }
      }
    }
  }

  // ------------------------------------------------------------ tunnels
  const tunnels: RoadBuild['tunnels'] = [];
  for (const r of tunnelRuns) {
    tunnels.push(r);
    const idxs = span(r.a, r.b, n);
    // dark liner (inward facing): reversed-winding arch profile
    const liner: [number, number][] = [];
    const R = hw + 1.2;
    for (let a = 0; a <= 12; a++) {
      const t = Math.PI - (a / 12) * Math.PI;
      liner.push([Math.cos(t) * R, 1.4 + Math.sin(t) * R * 0.95]);
    }
    liner.unshift([-R, -0.2]);
    liner.push([R, -0.2]); // clockwise open profile => faces point into the tunnel
    stat.add(sweepGeometry(pathAlong(tr, idxs), liner, false), '#5b5f68');
    // portals at both ends
    for (const [i, dir] of [[r.a, 1], [r.b, -1]] as const) {
      const shape = new THREE.Shape();
      const ow = hw + 3.2, oh = 8.2, ir = hw + 1.2;
      shape.moveTo(-ow, -1);
      shape.lineTo(-ir, -1);
      shape.lineTo(-ir, 1.4);
      shape.absarc(0, 1.4, ir, Math.PI, 0, true);
      shape.lineTo(ir, -1);
      shape.lineTo(ow, -1);
      shape.lineTo(ow, oh);
      shape.lineTo(-ow, oh);
      shape.lineTo(-ow, -1);
      const eg = new THREE.ExtrudeGeometry(shape, { depth: 2.4, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 2, curveSegments: 18 });
      eg.translate(0, 0, -1.2);
      const h = Math.atan2(tr.tx[i], tr.tz[i]);
      const m = new THREE.Matrix4().makeRotationY(h);
      m.setPosition(tr.x[i] - tr.tx[i] * dir * 0.6, tr.y[i], tr.z[i] - tr.tz[i] * dir * 0.6);
      stat.add(eg, '#d7d0c4', m);
      // keystone band
      const band = new THREE.Matrix4().makeRotationY(h);
      band.setPosition(tr.x[i] - tr.tx[i] * dir * 1.9, tr.y[i] + oh - 0.4, tr.z[i] - tr.tz[i] * dir * 1.9);
      stat.add(prim.rbox(0.15), '#c4bcae', band.multiply(new THREE.Matrix4().makeScale(2 * ow + 0.6, 1.0, 0.6)));
    }
  }

  // ------------------------------------------------------------ start line, grid, gantry
  let setStartLights: RoadBuild['setStartLights'] = () => {};
  {
    const i0 = 0;
    const h0 = Math.atan2(tr.tx[i0], tr.tz[i0]);
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(2 * hw, 1.6),
      new THREE.MeshStandardMaterial({ map: checkerTexture(12, 2), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    );
    line.rotation.set(-Math.PI / 2, h0, 0, 'YXZ');
    line.position.set(tr.x[i0], tr.y[i0] + 0.06, tr.z[i0]);
    line.receiveShadow = true;
    group.add(line);

    // grid boxes: white brackets
    for (let slot = 0; slot < 8; slot++) {
      const row = Math.floor(slot / 2), colm = slot % 2;
      const back = 7 + row * 7.5 + colm * 3.6;
      const i = (n - Math.round(back) + n) % n;
      const lat = (colm === 0 ? -1 : 1) * hw * 0.46;
      const x = tr.x[i] + tr.nx[i] * lat, z = tr.z[i] + tr.nz[i] * lat;
      const h = Math.atan2(tr.tx[i], tr.tz[i]);
      const y = tr.y[i] + 0.07;
      // front bar (across) + two short side bars
      const fx = Math.sin(h), fz = Math.cos(h);
      stat.box(COL.white, { x: x + fx * 2.5, y, z: z + fz * 2.5, ry: h, sx: 2.6, sy: 0.04, sz: 0.28 });
      for (const s of [-1, 1]) stat.box(COL.white, { x: x + fx * 1.8 + tr.nx[i] * s * 1.25, y, z: z + fz * 1.8 + tr.nz[i] * s * 1.25, ry: h, sx: 0.22, sy: 0.04, sz: 1.6 });
    }

    // gantry
    const gx = tr.x[i0], gz = tr.z[i0], gy = tr.y[i0];
    const pillarLat = hw + 1.6;
    for (const s of [-1, 1]) {
      stat.rbox(COL.navy, { x: gx + tr.nx[i0] * pillarLat * s, y: gy + 3.8, z: gz + tr.nz[i0] * pillarLat * s, ry: h0, sx: 1.1, sy: 7.6, sz: 1.1 }, 0.25);
      stat.rbox('#f4c236', { x: gx + tr.nx[i0] * pillarLat * s, y: gy + 0.4, z: gz + tr.nz[i0] * pillarLat * s, ry: h0, sx: 1.6, sy: 0.8, sz: 1.6 }, 0.2);
    }
    const banner = bannerTexture('START / FINISH');
    const navyMat = new THREE.MeshStandardMaterial({ color: COL.navy, roughness: 0.6 });
    const bannerMat = new THREE.MeshStandardMaterial({ map: banner, roughness: 0.55 });
    const bw = 2 * pillarLat + 1.2;
    const bannerMesh = new THREE.Mesh(new THREE.BoxGeometry(bw, 1.9, 0.5), [navyMat, navyMat, navyMat, navyMat, bannerMat, bannerMat]);
    bannerMesh.position.set(gx, gy + 7.1, gz);
    // local x must run across the road: rotate so +x = right vector
    bannerMesh.rotation.y = Math.atan2(tr.nx[i0], tr.nz[i0]) - Math.PI / 2;
    bannerMesh.castShadow = true;
    group.add(bannerMesh);
    // start lights on top of the banner
    const lampGeo = new THREE.SphereGeometry(0.42, 14, 10);
    const lamps: THREE.MeshStandardMaterial[] = [];
    for (let k = 0; k < 5; k++) {
      const mat = new THREE.MeshStandardMaterial({ color: '#3a3f48', emissive: '#000000', roughness: 0.3 });
      lamps.push(mat);
      const lamp = new THREE.Mesh(lampGeo, mat);
      const lat = (k - 2) * 1.5;
      lamp.position.set(gx + tr.nx[i0] * lat, gy + 8.35, gz + tr.nz[i0] * lat);
      group.add(lamp);
      stat.rbox(COL.navy, { x: gx + tr.nx[i0] * lat, y: gy + 8.1, z: gz + tr.nz[i0] * lat, ry: h0, sx: 1.1, sy: 0.35, sz: 1.1 }, 0.1);
    }
    setStartLights = (stage: number) => {
      lamps.forEach((m, k) => {
        if (stage >= 4) {
          m.color.set('#5fe07a');
          m.emissive.set('#3bd35d');
          m.emissiveIntensity = 1.6;
        } else if (k < [0, 2, 4, 5][stage] ) {
          m.color.set('#ff5a4d');
          m.emissive.set('#ff3b2f');
          m.emissiveIntensity = 1.4;
        } else {
          m.color.set('#3a3f48');
          m.emissive.set('#000000');
          m.emissiveIntensity = 0;
        }
      });
    };
  }

  // ------------------------------------------------------------ checkpoints
  const cpMats: { idle: THREE.SpriteMaterial; done: THREE.Texture; idleTex: THREE.Texture }[] = [];
  tr.checkpoints.forEach((ci, k) => {
    const idleTex = checkpointTexture(k + 1, '#3f86e0');
    const doneTex = checkpointTexture(k + 1, '#58b86a');
    const mat = new THREE.SpriteMaterial({ map: idleTex, depthTest: true, transparent: true });
    const sp = new THREE.Sprite(mat);
    sp.position.set(tr.x[ci], tr.y[ci] + 7.2, tr.z[ci]);
    sp.scale.setScalar(2.6);
    sp.userData.baseY = sp.position.y;
    sp.name = 'checkpoint';
    group.add(sp);
    cpMats.push({ idle: mat, done: doneTex, idleTex });
    const h = Math.atan2(tr.tx[ci], tr.tz[ci]);
    for (const s of [-1, 1]) {
      const lat = s * (hw + 1.3);
      const x = tr.x[ci] + tr.nx[ci] * lat, z = tr.z[ci] + tr.nz[ci] * lat;
      stat.cyl(COL.white, { x, y: tr.y[ci] + 2.2, z, sx: 0.28, sy: 4.4, sz: 0.28 }, 8);
      stat.box('#3f86e0', { x: x + Math.sin(h) * 0.8, y: tr.y[ci] + 3.9, z: z + Math.cos(h) * 0.8, ry: h, sx: 0.08, sy: 0.9, sz: 1.5 });
    }
    // dashed line across the road
    for (let d = -hw + 0.6; d < hw; d += 1.4) {
      stat.box(COL.white, { x: tr.x[ci] + tr.nx[ci] * d, y: tr.y[ci] + 0.07, z: tr.z[ci] + tr.nz[ci] * d, ry: h, sx: 0.8, sy: 0.04, sz: 0.35 });
    }
  });
  const setCheckpointPassed = (i: number, passed: boolean) => {
    const c = cpMats[i];
    if (!c) return;
    c.idle.map = passed ? c.done : c.idleTex;
    c.idle.needsUpdate = true;
  };

  // ------------------------------------------------------------ arrows on the road
  {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const add = (i: number, lat: number) => {
      const h = Math.atan2(tr.tx[i], tr.tz[i]);
      const fx = Math.sin(h), fz = Math.cos(h);
      const cx = tr.x[i] + tr.nx[i] * lat, cz = tr.z[i] + tr.nz[i] * lat, y = tr.y[i] + 0.06;
      const w = 1.3, l = 2.6;
      const base = pos.length / 3;
      const corners: [number, number, number, number][] = [
        [-w, -l, 0, 0], [w, -l, 1, 0], [-w, l, 0, 1], [w, l, 1, 1],
      ];
      for (const [u, v, tu, tv] of corners) {
        pos.push(cx + tr.nx[i] * u + fx * v, y, cz + tr.nz[i] * u + fz * v);
        uv.push(tu, tv);
      }
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    };
    // before the tighter corners
    let last = -999;
    for (let i = 0; i < n; i++) {
      const ahead = Math.abs(tr.curv[(i + 16) % n]);
      if (ahead > 1 / 16 && i - last > 45 && !onStructure(i)) {
        add(i, -hw * 0.46);
        add(i, hw * 0.46);
        last = i;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: arrowTexture(), transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    m.receiveShadow = true;
    group.add(m);
  }

  // ------------------------------------------------------------ rails, tyres, chevrons at hairpins
  {
    const avgCurv = (i: number) => {
      let s = 0;
      for (let d = -5; d <= 5; d++) s += tr.curv[(i + d + n) % n];
      return s / 11;
    };
    const tight = runs(tr, (i) => Math.abs(avgCurv(i)) > 1 / 22 && !onStructure(i)).filter((r) => (r.b - r.a + n) % n >= 10);
    const chevTex = chevronBoardTexture();
    const chevMat = new THREE.MeshStandardMaterial({ map: chevTex, roughness: 0.6 });
    const chevMatFlip = chevMat.clone();
    chevMatFlip.map = chevTex.clone();
    chevMatFlip.map.wrapS = THREE.RepeatWrapping;
    chevMatFlip.map.repeat.x = -1;
    chevMatFlip.map.needsUpdate = true;
    for (const r of tight) {
      const idxs = span((r.a - 8 + n) % n, (r.b + 8) % n, n);
      const mid = idxs[Math.floor(idxs.length / 2)];
      const side = -Math.sign(avgCurv(mid)); // outside of the corner
      const lat = side * (hw + SHOULDER + 0.35);
      // rail: red/white striped segments on posts
      const path = pathAlong(tr, idxs, lat);
      for (let k = 0; k < path.length - 1; k++) {
        const p = path[k], q = path[k + 1];
        const a = new THREE.Vector3(p.x, p.y + 0.75, p.z), b = new THREE.Vector3(q.x, q.y + 0.75, q.z);
        stat.beam(Math.floor(k / 2) % 2 ? COL.red : COL.white, a, b, 0.25, 0.45);
        if (k % 3 === 0) stat.cyl(COL.post, { x: p.x, y: p.y + 0.4, z: p.z, sx: 0.2, sy: 0.8, sz: 0.2 }, 6);
      }
      // tyre stacks at the apex, outside
      for (const d of [-2, 2]) {
        const i = idxs[Math.floor(idxs.length / 2) + d];
        if (i === undefined) continue;
        const l = side * (hw + SHOULDER + 1.3);
        for (let t = 0; t < 3; t++) stat.cyl(t === 1 ? COL.white : COL.red, { x: tr.x[i] + tr.nx[i] * l, y: tr.y[i] + 0.2 + t * 0.4, z: tr.z[i] + tr.nz[i] * l, sx: 1.1, sy: 0.38, sz: 1.1 }, 12);
      }
      // chevron board facing approaching cars
      const ci = idxs[Math.max(0, Math.floor(idxs.length / 2) - 4)];
      const bl = side * (hw + SHOULDER + 1.4);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.25), side > 0 ? chevMatFlip : chevMat);
      const h = Math.atan2(tr.tx[ci], tr.tz[ci]);
      board.position.set(tr.x[ci] + tr.nx[ci] * bl, tr.y[ci] + 1.9, tr.z[ci] + tr.nz[ci] * bl);
      board.rotation.y = h + Math.PI;
      board.castShadow = true;
      group.add(board);
      const back = board.clone();
      back.material = new THREE.MeshStandardMaterial({ color: '#e9e4d8', roughness: 0.8 });
      back.rotation.y = h;
      back.position.addScaledVector(new THREE.Vector3(Math.sin(h), 0, Math.cos(h)), 0.02);
      group.add(back);
      for (const s of [-1, 1]) stat.cyl(COL.post, { x: board.position.x + tr.tx[ci] * 0.1 + tr.nx[ci] * s * 1.3, y: tr.y[ci] + 0.7, z: board.position.z + tr.tz[ci] * 0.1 + tr.nz[ci] * s * 1.3, sx: 0.16, sy: 1.4, sz: 0.16 }, 6);
    }
  }

  return { group, setStartLights, setCheckpointPassed, bridges, tunnels };
}
