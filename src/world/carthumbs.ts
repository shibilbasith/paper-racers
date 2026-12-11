/** Studio renders of every car model for the car picker (transparent PNG data URLs). */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CARS } from '../shared/protocol';
import { CarModel } from './car';

export function renderCarThumbs(w = 200, h = 124): string[] {
  let r: THREE.WebGLRenderer;
  try {
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: true });
  } catch {
    return [];
  }
  r.setPixelRatio(2);
  r.setSize(w, h, false);
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(r);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.45;
  scene.add(new THREE.HemisphereLight('#f6efe4', '#b9b3a3', 1.2));
  const sun = new THREE.DirectionalLight('#ffe1b6', 2.4);
  sun.position.set(-4, 8, 5);
  scene.add(sun);

  // three-quarter front view, a little above — like picking a toy off the shelf
  const cam = new THREE.PerspectiveCamera(19.5, w / h, 1, 60);
  cam.position.set(8.2, 5.6, 9.6);
  cam.lookAt(0, 0.62, 0.15);

  const urls: string[] = [];
  CARS.forEach((_, i) => {
    const m = new CarModel(i);
    m.silhouette.visible = false;
    m.root.rotation.y = -0.18;
    scene.add(m.root);
    r.render(scene, cam);
    urls.push(r.domElement.toDataURL('image/png'));
    scene.remove(m.root);
    m.dispose();
  });

  env.dispose();
  pmrem.dispose();
  r.dispose();
  r.forceContextLoss();
  return urls;
}
