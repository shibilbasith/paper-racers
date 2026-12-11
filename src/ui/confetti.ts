/** Paper confetti on a 2D canvas overlay (bursts and gentle rain). */
const COLORS = ['#e8544a', '#3f86e0', '#f4c236', '#58b86a', '#9a6fe0', '#f28c38', '#3cc4d2', '#ffffff'];

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vr: number;
  flip: number;
  vf: number;
  color: string;
  life: number;
}

export class Confetti {
  readonly canvas = document.createElement('canvas');
  private g = this.canvas.getContext('2d')!;
  private bits: Bit[] = [];
  private raining = false;
  private raf = 0;
  private last = 0;

  constructor() {
    this.canvas.className = 'confetti';
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private spawn(x: number, y: number, vx: number, vy: number): Bit {
    return {
      x, y, vx, vy,
      w: 6 + Math.random() * 7,
      h: 4 + Math.random() * 5,
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 8,
      flip: Math.random() * Math.PI,
      vf: 4 + Math.random() * 8,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      life: 0,
    };
  }

  burst(x = innerWidth / 2, y = innerHeight * 0.44, n = 90) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 250 + Math.random() * 520;
      this.bits.push(this.spawn(x, y, Math.cos(a) * s, Math.sin(a) * s - 260));
    }
    this.start();
  }

  rain(on: boolean) {
    this.raining = on;
    if (on) this.start();
  }

  private start() {
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.step(dt);
      if (this.bits.length || this.raining) this.raf = requestAnimationFrame(tick);
      else {
        this.raf = 0;
        this.g.clearRect(0, 0, innerWidth, innerHeight);
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  private step(dt: number) {
    if (this.raining && this.bits.length < 140 && Math.random() < dt * 40) {
      this.bits.push(this.spawn(Math.random() * innerWidth, -20, (Math.random() - 0.5) * 40, 60 + Math.random() * 60));
    }
    const g = this.g;
    g.clearRect(0, 0, innerWidth, innerHeight);
    const H = innerHeight + 30;
    this.bits = this.bits.filter((b) => b.y < H && b.life < 12);
    for (const b of this.bits) {
      b.life += dt;
      b.vx *= Math.exp(-2.4 * dt);
      b.vy = b.vy * Math.exp(-2.4 * dt) + 520 * dt * 0.35;
      b.vy = Math.min(b.vy, 150);
      b.x += (b.vx + Math.sin(b.life * 3 + b.flip) * 22) * dt;
      b.y += b.vy * dt;
      b.rot += b.vr * dt;
      b.flip += b.vf * dt;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.rot);
      g.scale(1, Math.cos(b.flip));
      g.fillStyle = b.color;
      g.shadowColor = 'rgba(30,52,84,0.18)';
      g.shadowBlur = 2;
      g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      g.restore();
    }
  }
}
