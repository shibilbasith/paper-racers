/** Top-down debug render of a map's terrain + track: npx tsx scripts/debug-map.ts <mapId> [out.png] */
import zlib from 'node:zlib';
import fs from 'node:fs';
import { getMap } from '../src/shared/maps';
import { buildTrack, FLAG_BRIDGE, FLAG_TUNNEL } from '../src/shared/track';

const map = getMap(process.argv[2]);
const W0 = map.world;
const S = 3; // px per unit
const W = (W0.maxX - W0.minX) * S, H = (W0.maxZ - W0.minZ) * S;
const img = Buffer.alloc(W * H * 3);
const set = (px: number, py: number, c: number[]) => {
  if (px < 0 || py < 0 || px >= W || py >= H) return;
  const o = (py * W + px) * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2];
};
for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
  const x = W0.minX + px / S, z = W0.minZ + py / S;
  const h = map.naturalHeight(x, z);
  let c: number[];
  if (h < 0) c = [70, 140, 200];
  else if (h < 1.3) c = [240, 220, 170];
  else { const k = Math.min(1, h / 50); c = [120 + 120 * k, 190 + 50 * k, 110 + 130 * k]; }
  if (h > 0 && Math.abs(h % 2) < 0.12) c = c.map((v) => v * 0.85);
  set(px, py, c);
}
const tr = buildTrack(map);
for (let i = 0; i < tr.n; i++) {
  const f = tr.flags[i];
  const col = f & FLAG_BRIDGE ? [220, 40, 40] : f & FLAG_TUNNEL ? [150, 40, 200] : [80, 80, 90];
  for (let o = -tr.hw; o <= tr.hw; o += 0.33) {
    const x = tr.x[i] + tr.nx[i] * o, z = tr.z[i] + tr.nz[i] * o;
    set(Math.round((x - W0.minX) * S), Math.round((z - W0.minZ) * S), i < 6 ? [255, 255, 255] : col);
  }
}
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; img.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3); }
const crcTable = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b: Buffer) => { let c = -1; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(process.argv[3] ?? 'debug-map.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
// summary: runs of bridges/tunnels and tight corners
const runs: string[] = []; let cur = -1, st = 0;
for (let i = 0; i <= tr.n; i++) { const f = i < tr.n ? tr.flags[i] : -2; if (f !== cur) { if (cur > 0) runs.push(`${cur === 1 ? 'bridge' : 'tunnel'} ${i - st} @(${tr.x[st].toFixed(0)},${tr.z[st].toFixed(0)}) y=${tr.y[st].toFixed(1)}`); cur = f; st = i; } }
let maxK = 0, minY = 99, maxY = -99; for (let i = 0; i < tr.n; i++) { maxK = Math.max(maxK, Math.abs(tr.curv[i])); minY = Math.min(minY, tr.y[i]); maxY = Math.max(maxY, tr.y[i]); }
const tight: string[] = []; for (let i = 0; i < tr.n; i++) if (Math.abs(tr.curv[i]) > 1 / 10 && Math.abs(tr.curv[i]) >= Math.abs(tr.curv[(i + 1) % tr.n]) && Math.abs(tr.curv[i]) >= Math.abs(tr.curv[(i - 1 + tr.n) % tr.n])) tight.push(`r=${(1 / Math.abs(tr.curv[i])).toFixed(1)}@(${tr.x[i].toFixed(0)},${tr.z[i].toFixed(0)})`);
console.log(`${map.name}: length ${tr.length.toFixed(0)}, y ${minY.toFixed(1)}..${maxY.toFixed(1)}, min radius ${(1 / maxK).toFixed(1)}`);
console.log(runs.join('\n'));
if (tight.length) console.log('tight:', tight.join(' '));
