/**
 * Owns the renderer, lights and camera, and builds/rebuilds the island diorama
 * for the selected map (`load`) plus its per-frame world animation.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { MapDef } from '../shared/maps';
import { buildTrack, type Track } from '../shared/track';
import { Ambient } from './ambient';
import { GeoBuilder } from './builder';
import { type Decor, getDecor } from './decor';
import { Particles, SkidMarks } from './effects';
import { buildGround, type Ground } from './ground';
import { TiltShift } from './post';
import { buildProps, type PropHandles, treeUniforms } from './props';
import { buildRoad, type RoadBuild } from './road';
import { buildHeightTexture, buildTerrainMesh } from './terrainMesh';
import { buildBase } from './base';
import { buildWater } from './water';

export interface Quality {
  pixelRatio: number;
  shadowMap: number;
  gridStep: number;
  post: boolean; // tilt-shift post-processing
}

export function pickQuality(): Quality {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(innerWidth, innerHeight) < 700;
  const dpr = devicePixelRatio || 1;
  if (coarse || small) return { pixelRatio: Math.min(dpr, 1.5), shadowMap: 2048, gridStep: 1.1, post: false };
  return { pixelRatio: Math.min(dpr, 2), shadowMap: 4096, gridStep: 0.9, post: true };
}

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly skid = new SkidMarks();
  readonly particles = new Particles();
  readonly sun: THREE.DirectionalLight;
  readonly worldMat: THREE.MeshStandardMaterial;
  readonly post: TiltShift | null;
  quality: Quality;
  // per-map content (rebuilt by load)
  map!: MapDef;
  decor!: Decor;
  track!: Track;
  ground!: Ground;
  road!: RoadBuild;
  props!: PropHandles;
  ambient!: Ambient;
  private content = new THREE.Group();
  private waterUniforms: { uTime: { value: number } } = { uTime: { value: 0 } };

  constructor(canvas: HTMLCanvasElement, map: MapDef, quality = pickQuality()) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(quality.pixelRatio);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // the sun never moves, so shadows are re-rendered only when an island is (re)built
    this.renderer.shadowMap.autoUpdate = false;

    // narrow lens → flatter, near-isometric "product shot" perspective
    this.camera = new THREE.PerspectiveCamera(17, innerWidth / innerHeight, 30, 4000);

    // soft golden-hour studio light: warm low key sun, warm fill, gentle environment
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.36;
    pmrem.dispose();
    this.scene.fog = new THREE.Fog('#cfcbc3', 520, 1500);
    this.scene.add(new THREE.HemisphereLight('#f6efe4', '#b9b3a3', 1.05));
    const sun = new THREE.DirectionalLight('#ffe1b6', 2.7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.045;
    sun.shadow.radius = 5; // very soft edges
    this.scene.add(sun, sun.target);
    this.sun = sun;

    this.worldMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
    this.scene.add(this.content, this.skid.mesh, this.particles.points);
    this.post = quality.post ? new TiltShift(this.renderer, this.scene, this.camera) : null;
    this.load(map);
    this.resize();
  }

  /** Build (or rebuild) the island for a map. Takes a moment on the main thread. */
  load(map: MapDef) {
    this.disposeContent();
    this.map = map;
    this.decor = getDecor(map.id);
    const W = map.world, c = map.center;

    // fit the sun's shadow frustum around this island
    // lower sun from the south-west → longer, softer shadows across the model
    this.sun.position.set(c.x - 150, 135, c.z + 105);
    this.sun.target.position.set(c.x, 0, c.z);
    const sc = this.sun.shadow.camera;
    const half = Math.max(W.maxX - W.minX, W.maxZ - W.minZ) / 2 + 20;
    sc.left = -half;
    sc.right = half;
    sc.top = half * 0.9;
    sc.bottom = -half * 0.9;
    sc.near = 60;
    sc.far = 520;
    sc.updateProjectionMatrix();

    this.track = buildTrack(map);
    this.ground = buildGround(this.track, map, this.quality.gridStep);
    const g = this.content;
    g.add(buildTerrainMesh(this.ground, map, this.decor));
    const base = buildBase(map);
    g.add(base.group);
    const water = buildWater(buildHeightTexture(this.ground), map, base.box);
    g.add(water.mesh);
    this.waterUniforms = water.uniforms;

    const stat = new GeoBuilder();
    this.road = buildRoad(this.track, map, this.ground, stat);
    g.add(this.road.group);
    this.props = buildProps(this.track, map, this.decor, this.ground, stat, this.worldMat);
    g.add(this.props.group);
    const statics = stat.mesh(this.worldMat);
    statics.name = 'statics';
    g.add(statics);

    this.ambient = new Ambient(map, this.decor, this.props, this.ground, this.worldMat, this.particles);
    this.ambient.checkpointSprites = this.road.group.children.filter((ch) => ch.name === 'checkpoint');
    g.add(this.ambient.group);

    // animated props and cars don't cast into the one-off shadow render (cars use contact shadows)
    const P = this.props;
    const animated = [this.ambient.group, ...P.turbines.map((r) => r.parent!), P.craneTop, P.excavatorArm?.parent, P.windmillSails, ...P.flags];
    for (const o of animated) o?.traverse((ch) => (ch.castShadow = false));
    this.renderer.shadowMap.needsUpdate = true;
  }

  private disposeContent() {
    const keep = new Set<unknown>([this.worldMat]);
    this.content.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
      for (const m of mats) {
        if (keep.has(m)) continue;
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
        m.dispose();
      }
    });
    this.scene.remove(this.content);
    this.content = new THREE.Group();
    this.scene.add(this.content);
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.post?.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.particles.uniforms.uScale.value = (h * this.renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
  }

  setPixelRatio(pr: number) {
    this.quality.pixelRatio = pr;
    this.renderer.setPixelRatio(pr);
    this.resize();
  }

  update(dt: number, t: number) {
    this.waterUniforms.uTime.value = t;
    treeUniforms.uTime.value = t;
    this.ambient.update(dt, t);
    this.particles.update(dt);
    this.skid.update(t);
  }

  render() {
    if (this.post?.enabled) this.post.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /** One-off beauty shot of the island for the track card. */
  snapshot(width = 360, height = 230) {
    const c = this.map.center;
    const span = Math.max(this.map.world.maxX - this.map.world.minX, this.map.world.maxZ - this.map.world.minZ);
    const cam = new THREE.PerspectiveCamera(22, width / height, 20, 4000);
    const d = span * 0.95;
    cam.position.set(c.x + d, d * 0.95, c.z + d);
    cam.lookAt(c.x + 2, 0, c.z - 4);
    const size = this.renderer.getSize(new THREE.Vector2());
    cam.aspect = size.x / size.y;
    cam.updateProjectionMatrix();
    this.renderer.render(this.scene, cam);
    const src = this.renderer.domElement;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const g = out.getContext('2d')!;
    const bg = g.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#dcd9d3');
    bg.addColorStop(1, '#b9bcbc');
    g.fillStyle = bg;
    g.fillRect(0, 0, width, height);
    // cover-crop the full frame into the thumbnail
    const s = Math.max(width / src.width, height / src.height) * 1.25;
    const dw = src.width * s, dh = src.height * s;
    g.drawImage(src, (width - dw) / 2, (height - dh) / 2, dw, dh);
    return out.toDataURL('image/jpeg', 0.85);
  }
}
