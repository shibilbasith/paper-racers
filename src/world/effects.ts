/** Skid marks (fading ribbon quads) and soft particles (dust, sparkles, splashes). */
import * as THREE from 'three';

export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly birth: Float32Array;
  private readonly strength: Float32Array;
  private cursor = 0;
  private last = new Map<string, THREE.Vector3>();
  private readonly uniforms = { uTime: { value: 0 }, uLife: { value: 7 } };

  constructor(max = 1400) {
    this.max = max;
    this.pos = new Float32Array(max * 4 * 3);
    this.birth = new Float32Array(max * 4).fill(-999);
    this.strength = new Float32Array(max * 4);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) {
      const a = i * 4;
      idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aBirth', new THREE.BufferAttribute(this.birth, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aStrength', new THREE.BufferAttribute(this.strength, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
      vertexShader: `
        attribute float aBirth; attribute float aStrength;
        uniform float uTime; uniform float uLife;
        varying float vA;
        void main() {
          float age = uTime - aBirth;
          vA = aStrength * (1.0 - smoothstep(uLife * 0.5, uLife, age));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying float vA;
        void main() { if (vA <= 0.001) discard; gl_FragColor = vec4(0.17, 0.18, 0.21, vA * 0.42); }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Continue (or start) the mark for one wheel. */
  add(key: string, x: number, y: number, z: number, rx: number, rz: number, time: number, strength: number) {
    const cur = new THREE.Vector3(x, y + 0.08, z);
    const prev = this.last.get(key);
    if (!prev || prev.distanceToSquared(cur) > 9) {
      this.last.set(key, cur);
      return;
    }
    if (prev.distanceToSquared(cur) < 0.16) return;
    const w = 0.2;
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const o = i * 12;
    this.pos.set([prev.x - rx * w, prev.y, prev.z - rz * w, prev.x + rx * w, prev.y, prev.z + rz * w, cur.x - rx * w, cur.y, cur.z - rz * w, cur.x + rx * w, cur.y, cur.z + rz * w], o);
    this.birth.fill(time, i * 4, i * 4 + 4);
    this.strength.fill(strength, i * 4, i * 4 + 4);
    const g = this.mesh.geometry;
    (g.attributes.position as THREE.BufferAttribute).addUpdateRange(o, 12);
    (g.attributes.aBirth as THREE.BufferAttribute).addUpdateRange(i * 4, 4);
    (g.attributes.aStrength as THREE.BufferAttribute).addUpdateRange(i * 4, 4);
    g.attributes.position.needsUpdate = true;
    g.attributes.aBirth.needsUpdate = true;
    g.attributes.aStrength.needsUpdate = true;
    this.last.set(key, cur);
  }

  break(key: string) {
    this.last.delete(key);
  }

  update(time: number) {
    this.uniforms.uTime.value = time;
  }
}

export class Particles {
  readonly points: THREE.Points;
  private readonly max: number;
  private alive = 0;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly grow: Float32Array;
  private readonly baseSize: Float32Array;
  private readonly gravity: Float32Array;
  readonly uniforms = { uScale: { value: 400 } };

  constructor(max = 900) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.baseSize = new Float32Array(max);
    this.gravity = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        uniform float uScale;
        varying vec3 vC; varying float vA;
        void main() {
          vC = aColor; vA = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.18, d) * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vC, a);
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: THREE.Color, grow = 1.6, gravity = 0) {
    if (this.alive >= this.max) return;
    const i = this.alive++;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.life[i] = 0;
    this.maxLife[i] = life;
    this.baseSize[i] = size;
    this.grow[i] = grow;
    this.gravity[i] = gravity;
  }

  update(dt: number) {
    let n = this.alive;
    for (let i = 0; i < n; i++) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) {
        // swap-remove
        n--;
        this.copy(n, i);
        i--;
        continue;
      }
      const t = this.life[i] / this.maxLife[i];
      const o = i * 3;
      const drag = Math.exp(-2.2 * dt);
      this.vel[o] *= drag;
      this.vel[o + 2] *= drag;
      this.vel[o + 1] = this.vel[o + 1] * Math.exp(-1.2 * dt) - this.gravity[i] * dt;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      this.size[i] = this.baseSize[i] * (1 + t * this.grow[i]);
      this.alpha[i] = Math.sin(Math.PI * Math.min(1, t * 1.4 + 0.1)) * (1 - t);
    }
    this.alive = n;
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
  }

  private copy(from: number, to: number) {
    if (from === to) return;
    for (let k = 0; k < 3; k++) {
      this.pos[to * 3 + k] = this.pos[from * 3 + k];
      this.vel[to * 3 + k] = this.vel[from * 3 + k];
      this.col[to * 3 + k] = this.col[from * 3 + k];
    }
    this.size[to] = this.size[from];
    this.alpha[to] = this.alpha[from];
    this.life[to] = this.life[from];
    this.maxLife[to] = this.maxLife[from];
    this.grow[to] = this.grow[from];
    this.baseSize[to] = this.baseSize[from];
    this.gravity[to] = this.gravity[from];
  }
}
