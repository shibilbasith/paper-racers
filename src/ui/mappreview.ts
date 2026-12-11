/** Tiny illustrated top-down preview of a map (island + track), oriented like the game camera. */
import type { MapDef } from '../shared/maps';
import { buildTrack } from '../shared/track';

const YAW = Math.PI / 4;
const SQ = 0.7;
const cache = new Map<string, string>();

const project = (x: number, z: number): [number, number] => {
  const c = Math.cos(YAW), s = Math.sin(YAW);
  return [x * c - z * s, (x * s + z * c) * SQ];
};
const unproject = (u: number, v: number): [number, number] => {
  const c = Math.cos(YAW), s = Math.sin(YAW);
  const w = v / SQ;
  return [u * c + w * s, -u * s + w * c];
};

export function mapPreview(map: MapDef, w = 240, h = 150): string {
  const key = `${map.id}:${w}x${h}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const tr = buildTrack(map);
  // fit the island's coastline (sampled around its centre) into the canvas
  const cx = map.center.x, cz = map.center.z;
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 36) {
    let r = 20;
    while (r < 260 && map.coastSdf(cx + Math.cos(a) * r, cz + Math.sin(a) * r) < 0) r += 2;
    const [u, v] = project(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  const pad = 1.12;
  const scale = Math.min(w / (maxU - minU), h / (maxV - minV)) / pad;
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
  const toPx = (u: number, v: number): [number, number] => [(u - cu) * scale + w / 2, (v - cv) * scale + h / 2];

  const c = document.createElement('canvas');
  const dpr = 2;
  c.width = w * dpr;
  c.height = h * dpr;
  const g = c.getContext('2d')!;
  const img = g.createImageData(c.width, c.height);
  for (let py = 0; py < c.height; py++)
    for (let px = 0; px < c.width; px++) {
      const u = (px / dpr - w / 2) / scale + cu, v = (py / dpr - h / 2) / scale + cv;
      const [x, z] = unproject(u, v);
      const hgt = map.naturalHeight(x, z);
      const o = (py * c.width + px) * 4;
      let r: number, gg: number, b: number, a = 255;
      if (hgt < 0) {
        const deep = Math.min(1, -hgt / 6);
        r = 150 - deep * 40;
        gg = 220 - deep * 25;
        b = 228 - deep * 5;
        a = hgt < -5 ? 0 : 255 * Math.min(1, (hgt + 5) / 2.5);
      } else if (hgt < 1.4) {
        r = 243; gg = 224; b = 179;
      } else {
        const k = Math.min(1, hgt / 40);
        const snow = hgt > 30 ? Math.min(1, (hgt - 30) / 8) : 0;
        r = 150 + k * 60 + snow * 40;
        gg = 205 + k * 10 + snow * 35;
        b = 125 + k * 70 + snow * 55;
      }
      img.data[o] = r;
      img.data[o + 1] = gg;
      img.data[o + 2] = b;
      img.data[o + 3] = a;
    }
  g.putImageData(img, 0, 0);
  g.scale(dpr, dpr);
  // track: soft outline, ink line, dashed centre
  const path = new Path2D();
  for (let i = 0; i <= tr.n; i += 3) {
    const k = i % tr.n;
    const [px, py] = toPx(...project(tr.x[k], tr.z[k]));
    if (i === 0) path.moveTo(px, py);
    else path.lineTo(px, py);
  }
  path.closePath();
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 6;
  g.stroke(path);
  g.strokeStyle = '#2b3445';
  g.lineWidth = 3;
  g.stroke(path);
  // start line
  const [sx, sy] = toPx(...project(tr.x[0], tr.z[0]));
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#22324b';
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(sx, sy, 4.2, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#e8544a';
  g.beginPath();
  g.arc(sx, sy, 2, 0, Math.PI * 2);
  g.fill();
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
