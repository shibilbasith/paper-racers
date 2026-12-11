/** DOM overlay: paper cards, lobby, HUD, chat, labels, countdown, results. */
import { CARS, type ChatMsg, DEFAULT_LAPS, LAP_CHOICES, toLaps, type ResultRow, type RoomSnapshot } from '../shared/protocol';
import { MAPS, type MapDef } from '../shared/maps';
import type { Track } from '../shared/track';
import { Confetti } from './confetti';
import { carIcon, carTop, ICON, SQUIGGLE } from './icons';
import { mapPreview } from './mappreview';
import { Minimap } from './minimap';

export type Screen = 'menu' | 'room' | 'countdown' | 'racing' | 'finished' | 'results' | 'spectate';

export interface UIActions {
  create(name: string, color: number): void;
  join(code: string, name: string, color: number): void;
  leave(): void;
  ready(on: boolean): void;
  color(c: number): void;
  pickMap(id: string): void;
  pickLaps(n: number): void;
  chat(text: string): void;
  invite(): void;
  raceAgain(): void;
  backToLobby(): void;
}

export interface RankRow {
  id: string;
  name: string;
  color: number;
  isMe: boolean;
  place: number;
  finished: boolean;
  online: boolean;
}

type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: Child[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
export const fmtTime = (t: number | null | undefined) => {
  if (t === null || t === undefined || !Number.isFinite(t)) return '—';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
};
const lapsLabel = (n: number) => `${n} ${n === 1 ? 'lap' : 'laps'}`;
const hex = (c: number) => CARS[c]?.hex ?? '#e8544a';
const isLight = (c: number) => c === 6 || c === 2;
function avatar(name: string, color: number) {
  return h('span', { class: `avatar${isLight(color) ? ' light' : ''}`, style: { background: hex(color) } }, (name[0] ?? '?').toUpperCase());
}

export class UI {
  readonly root: HTMLElement;
  readonly confetti = new Confetti();
  private screen: Screen = 'menu';
  private brand: HTMLElement;
  private trackCard: HTMLElement;
  private thumb: HTMLImageElement;
  private lobby: HTMLElement;
  private players: HTMLElement;
  private prank: HTMLElement;
  private prows = new Map<string, HTMLElement>();
  private chat: HTMLElement;
  private msgs: HTMLElement;
  private chatInput: HTMLInputElement;
  private unread = 0;
  private hud: HTMLElement;
  private lapEl: HTMLElement;
  private posEl: HTMLElement;
  private speedEl: HTMLElement;
  private timeEl: HTMLElement;
  private bar: HTMLElement;
  private fill: HTMLElement;
  private icons = new Map<string, HTMLElement>();
  private barW = 300;
  private lastPlace = 0;
  private controls: HTMLElement;
  private mini: HTMLElement;
  minimap: Minimap;
  private map: MapDef;
  private trackInfo: HTMLElement;
  private toasts: HTMLElement;
  private labels: HTMLElement;
  private labelEls = new Map<string, HTMLElement>();
  private countdownEl: HTMLElement;
  private cdCurrent: HTMLElement | null = null;
  private cdKey = '';
  private results: HTMLElement;
  private touch: HTMLElement;
  private netChip: HTMLElement;
  private specChip: HTMLElement;
  private wrong: HTMLElement;
  // lobby form state
  name = '';
  color = 0;
  menuLaps = DEFAULT_LAPS; // race length for a race you create
  private laps = DEFAULT_LAPS; // race length shown (the room's once you're in one)
  private lapTicks!: HTMLElement;
  private joinOpen = false;
  private lastRoomKey = '';
  private carThumbs: string[] = [];

  constructor(root: HTMLElement, private A: UIActions, map: MapDef, track: Track) {
    this.map = map;
    this.root = root;
    this.name = safeGet('pr.name') ?? '';
    this.color = Number(safeGet('pr.color') ?? Math.floor(Math.random() * 8)) % 8;
    this.menuLaps = this.laps = toLaps(safeGet('pr.laps') ?? DEFAULT_LAPS);

    // brand
    this.brand = h('div', { class: 'card brand enter', html: `<h1><span class="p">PAPER ${ICON.flag.replace('<svg', '<svg class="flag"')}</span><span class="r">RACERS</span></h1><div class="tag">Small Cars. Big Friends. Real Fun.</div>` });

    // track card
    this.thumb = h('img', { alt: 'Island overview' });
    this.trackInfo = h('div', { class: 'ti' });
    this.trackCard = h('div', { class: 'card trackcard enter', style: { animationDelay: '.08s' } }, this.thumb, this.trackInfo);
    this.renderTrackInfo();

    this.lobby = h('div', { class: 'card lobby enter', style: { animationDelay: '.15s' } });

    // players (race)
    this.prank = h('div', { class: 'prank' });
    this.players = h('div', { class: 'card players' }, h('div', { class: 'tape left yellow' }), h('h3', {}, 'Players ', h('small', { class: 'pc' }, '')), this.prank);

    // chat
    this.msgs = h('div', { class: 'msgs', 'aria-live': 'polite' });
    this.chatInput = h('input', { class: 'input', placeholder: 'Type a message…', maxlength: '140', 'aria-label': 'Chat message' });
    const send = () => {
      const t = this.chatInput.value.trim();
      if (t) this.A.chat(t);
      this.chatInput.value = '';
    };
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        send();
        this.chatInput.blur();
      } else if (e.key === 'Escape') this.chatInput.blur();
    });
    const chatHead = h('h3', { onclick: () => this.toggleChat() }, h('span', {}, 'Chat'), h('span', { class: 'unread hidden' }, ''));
    this.chat = h(
      'div',
      { class: 'card chat enter', style: { animationDelay: '.2s' } },
      h('div', { class: 'tape right' }),
      chatHead,
      this.msgs,
      h('div', { class: 'chatin' }, this.chatInput, h('button', { class: 'send', 'aria-label': 'Send message', html: ICON.send, onclick: send })),
    );

    // controls
    const k = (keys: string, what: string) => `<div class="k"><span>${keys}</span><span>${what}</span></div>`;
    const cap = (s: string) => `<span class="key">${s}</span>`;
    this.controls = h('div', {
      class: 'card controls enter',
      style: { animationDelay: '.25s' },
      html: `<h3>Controls <i>▾</i></h3>
        ${k(cap('W') + cap('↑'), 'Accelerate')}
        ${k(cap('S') + cap('↓'), 'Brake / Reverse')}
        ${k(cap('A') + cap('←'), 'Steer Left')}
        ${k(cap('D') + cap('→'), 'Steer Right')}
        ${k(cap('Space'), 'Drift')}
        ${k(cap('R'), 'Reset Car')}
        ${k(cap('Enter'), 'Chat')}`,
    });
    this.controls.querySelector('h3')!.addEventListener('click', () => this.controls.classList.toggle('collapsed'));

    // HUD
    this.lapEl = h('div', { class: 'lap' }, 'Lap', h('b', {}, `1/${this.laps}`));
    this.fill = h('div', { class: 'fill' });
    this.lapTicks = h('div', { class: 'laps' });
    this.bar = h('div', { class: 'bar' }, h('div', { class: 'rail' }, this.fill, this.lapTicks), h('span', { class: 'finish', html: ICON.finish }));
    this.posEl = h('div', { class: 'pos' }, '—');
    this.speedEl = h('b', {}, '0');
    this.timeEl = h('div', { class: 'time' }, '00:00.00');
    this.hud = h('div', { class: 'card hud off' }, this.timeEl, this.lapEl, this.bar, this.posEl, h('div', { class: 'speed' }, this.speedEl, h('span', {}, 'KM/H')));
    new ResizeObserver(() => {
      this.barW = this.bar.clientWidth - 28;
      this.drawLapTicks();
    }).observe(this.bar);

    // minimap
    this.minimap = new Minimap(track);
    this.mini = h('div', { class: 'card minimap' }, h('div', { class: 'cap' }, h('span', {}, 'Track map'), h('span', {}, 'N ↗')), this.minimap.svg);

    this.toasts = h('div', { class: 'toasts' });
    this.labels = h('div', { class: 'labels' });
    this.countdownEl = h('div', { class: 'countdown' });
    this.results = h('div', { class: 'card results hidden' });
    this.netChip = h('div', { class: 'netchip' }, h('i'), h('span', {}, 'Connecting…'));
    this.specChip = h('div', { class: 'card spectate hidden' }, '👀 Watching this race — you’ll join the next one');
    this.wrong = h('div', { class: 'wrongway hidden' }, '↺ WRONG WAY');

    // touch controls
    this.touch = h('div', { class: 'touch hidden' });

    root.append(this.labels, this.brand, this.trackCard, this.players, this.mini, this.controls, this.hud, this.chat, this.lobby, this.results, this.countdownEl, this.toasts, this.netChip, this.specChip, this.wrong, this.touch);
    document.body.append(this.confetti.canvas);
    addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && !this.touchMode) {
        this.touchMode = true;
        this.syncTouch();
      }
    });
    // cards drift a few pixels with the pointer, like paper layered over the diorama
    addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      document.body.style.setProperty('--mx', ((e.clientX / innerWidth) * 2 - 1).toFixed(3));
      document.body.style.setProperty('--my', ((e.clientY / innerHeight) * 2 - 1).toFixed(3));
    });
    this.renderMenu();
    this.setScreen('menu');
  }

  // ---------------------------------------------------------------- screens
  setScreen(s: Screen) {
    const prev = this.screen;
    this.screen = s;
    document.body.dataset.screen = s;
    const racing = s === 'countdown' || s === 'racing' || s === 'finished' || s === 'spectate';
    this.lobby.classList.toggle('off', !(s === 'menu' || s === 'room'));
    if ((s === 'menu' || s === 'room') && prev !== 'menu' && prev !== 'room') this.reenter(this.lobby);
    this.hud.classList.toggle('off', !racing);
    if (racing && this.hud.classList.contains('off') === false && !(prev === 'countdown' || prev === 'racing' || prev === 'finished' || prev === 'spectate')) this.reenter(this.hud);
    this.players.classList.toggle('off', !racing);
    this.mini.classList.toggle('off', !racing);
    if (racing && !(prev === 'countdown' || prev === 'racing' || prev === 'finished' || prev === 'spectate')) {
      this.reenter(this.players, 0.1);
      this.reenter(this.mini, 0.2);
    }
    this.chat.classList.toggle('off', s === 'menu');
    this.brand.classList.toggle('compact', racing || s === 'results');
    this.trackCard.classList.toggle('compact', racing || s === 'results');
    this.controls.classList.toggle('off', s === 'results');
    // fold the key guide away while racing so it doesn't cover the track (click to reopen)
    if (racing !== (prev === 'countdown' || prev === 'racing' || prev === 'finished' || prev === 'spectate')) this.controls.classList.toggle('collapsed', racing);
    this.specChip.classList.toggle('hidden', s !== 'spectate');
    this.syncTouch();
    if (s !== 'racing') this.wrongWay(false);
    if (s !== 'results') {
      this.results.classList.add('hidden');
      this.confetti.rain(false);
    }
  }

  /** Touch controls show on touch-first devices, or as soon as someone touches the screen. */
  private touchMode = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches);
  private syncTouch() {
    const s = this.screen;
    this.touch.classList.toggle('hidden', !(this.touchMode && (s === 'racing' || s === 'countdown')));
    document.body.classList.toggle('touchmode', this.touchMode);
  }

  private reenter(el: HTMLElement, delay = 0) {
    el.classList.remove('enter');
    void el.offsetWidth;
    el.style.animationDelay = `${delay}s`;
    el.classList.add('enter');
  }

  setThumbnail(url: string) {
    this.thumb.src = url;
  }

  setNet(online: boolean, rtt: number) {
    this.netChip.classList.toggle('offline', !online);
    this.netChip.lastElementChild!.textContent = online ? `Online · ${Math.round(rtt)} ms` : 'Offline mode · solo practice';
  }

  // ---------------------------------------------------------------- lobby: menu
  /** Race length changed (room setting, or the menu choice). */
  setLaps(n: number) {
    n = toLaps(n);
    if (n === this.laps) return;
    this.laps = n;
    this.renderTrackInfo();
    this.drawLapTicks();
    this.lapEl.querySelector('b')!.textContent = `1/${n}`;
    if (this.screen === 'menu') {
      this.lobby.querySelectorAll('.meta-laps').forEach((el) => (el.textContent = lapsLabel(n)));
      this.markLapPicker(n);
    }
  }

  private drawLapTicks() {
    this.lapTicks.innerHTML = '';
    for (let i = 1; i < this.laps; i++) this.lapTicks.append(h('i', { style: { left: `${(i / this.laps) * 100}%` } }));
  }

  /** 1 · 2 · 3 segmented control for the race length. */
  private lapPicker(selected: number, onPick: (n: number) => void) {
    const wrap = h('div', { class: 'seg lapseg', role: 'radiogroup', 'aria-label': 'Laps' });
    for (const n of LAP_CHOICES) {
      wrap.append(h('button', {
        class: n === selected ? 'on' : '',
        role: 'radio',
        'aria-checked': String(n === selected),
        'aria-label': lapsLabel(n),
        'data-laps': String(n),
        onclick: () => {
          if (n === this.laps) return;
          this.markLapPicker(n);
          onPick(n);
        },
      }, String(n)));
    }
    return wrap;
  }

  private markLapPicker(n: number) {
    this.lobby.querySelectorAll<HTMLElement>('.lapseg button').forEach((b) => {
      const on = Number(b.dataset.laps) === n;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
  }

  /** Switch every map-dependent bit of the UI to a newly loaded island. */
  setMap(map: MapDef, track: Track) {
    this.map = map;
    this.renderTrackInfo();
    const fresh = new Minimap(track);
    this.minimap.svg.replaceWith(fresh.svg);
    this.minimap = fresh;
    this.lastRoomKey = '';
  }

  private renderTrackInfo() {
    const m = this.map;
    this.thumb.alt = `${m.name} island overview`;
    this.trackInfo.innerHTML = `<h2>${m.name} <span class="sun">${ICON.sun} Sunny</span></h2>
      <div class="row">${ICON.pin} ${m.km} km</div>
      <div class="row">${ICON.laps} ${lapsLabel(this.laps)}</div>
      <div class="row">${ICON.mountain} Elevation +${m.elevation}m</div>`;
  }

  /** Island picker cards (previews are drawn from the real terrain + track). */
  private mapPicker(selected: string, onPick: (id: string) => void, compact = false) {
    const wrap = h('div', { class: `maps${compact ? ' compact' : ''}`, role: 'radiogroup', 'aria-label': 'Island' });
    for (const m of MAPS) {
      const on = m.id === selected;
      wrap.append(
        h('button', {
          class: `mapcard${on ? ' on' : ''}`,
          role: 'radio',
          'aria-checked': String(on),
          title: m.blurb,
          onclick: () => {
            if (m.id === selected) return;
            wrap.querySelectorAll('.mapcard').forEach((b) => b.classList.remove('on'));
            (wrap.querySelector(`[data-map="${m.id}"]`) as HTMLElement)?.classList.add('on');
            onPick(m.id);
          },
          'data-map': m.id,
        },
          h('img', { src: mapPreview(m), alt: '' }),
          h('span', { class: 'mn' }, m.name),
          h('span', { class: 'ms' }, `${m.km} km · +${m.elevation} m`),
        ),
      );
    }
    return wrap;
  }

  renderMenu(prefillCode = '', error = '') {
    this.lastRoomKey = '';
    this.setLaps(this.menuLaps);
    const L = this.lobby;
    L.innerHTML = '';
    const nameIn = h('input', { class: 'input', value: this.name, maxlength: '14', placeholder: 'e.g. shibil', 'aria-label': 'Your name', autocomplete: 'off' });
    nameIn.addEventListener('input', () => {
      this.name = nameIn.value;
      safeSet('pr.name', this.name);
    });
    nameIn.addEventListener('keydown', (e) => e.stopPropagation());
    const cars = this.carPicker(new Set(), (c) => {
      this.color = c;
      safeSet('pr.color', String(c));
    });
    const codeIn = h('input', { class: 'input code-in', placeholder: 'PAPER-42', maxlength: '12', value: prefillCode, 'aria-label': 'Race code' });
    codeIn.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') doJoin();
    });
    const doJoin = () => this.A.join(codeIn.value, this.nameOrDefault(), this.color);
    const joinRow = h('div', { class: `joinrow${this.joinOpen || prefillCode ? '' : ' hidden'}` }, codeIn, h('button', { class: 'btn blue', onclick: doJoin }, 'Join'));
    appendAll(L,
      h('div', { class: 'tape' }),
      h('div', { class: 'head' },
        h('div', {}, h('span', { class: 'kicker' }, 'Race card'), h('h2', {}, this.map.name), h('div', { class: 'meta' }, `${this.map.km} km · `, h('span', { class: 'meta-laps' }, lapsLabel(this.laps)), ' · up to 8 racers')),
        h('div', { class: 'code' }, h('span', { class: 'kicker' }, 'Race code'), h('span', { class: 'v', style: { opacity: '.35' } }, 'PAPER-··')),
      ),
      h('div', { class: 'field' }, h('span', { class: 'kicker' }, 'Pick your island'), this.mapPicker(this.map.id, (id) => this.A.pickMap(id))),
      h('div', { class: 'namerow' },
        h('label', { class: 'field' }, h('span', { class: 'kicker' }, 'Your name'), nameIn),
        h('div', { class: 'field' }, h('span', { class: 'kicker' }, 'Laps'), this.lapPicker(this.menuLaps, (n) => this.A.pickLaps(n))),
      ),
      h('div', { class: 'field' }, h('span', { class: 'kicker' }, 'Pick your car · ', cars.label), cars.wrap),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => this.A.create(this.nameOrDefault(), this.color) }, 'Create race'),
        h('button', {
          class: 'btn',
          onclick: () => {
            this.joinOpen = true;
            joinRow.classList.remove('hidden');
            codeIn.focus();
          },
        }, 'Join race'),
      ),
      joinRow,
      h('p', { class: `note${error ? ' err' : ''}` }, error || 'Create a race and share the code — up to 8 friends can race together.'),
    );
    if (prefillCode) setTimeout(() => codeIn.focus(), 400);
  }

  private nameOrDefault() {
    const n = this.name.trim();
    if (n) return n;
    const pick = ['shibil', 'racer', 'speedy', 'zoom'][Math.floor(Math.random() * 4)];
    this.name = pick;
    return pick;
  }

  /** Studio renders of each car, produced once the 3D renderer is up. */
  setCarThumbs(urls: string[]) {
    if (urls.length !== CARS.length) return;
    this.carThumbs = urls;
    this.root.querySelectorAll<HTMLElement>('.carpick .pic').forEach((el) => (el.innerHTML = this.carPic(Number(el.dataset.car))));
  }

  private carPic(i: number) {
    const url = this.carThumbs[i];
    return url ? `<img src="${url}" alt="" draggable="false">` : carTop(hex(i));
  }

  /** One card per car model; a car taken by someone else in the room is greyed out. */
  private carPicker(taken: Set<number>, onPick: (c: number) => void) {
    const label = h('b', { class: 'carlabel' }, CARS[this.color]?.name ?? '');
    const wrap = h('div', { class: 'cars', role: 'radiogroup', 'aria-label': 'Car' });
    CARS.forEach((c, i) => {
      const isTaken = taken.has(i) && i !== this.color;
      const b = h('button', {
        class: `carpick${i === this.color ? ' on' : ''}`,
        title: isTaken ? `${c.name} (taken)` : c.name,
        'aria-label': `${c.name}, ${c.paint.toLowerCase()}${isTaken ? ', taken' : ''}`,
        role: 'radio',
        'aria-checked': String(i === this.color),
        disabled: isTaken,
        onclick: () => {
          wrap.querySelectorAll('.carpick').forEach((s) => {
            s.classList.remove('on');
            s.setAttribute('aria-checked', 'false');
          });
          b.classList.add('on');
          b.setAttribute('aria-checked', 'true');
          label.textContent = c.name;
          onPick(i);
        },
      },
        h('span', { class: 'pic', 'data-car': String(i), html: this.carPic(i) }),
        h('span', { class: 'cn' }, h('i', { style: { background: c.hex } }), c.name),
      );
      b.style.setProperty('--paint', c.hex);
      wrap.append(b);
    });
    return { wrap, label };
  }

  // ---------------------------------------------------------------- lobby: room
  renderRoom(room: RoomSnapshot, me: string, joinedBanner = false) {
    const mine = room.players.find((p) => p.id === me);
    const key = JSON.stringify([room.code, room.map, room.laps, room.phase, room.players]);
    if (key === this.lastRoomKey && !joinedBanner) return;
    this.lastRoomKey = key;
    if (mine) this.color = mine.color;
    const L = this.lobby;
    L.innerHTML = '';
    const list = h('ul', { class: 'plist' });
    for (const p of room.players) {
      list.append(
        h('li', { class: p.id === me ? 'me' : '' },
          avatar(p.name, p.color),
          h('span', { class: 'nm' }, h('span', {}, p.name), p.host ? h('span', { class: 'chip host' }, 'host') : null, p.id === me ? h('span', { class: 'chip you' }, 'you') : null),
          h('span', { class: 'pcar' }, CARS[p.color]?.name ?? ''),
          p.ready
            ? h('span', { class: 'status ready' }, h('i', { class: 'tick' }, '✓'), 'Ready')
            : h('span', { class: 'status' }, h('i', { class: 'wait' }), p.racing ? 'Racing' : 'Not ready'),
        ),
      );
    }
    const open = room.max - room.players.length;
    if (open > 0) list.append(h('li', { class: 'empty' }, open === 1 ? '+ 1 open seat' : `+ ${open} open seats — share the code`));
    const taken = new Set(room.players.filter((p) => p.id !== me).map((p) => p.color));
    const cars = this.carPicker(taken, (c) => {
      this.color = c;
      safeSet('pr.color', String(c));
      this.A.color(c);
    });
    const ready = !!mine?.ready;
    const count = room.players.length;
    const waiting = room.players.filter((p) => !p.ready).map((p) => p.name);
    const note =
      ready && waiting.length
        ? `Waiting for <b>${waiting.slice(0, 3).map(escapeHtml).join(', ')}</b>${waiting.length > 3 ? '…' : ''}`
        : count === 1
          ? 'Share the code to race friends — or hit <b>Ready</b> to practise solo.'
          : 'The race starts as soon as everyone is ready.';
    appendAll(L,
      h('div', { class: 'tape' }),
      h('div', { class: 'head' },
        h('div', {}, h('span', { class: 'kicker' }, 'Race lobby'), h('h2', {}, this.map.name), h('div', { class: 'meta' }, `${lapsLabel(room.laps)} · ${this.map.km} km · ${count} ${count === 1 ? 'racer' : 'racers'} here`)),
        h('div', { class: 'code' }, h('span', { class: 'kicker' }, 'Race code'), h('span', { class: 'v', title: 'Copy invite link', onclick: () => this.A.invite() }, room.code)),
      ),
      mine?.host ? h('div', { class: 'field' }, h('span', { class: 'kicker' }, 'Island'), this.mapPicker(room.map, (id) => this.A.pickMap(id), true)) : null,
      mine?.host ? h('div', { class: 'field inline' }, h('span', { class: 'kicker' }, 'Laps'), this.lapPicker(room.laps, (n) => this.A.pickLaps(n))) : null,
      h('span', { class: 'kicker' }, `Players ${room.players.length}/${room.max}`),
      list,
      h('div', { class: 'field' }, h('span', { class: 'kicker' }, 'Your car · ', cars.label), cars.wrap),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', html: `${ICON.link} Invite friends`, onclick: () => this.A.invite() }),
        h('button', { class: `btn ${ready ? 'green' : 'primary'}`, onclick: () => this.A.ready(!ready) }, ready ? '✓ Ready' : 'Ready'),
        h('button', { class: 'btn ghost small full', onclick: () => this.A.leave() }, 'Leave race'),
      ),
      h('p', { class: 'note', html: note }),
    );
  }

  // ---------------------------------------------------------------- chat
  setChatHistory(list: ChatMsg[], me: string) {
    this.msgs.innerHTML = '';
    for (const m of list) this.addChat(m, me, true);
  }

  addChat(m: ChatMsg, me: string, quiet = false) {
    const time = new Date(m.t).toTimeString().slice(0, 5);
    const el = m.system
      ? h('div', { class: 'msg sys' }, m.text)
      : h('div', { class: 'msg' },
          avatar(m.name, m.color),
          h('div', {}, h('span', { class: 'who', style: { color: m.color === 6 ? '#8a8577' : hex(m.color) } }, m.name), h('span', { class: 'txt' }, m.text)),
          h('time', {}, time),
        );
    this.msgs.append(el);
    while (this.msgs.children.length > 40) this.msgs.firstChild!.remove();
    this.msgs.scrollTop = this.msgs.scrollHeight;
    if (!quiet && this.chat.classList.contains('collapsed') && m.id !== me) {
      this.unread++;
      const u = this.chat.querySelector('.unread')!;
      u.textContent = String(this.unread);
      u.classList.remove('hidden');
    }
  }

  private toggleChat() {
    this.chat.classList.toggle('collapsed');
    if (!this.chat.classList.contains('collapsed')) {
      this.unread = 0;
      this.chat.querySelector('.unread')!.classList.add('hidden');
      this.msgs.scrollTop = this.msgs.scrollHeight;
    }
  }

  setChatCollapsed(c: boolean) {
    if (this.chat.classList.contains('collapsed') !== c) this.toggleChat();
  }

  focusChat() {
    if (this.screen === 'menu') return;
    this.setChatCollapsed(false);
    this.chatInput.focus();
  }

  // ---------------------------------------------------------------- race HUD
  renderPlayers(rows: RankRow[]) {
    const pc = this.players.querySelector('.pc')!;
    pc.textContent = `(${rows.length}/8)`;
    const seen = new Set<string>();
    rows.forEach((r, i) => {
      seen.add(r.id);
      let el = this.prows.get(r.id);
      if (!el) {
        el = h('div', { class: 'prow' });
        el.style.transform = `translateY(${i * 34}px)`;
        this.prows.set(r.id, el);
        this.prank.append(el);
      }
      const key = `${r.name}|${r.color}|${r.place}|${r.finished}|${r.online}|${i === 0}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        el.className = `prow${r.isMe ? ' me' : ''}`;
        el.innerHTML = '';
        el.append(
          avatar(r.name, r.color),
          h('span', { class: 'nm' }, h('span', {}, r.name), r.place === 1 ? h('span', { class: 'crown' }, '👑') : null, r.finished ? h('span', { class: 'fin' }, '🏁') : null),
          h('span', { class: `dot${r.online ? ' on' : ''}`, title: 'Online' }),
          h('span', { class: 'pos' }, ordinal(r.place)),
        );
      }
      el.style.transform = `translateY(${i * 34}px)`;
    });
    for (const [id, el] of this.prows)
      if (!seen.has(id)) {
        el.remove();
        this.prows.delete(id);
      }
    this.prank.style.height = `${rows.length * 34}px`;
  }

  updateHud(d: { lap: number; place: number; count: number; speed: number; time: number; racers: { id: string; color: number; progress: number; isMe: boolean }[]; total: number }) {
    const lapB = this.lapEl.querySelector('b')!;
    const lapText = `${Math.min(this.laps, Math.max(1, d.lap))}/${this.laps}`;
    if (lapB.textContent !== lapText) lapB.textContent = lapText;
    if (d.place !== this.lastPlace && d.place > 0) {
      const up = this.lastPlace > 0 && d.place < this.lastPlace;
      this.posEl.innerHTML = `${d.place}<sup>${ordinal(d.place).slice(-2)}</sup><small>/${d.count}</small>`;
      if (this.lastPlace > 0) {
        this.posEl.classList.remove('bump', 'up');
        void this.posEl.offsetWidth;
        this.posEl.classList.add('bump');
        if (up) this.posEl.classList.add('up');
        setTimeout(() => this.posEl.classList.remove('up'), 900);
      }
      this.lastPlace = d.place;
    }
    const sp = String(Math.round(Math.abs(d.speed) * 4.2));
    if (this.speedEl.textContent !== sp) this.speedEl.textContent = sp;
    const tt = fmtTime(Math.max(0, d.time));
    if (this.timeEl.textContent !== tt) this.timeEl.textContent = tt;
    const seen = new Set<string>();
    for (const r of d.racers) {
      seen.add(r.id);
      let ic = this.icons.get(r.id);
      if (!ic) {
        ic = h('span', { class: `icon${r.isMe ? ' me' : ''}`, html: carIcon(hex(r.color)) });
        this.icons.set(r.id, ic);
        this.bar.append(ic);
      }
      const k = Math.max(0, Math.min(1, r.progress / d.total));
      ic.style.transform = `translateX(${(k * this.barW).toFixed(1)}px)`;
      if (r.isMe) this.fill.style.width = `${(k * 100).toFixed(2)}%`;
    }
    for (const [id, el] of this.icons)
      if (!seen.has(id)) {
        el.remove();
        this.icons.delete(id);
      }
  }

  resetHud() {
    this.lastPlace = 0;
    this.posEl.textContent = '—';
    for (const el of this.icons.values()) el.remove();
    this.icons.clear();
  }

  // ---------------------------------------------------------------- labels over cars
  updateLabels(list: { id: string; name: string; color: number; isMe: boolean; leader: boolean; sx: number; sy: number; visible: boolean; dim: boolean }[]) {
    const seen = new Set<string>();
    for (const l of list) {
      seen.add(l.id);
      let el = this.labelEls.get(l.id);
      if (!el) {
        el = h('div', { class: `label${l.isMe ? ' me' : ''}` });
        this.labelEls.set(l.id, el);
        this.labels.append(el);
      }
      const key = `${l.name}|${l.color}|${l.leader}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        el.innerHTML = '';
        el.append(l.leader ? h('span', { class: 'crown' }, '👑') : '', h('i', { style: { background: hex(l.color) } }), l.name);
      }
      el.style.display = l.visible ? '' : 'none';
      el.classList.toggle('dim', l.dim);
      el.style.transform = `translate3d(${l.sx.toFixed(1)}px, ${l.sy.toFixed(1)}px, 0) translate(-50%, calc(-100% - 6px))`;
    }
    for (const [id, el] of this.labelEls)
      if (!seen.has(id)) {
        el.remove();
        this.labelEls.delete(id);
      }
  }

  // ---------------------------------------------------------------- countdown / toasts / flags
  countdown(v: 'ready' | 3 | 2 | 1 | 'go' | null) {
    const key = String(v);
    if (key === this.cdKey) return;
    this.cdKey = key;
    if (this.cdCurrent) {
      const old = this.cdCurrent;
      old.classList.add('out');
      setTimeout(() => old.remove(), 380);
      this.cdCurrent = null;
    }
    if (v === null) return;
    if (v === 'ready') {
      this.cdCurrent = h('div', { class: 'getready' }, 'Get ready…');
    } else {
      this.cdCurrent = h('div', { class: `cd${v === 'go' ? ' go' : ''}` }, v === 'go' ? 'GO!' : String(v));
      if (v === 'go') this.confetti.burst(innerWidth / 2, innerHeight * 0.44, 110);
    }
    this.countdownEl.append(this.cdCurrent);
  }

  toast(text: string, kind: '' | 'big' | 'warn' | 'good' = '', ms = 2200) {
    const t = h('div', { class: `toast ${kind}` }, text);
    this.toasts.append(t);
    while (this.toasts.children.length > 3) this.toasts.firstChild!.remove();
    setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => t.remove(), 420);
    }, ms);
  }

  wrongWay(on: boolean) {
    this.wrong.classList.toggle('hidden', !on);
  }

  // ---------------------------------------------------------------- results
  showResults(rows: ResultRow[], me: string) {
    const R = this.results;
    R.innerHTML = '';
    const mine = rows.find((r) => r.id === me);
    const top = [rows[1], rows[0], rows[2]];
    const medals = ['🥈', '🥇', '🥉'];
    const podium = h('div', { class: 'podium' });
    top.forEach((r, i) => {
      if (!r) {
        podium.append(h('div'));
        return;
      }
      const cls = ['p2', 'p1', 'p3'][i];
      podium.append(
        h('div', { class: `pod ${cls}${r.id === me ? ' me' : ''}` },
          h('span', { class: 'medal' }, medals[i]),
          h('span', { class: 'nm' }, avatar(r.name, r.color), h('span', {}, r.name)),
          h('span', { class: 't' }, fmtTime(r.time)),
          h('div', { class: 'block' }, String(r.place)),
        ),
      );
    });
    const rest = h('ul', { class: 'rest' });
    rows.slice(3).forEach((r) =>
      rest.append(h('li', { class: r.id === me ? 'me' : '' }, h('span', { class: 'pl' }, ordinal(r.place)), avatar(r.name, r.color), h('span', {}, r.name), h('span', { class: 't' }, r.time === null ? 'DNF' : fmtTime(r.time)))),
    );
    appendAll(R,
      h('div', { class: 'tape' }),
      h('span', { class: 'kicker' }, `${this.map.name} · Results`),
      h('h2', {}, 'RACE COMPLETE!'),
      h('span', { html: SQUIGGLE }),
      podium,
      rows.length > 3 ? rest : null,
      mine
        ? h('div', { class: 'mytime' },
            h('div', {}, h('span', { class: 'kicker' }, 'Your time'), h('b', {}, fmtTime(mine.time))),
            h('div', { class: 'sm' }, h('span', { class: 'kicker' }, 'Position'), h('b', {}, `${ordinal(mine.place)} / ${rows.length}`)),
            h('div', { class: 'sm' }, h('span', { class: 'kicker' }, 'Best lap'), h('b', {}, fmtTime(mine.best))),
          )
        : null,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => this.A.raceAgain() }, 'Race again'),
        h('button', { class: 'btn', onclick: () => this.A.backToLobby() }, 'Back to lobby'),
        h('button', { class: 'btn', html: `${ICON.link} Invite`, onclick: () => this.A.invite() }),
      ),
    );
    R.classList.remove('hidden');
    this.reenter(R);
    this.confetti.burst(innerWidth / 2, innerHeight * 0.3, 140);
    this.confetti.rain(true);
  }

  // ---------------------------------------------------------------- touch controls
  buildTouch(bind: (el: HTMLElement, c: 'left' | 'right' | 'gas' | 'brake' | 'drift' | 'reset') => void) {
    const mk = (cls: string, html: string, c: 'left' | 'right' | 'gas' | 'brake' | 'drift' | 'reset', label: string) => {
      const b = h('button', { class: `tb ${cls}`, html, 'aria-label': label });
      bind(b, c);
      this.touch.append(b);
    };
    mk('left', ICON.left, 'left', 'Steer left');
    mk('right', ICON.right, 'right', 'Steer right');
    mk('gas', 'GO', 'gas', 'Accelerate');
    mk('brake', 'BRAKE', 'brake', 'Brake');
    mk('drift', 'DRIFT', 'drift', 'Drift');
    mk('reset', 'R', 'reset', 'Reset car');
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
function safeGet(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function safeSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}
function appendAll(el: HTMLElement, ...kids: Child[]) {
  for (const k of kids) if (k !== null && k !== undefined && k !== false) el.append(k);
}
