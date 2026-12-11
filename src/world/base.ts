/**
 * The model "tile" the island sits on: a rounded slab with a cream rim and a
 * soft drop shadow on the table below, like a miniature diorama.
 */
import * as THREE from 'three';
import type { MapDef } from '../shared/maps';

export interface SlabBox {
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  r: number;
}

export function slabBox(map: MapDef): SlabBox {
  const W = map.world;
  return { cx: (W.minX + W.maxX) / 2, cz: (W.minZ + W.maxZ) / 2, hx: (W.maxX - W.minX) / 2 - 4, hz: (W.maxZ - W.minZ) / 2 - 4, r: 26 };
}

function roundedRect(b: SlabBox, inset = 0) {
  const s = new THREE.Shape();
  const hx = b.hx - inset, hz = b.hz - inset, r = Math.max(2, b.r - inset);
  // shape lives in (x, y) = (world x, -world z) so it can be rotated flat
  s.moveTo(-hx + r, -hz);
  s.lineTo(hx - r, -hz);
  s.absarc(hx - r, -hz + r, r, -Math.PI / 2, 0, false);
  s.lineTo(hx, hz - r);
  s.absarc(hx - r, hz - r, r, 0, Math.PI / 2, false);
  s.lineTo(-hx + r, hz);
  s.absarc(-hx + r, hz - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-hx, -hz + r);
  s.absarc(-hx + r, -hz + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

export function buildBase(map: MapDef) {
  const b = slabBox(map);
  const g = new THREE.Group();
  g.name = 'base';
  const DEPTH = 10;
  const TOP = 0.45; // rim sits a little above the water line

  // rim wall: a ring (outer rounded rect with the inner one cut out), extruded downwards
  const ring = roundedRect(b);
  ring.holes.push(roundedRect(b, 1.8));
  const wallGeo = new THREE.ExtrudeGeometry(ring, { depth: DEPTH, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 3, curveSegments: 20 });
  wallGeo.rotateX(Math.PI / 2); // extrude along -y
  const wall = new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({ color: '#f2ebdf', roughness: 0.85 }));
  wall.position.set(b.cx, TOP, b.cz);
  wall.castShadow = true;
  wall.receiveShadow = true;
  g.add(wall);

  // floor of the tile (hidden under the sea, closes the model from below)
  const floorGeo = new THREE.ShapeGeometry(roundedRect(b, 0.5), 20);
  floorGeo.rotateX(Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ color: '#e7dfd2', roughness: 1 }));
  floor.position.set(b.cx, -DEPTH + TOP + 0.2, b.cz);
  g.add(floor);

  // soft drop shadow on the "table"
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  x.filter = 'blur(18px)';
  x.fillStyle = 'rgba(40,36,30,0.55)';
  x.beginPath();
  x.roundRect(40, 40, 176, 176, 30);
  x.fill();
  const tex = new THREE.CanvasTexture(c);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(b.hx * 2.5, b.hz * 2.5).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  shadow.position.set(b.cx + 10, -DEPTH - 0.5, b.cz + 8);
  shadow.renderOrder = -2;
  g.add(shadow);
  return { group: g, box: b };
}
