import '@fontsource/fredoka/500.css';
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import '@fontsource/caveat/600.css';
import '@fontsource/caveat/700.css';
import './ui/styles.css';
import { Game } from './game/game';
import { connect } from './net/net';
import { getMap } from './shared/maps';
import { World } from './world/world';

async function boot() {
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const root = document.getElementById('ui')!;
  // make sure canvas text textures use the real fonts
  await Promise.race([
    Promise.all(['700 64px Fredoka', '600 16px Nunito', '700 24px Caveat'].map((f) => document.fonts.load(f))),
    new Promise((r) => setTimeout(r, 1500)),
  ]);
  const netPromise = connect();
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('pr.map');
  } catch {
    /* ignore */
  }
  const world = new World(canvas, getMap(saved));
  const net = await netPromise;
  const game = new Game(world, root, net);

  let last = performance.now();
  let thumbDone = false;
  // frame-time clamp (a larger value is only useful for slow software-GL testing)
  const dtMax = Math.min(0.25, Number(new URLSearchParams(location.search).get('dtmax')) || 0.05);
  const frame = (now: number) => {
    const dt = Math.min(dtMax, Math.max(0, (now - last) / 1000));
    last = now;
    game.update(dt);
    world.update(dt, now / 1000);
    if (!thumbDone) {
      thumbDone = true;
      game.ui.setThumbnail(world.snapshot());
    }
    world.render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  (window as unknown as { __game: Game }).__game = game;
}

boot();
