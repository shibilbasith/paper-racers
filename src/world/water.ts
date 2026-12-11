/** Stylised water: depth tint from the baked height texture, shore foam, shimmer, soft edge fade. */
import * as THREE from 'three';
import type { MapDef } from '../shared/maps';
import type { SlabBox } from './base';

export function buildWater(heightTex: THREE.Texture, map: MapDef, box: SlabBox) {
  const WORLD = map.world;
  const geo = new THREE.PlaneGeometry(box.hx * 2 + 4, box.hz * 2 + 4, 120, 120);
  geo.rotateX(-Math.PI / 2);
  geo.translate(box.cx, 0, box.cz);
  const uniforms = {
    uTime: { value: 0 },
    uHeight: { value: heightTex },
    uHMin: { value: new THREE.Vector2(WORLD.minX, WORLD.minZ) },
    uHSize: { value: new THREE.Vector2(WORLD.maxX - WORLD.minX, WORLD.maxZ - WORLD.minZ) },
    // the sea fills the model tile exactly (rounded rectangle)
    uBoxC: { value: new THREE.Vector2(box.cx, box.cz) },
    uBoxH: { value: new THREE.Vector2(box.hx - 0.6, box.hz - 0.6) },
    uBoxR: { value: box.r - 0.6 },
    uShallow: { value: new THREE.Color('#a3dcd3') },
    uMid: { value: new THREE.Color('#78c2cf') },
    uDeep: { value: new THREE.Color('#5ea3c4') },
  };
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0,
    envMapIntensity: 0.55,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        varying vec3 vWPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.y += sin(position.x * 0.09 + uTime * 0.9) * 0.06 + sin(position.z * 0.12 - uTime * 0.7) * 0.05;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform sampler2D uHeight;
        uniform vec2 uHMin, uHSize, uBoxC, uBoxH;
        uniform float uBoxR;
        uniform vec3 uShallow, uMid, uDeep;
        varying vec3 vWPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 huv = (vWPos.xz - uHMin) / uHSize;
        float edge = min(min(huv.x, 1.0 - huv.x), min(huv.y, 1.0 - huv.y));
        float th = mix(-12.0, texture2D(uHeight, clamp(huv, 0.0, 1.0)).r * 24.0 - 12.0, smoothstep(0.0, 0.06, edge));
        float depth = max(0.0, -th);
        vec3 wc = mix(uShallow, uMid, smoothstep(0.0, 1.8, depth));
        wc = mix(wc, uDeep, smoothstep(1.8, 5.5, depth));
        float wob = sin(uTime * 1.5 + vWPos.x * 0.33 + vWPos.z * 0.21) * 0.12 + sin(uTime * 0.8 - vWPos.z * 0.4) * 0.06;
        float foam = smoothstep(0.55, 0.12, depth + wob);
        float ring = smoothstep(0.1, 0.0, abs(depth - (1.05 + 0.3 * sin(uTime * 0.9 + vWPos.x * 0.05)))) * smoothstep(2.4, 0.8, depth);
        wc = mix(wc, vec3(1.0), clamp(foam * 0.9 + ring * 0.4, 0.0, 1.0));
        diffuseColor.rgb = wc;
        vec2 bq = abs(vWPos.xz - uBoxC) - (uBoxH - uBoxR);
        if (length(max(bq, 0.0)) + min(max(bq.x, bq.y), 0.0) - uBoxR > 0.0) discard;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal = normalize(normal + vec3(sin(vWPos.x * 0.6 + uTime * 1.1) * 0.035 + sin(vWPos.z * 1.1 - uTime) * 0.025, 0.0, cos(vWPos.z * 0.7 + uTime * 0.9) * 0.035));`,
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = -1;
  mesh.name = 'water';
  return { mesh, uniforms };
}
