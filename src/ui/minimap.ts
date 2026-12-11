/** Small hand-drawn track diagram, oriented like the isometric camera. */
import { FLAG_BRIDGE, FLAG_TUNNEL, type Track } from '../shared/track';

const NS = 'http://www.w3.org/2000/svg';
const YAW = (45 * Math.PI) / 180; // matches the camera yaw
const SQUASH = 0.66; // ≈ sin(camera pitch)

export class Minimap {
  readonly svg: SVGSVGElement;
  private dots = new Map<string, SVGGElement>();
  private layer: SVGGElement;

  constructor(track: Track) {
    const svg = document.createElementNS(NS, 'svg');
    this.svg = svg;
    const pts: [number, number][] = [];
    for (let i = 0; i < track.n; i += 3) pts.push(this.project(track.x[i], track.z[i]));
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const pad = 12;
    svg.setAttribute('viewBox', `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`);
    const d = 'M' + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L') + 'Z';
    const seg = (pred: (i: number) => boolean) => {
      const out: string[] = [];
      let cur: string[] = [];
      for (let i = 0; i <= track.n; i += 2) {
        const k = i % track.n;
        if (pred(k)) {
          const [x, y] = this.project(track.x[k], track.z[k]);
          cur.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
        } else if (cur.length) {
          out.push('M' + cur.join('L'));
          cur = [];
        }
      }
      if (cur.length) out.push('M' + cur.join('L'));
      return out.join('');
    };
    const [sx, sy] = this.project(track.x[0], track.z[0]);
    const [ax, ay] = this.project(track.x[40], track.z[40]);
    const [bx, by] = this.project(track.x[46], track.z[46]);
    const ang = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
    const [tx, ty] = this.project(track.x[3], track.z[3]);
    const lineAng = (Math.atan2(ty - sy, tx - sx) * 180) / Math.PI + 90;
    svg.innerHTML = `
      <defs>
        <filter id="mmrough" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="3"/>
          <feDisplacementMap in="SourceGraphic" scale="2.2"/>
        </filter>
      </defs>
      <g filter="url(#mmrough)">
        <path d="${d}" fill="none" stroke="#e8e0cf" stroke-width="12" stroke-linejoin="round"/>
        <path d="${d}" fill="none" stroke="#22324b" stroke-width="3.4" stroke-linejoin="round"/>
        <path d="${seg((i) => !!(track.flags[i] & FLAG_BRIDGE))}" fill="none" stroke="#e8544a" stroke-width="4.2" stroke-linecap="round"/>
        <path d="${seg((i) => !!(track.flags[i] & FLAG_TUNNEL))}" fill="none" stroke="#fbf8f1" stroke-width="3.6" stroke-dasharray="2.5 2.5"/>
      </g>
      <path d="${d}" fill="none" stroke="#fff" stroke-width="0.9" stroke-dasharray="3 5" opacity=".75"/>
      <g transform="translate(${sx} ${sy}) rotate(${lineAng})">
        <rect x="-7" y="-2" width="14" height="4" fill="#fff" stroke="#22324b" stroke-width=".8"/>
        <path d="M-7 -2h3.5v2h-3.5zM0 -2h3.5v2H0zM-3.5 0h3.5v2h-3.5zM3.5 0H7v2H3.5z" fill="#22324b"/>
      </g>
      <g transform="translate(${ax} ${ay}) rotate(${ang})"><path d="M-3 -4 L4 0 L-3 4" fill="none" stroke="#e8544a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>
      <g class="dots"></g>`;
    this.layer = svg.querySelector('.dots')!;
  }

  project(x: number, z: number): [number, number] {
    const c = Math.cos(YAW), s = Math.sin(YAW);
    return [x * c - z * s, (x * s + z * c) * SQUASH];
  }

  update(list: { id: string; x: number; z: number; color: string; isMe: boolean }[]) {
    const seen = new Set<string>();
    for (const r of list) {
      seen.add(r.id);
      let g = this.dots.get(r.id);
      if (!g) {
        g = document.createElementNS(NS, 'g');
        g.innerHTML = r.isMe
          ? `<circle r="9" fill="${r.color}" opacity=".25"><animate attributeName="r" values="6;11;6" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" values=".35;0;.35" dur="1.6s" repeatCount="indefinite"/></circle><circle r="6" fill="${r.color}" stroke="#22324b" stroke-width="2"/>`
          : `<circle r="4.6" fill="${r.color}" stroke="#fff" stroke-width="1.6"/>`;
        this.dots.set(r.id, g);
        if (r.isMe) this.layer.appendChild(g);
        else this.layer.insertBefore(g, this.layer.firstChild);
      }
      const [x, y] = this.project(r.x, r.z);
      g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    }
    for (const [id, g] of this.dots)
      if (!seen.has(id)) {
        g.remove();
        this.dots.delete(id);
      }
  }
}
