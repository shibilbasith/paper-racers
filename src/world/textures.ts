/** Procedural canvas textures (no image assets needed). */
import * as THREE from 'three';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  return { c, g };
}

function tex(c: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean; aniso?: number } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = opts.aniso ?? 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Asphalt ribbon: u across the road (0..1), v along it (1 = 8 units). */
export function roadTexture() {
  const { c, g } = canvas(256, 512);
  g.fillStyle = '#50565f';
  g.fillRect(0, 0, 256, 512);
  // fine speckle
  const img = g.getImageData(0, 0, 256, 512);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 10;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // subtle lane wear
  g.fillStyle = 'rgba(0,0,0,0.05)';
  g.fillRect(52, 0, 30, 512);
  g.fillRect(174, 0, 30, 512);
  // edge lines
  g.fillStyle = '#f4f1e8';
  g.fillRect(9, 0, 6, 512);
  g.fillRect(241, 0, 6, 512);
  // centre dashes
  g.fillRect(125, 0, 6, 200);
  return tex(c, { repeat: true, aniso: 16 });
}

export function curbTexture() {
  const { c, g } = canvas(32, 64);
  g.fillStyle = '#e24b43';
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = '#f7f3ea';
  g.fillRect(0, 32, 32, 32);
  return tex(c, { repeat: true });
}

export function checkerTexture(cols = 10, rows = 2) {
  const s = 32;
  const { c, g } = canvas(cols * s, rows * s);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      g.fillStyle = (x + y) % 2 ? '#22272e' : '#f7f4ec';
      g.fillRect(x * s, y * s, s, s);
    }
  const t = tex(c);
  t.magFilter = THREE.NearestFilter;
  return t;
}

export function bannerTexture(text: string) {
  const { c, g } = canvas(1024, 160);
  g.fillStyle = '#23426e';
  g.fillRect(0, 0, 1024, 160);
  // checker ends
  const s = 20;
  for (const x0 of [0, 1024 - 4 * s])
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 4; x++) {
        g.fillStyle = (x + y) % 2 ? '#ffffff' : '#1b2330';
        g.fillRect(x0 + x * s, y * s, s, s);
      }
  g.fillStyle = '#ffffff';
  g.font = '700 92px Fredoka, Nunito, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, 86);
  g.fillStyle = '#f4c236';
  g.beginPath();
  g.moveTo(130, 80);
  g.lineTo(150, 68);
  g.lineTo(150, 92);
  g.fill();
  g.beginPath();
  g.moveTo(894, 80);
  g.lineTo(874, 68);
  g.lineTo(874, 92);
  g.fill();
  return tex(c);
}

export function signTexture(text: string, bg: string, fg: string, w = 512, h = 128, size = 72) {
  const { c, g } = canvas(w, h);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = `700 ${size}px Fredoka, Nunito, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  return tex(c);
}

/** White chevron arrows painted on the road (transparent background). */
export function arrowTexture() {
  const { c, g } = canvas(128, 256);
  g.clearRect(0, 0, 128, 256);
  g.fillStyle = 'rgba(247,244,236,0.92)';
  for (const y0 of [30, 120]) {
    g.beginPath();
    g.moveTo(64, y0);
    g.lineTo(116, y0 + 60);
    g.lineTo(96, y0 + 76);
    g.lineTo(64, y0 + 38);
    g.lineTo(32, y0 + 76);
    g.lineTo(12, y0 + 60);
    g.closePath();
    g.fill();
  }
  return tex(c);
}

/** Corner warning board: white chevrons on red. `dir` 1 = points right. */
export function chevronBoardTexture() {
  const { c, g } = canvas(256, 96);
  g.fillStyle = '#e24b43';
  g.fillRect(0, 0, 256, 96);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 3; i++) {
    const x = 40 + i * 70;
    g.beginPath();
    g.moveTo(x, 14);
    g.lineTo(x + 34, 48);
    g.lineTo(x, 82);
    g.lineTo(x - 16, 82);
    g.lineTo(x + 18, 48);
    g.lineTo(x - 16, 14);
    g.closePath();
    g.fill();
  }
  return tex(c);
}

export function radialTexture(inner = 'rgba(0,0,0,0.55)', outer = 'rgba(0,0,0,0)', size = 128) {
  const { c, g } = canvas(size, size);
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.45, inner.replace(/[\d.]+\)$/, (m) => `${parseFloat(m) * 0.7})`));
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return tex(c, { srgb: false });
}

/** Painted checkpoint number disc. */
export function checkpointTexture(n: number, color = '#3f86e0') {
  const { c, g } = canvas(128, 128);
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.arc(64, 64, 50, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = '700 64px Fredoka, Nunito, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 64, 68);
  return tex(c);
}

/** Streaky falling-water texture (scrolled vertically to animate). */
export function waterfallTexture() {
  const { c, g } = canvas(128, 256);
  const gr = g.createLinearGradient(0, 0, 128, 0);
  gr.addColorStop(0, 'rgba(160,215,235,0.75)');
  gr.addColorStop(0.5, 'rgba(225,245,252,0.95)');
  gr.addColorStop(1, 'rgba(160,215,235,0.75)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * 128, y = Math.random() * 256, h = 30 + Math.random() * 90;
    g.fillStyle = `rgba(255,255,255,${0.35 + Math.random() * 0.5})`;
    g.fillRect(x, y, 1.5 + Math.random() * 3, h);
    g.fillRect(x, y - 256, 1.5 + Math.random() * 3, h);
  }
  return tex(c, { repeat: true });
}
