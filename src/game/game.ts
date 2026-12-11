/** Game controller: screens, race flow, networking glue, effects, HUD. */
import * as THREE from 'three';
import { connect, offlineNet, type Net } from '../net/net';
import { AIDriver } from '../shared/ai';
import { getMap } from '../shared/maps';
import { clamp, rng } from '../shared/math';
import { resetCar } from '../shared/physics';
import { CARS, type ChatMsg, DEFAULT_LAPS, normalizeCode, PF_BOOST, PF_DRIFT, PF_FINISHED, type ResultRow, type RoomSnapshot, type S2C } from '../shared/protocol';
import { packCar } from '../shared/room';
import { gridSlot, pointAt, projectOnTrack, type Track } from '../shared/track';
import { type RankRow, type Screen, UI, fmtTime, ordinal } from '../ui/ui';
import { renderCarThumbs } from '../world/carthumbs';
import type { World } from '../world/world';
import { CameraRig, type Focus } from './camera';
import { Input } from './input';
import { INTERP_DELAY, LocalDriver, RacerView } from './racers';

const SEND_INTERVAL = 0.05;
const DUST = new THREE.Color('#efe8da');
const GRASS_DUST = new THREE.Color('#d6cfa2');
const SPARK = new THREE.Color('#ffc861');
const PUFF = new THREE.Color('#ffffff');

export class Game {
  readonly rig: CameraRig;
  readonly input = new Input();
  readonly ui: UI;
  track: Track;
  private net!: Net;
  private loadingMap = '';
  private pendingRoom: RoomSnapshot | null = null;
  private screen: Screen = 'menu';
  private me = '';
  private room: RoomSnapshot | null = null;
  private racers = new Map<string, RacerView>();
  private local: RacerView | null = null;
  private startAt = 0;
  private grid: Record<string, number> = {};
  private finishes = new Map<string, { time: number; place: number }>();
  private lapsDone = 0;
  private lapStart = 0;
  private bestLap: number | null = null;
  private myFinish: number | null = null;
  private cpPassed: boolean[] = [];
  private sendT = 0;
  private wrongT = 0;
  private time = 0;
  private startLights = -1;
  private camPhase = 0;
  private lastRankKey = '';
  private frameTimes: number[] = [];
  private perfT = 0;
  private proj = new THREE.Vector3();
  private r = rng(4242);
  private inviteCode = '';
  private pinnedQuality = new URLSearchParams(location.search).get('quality') === 'high';

  constructor(readonly world: World, root: HTMLElement, net: Net) {
    this.track = world.track;
    this.rig = new CameraRig(world.camera, world.map);
    this.rig.setInsets(0.08, 0.06);
    this.ui = new UI(root, this.actions(), world.map, this.track);
    // studio shots of every car for the picker (off the critical path of the first frame)
    setTimeout(() => this.ui.setCarThumbs(renderCarThumbs()), 30);
    this.ui.buildTouch((el, c) => this.input.bindTouch(el, c));
    this.input.onReset = () => this.resetLocal();
    this.input.onChatFocus = () => this.ui.focusChat();
    this.attachNet(net);

    const code = normalizeCode(new URLSearchParams(location.search).get('room') ?? '');
    if (code) {
      this.inviteCode = code;
      this.ui.renderMenu(code);
      setTimeout(() => this.ui.toast(`You're invited to ${code} 🏁`, 'good', 3200), 800);
    }
    this.startDemo();
    addEventListener('resize', () => {
      world.resize();
      this.rig.fit();
    });
  }

  private attachNet(net: Net) {
    this.net = net;
    net.onMessage = (m) => this.onMessage(m);
    net.onDisconnect = () => {
      this.ui.toast('Lost the race server — switched to offline mode', 'warn', 4000);
      this.attachNet(offlineNet());
      this.leaveToMenu();
    };
    this.ui.setNet(net.online, net.rtt);
  }

  // ------------------------------------------------------------------ UI actions
  /** Race length: the room's setting, or the player's menu choice before joining one. */
  private get laps() {
    return this.room?.laps ?? DEFAULT_LAPS;
  }

  private actions() {
    return {
      create: (name: string, color: number) => this.net.send({ type: 'create', name, color, map: this.world.map.id, laps: this.ui.menuLaps }),
      join: (code: string, name: string, color: number) => {
        const c = normalizeCode(code);
        if (!c) {
          this.ui.renderMenu(code, 'Enter a race code like PAPER-42.');
          return;
        }
        if (this.net.online) {
          this.net.send({ type: 'join', code: c, name, color });
          return;
        }
        // offline: try reaching the race server again before giving up
        this.ui.toast('Connecting to the race server…', '', 1600);
        connect(5000).then((net) => {
          if (net.online) this.attachNet(net);
          net.send({ type: 'join', code: c, name, color });
        });
      },
      leave: () => this.net.send({ type: 'leave' }),
      ready: (on: boolean) => this.net.send({ type: 'ready', ready: on }),
      color: (c: number) => this.net.send({ type: 'color', color: c }),
      pickMap: (id: string) => {
        // in a room the host asks the server (everyone switches together); in the menu it's a preview
        if (this.room) this.net.send({ type: 'map', map: id });
        else {
          safeStore('pr.map', id);
          this.loadMap(id, () => this.startDemo());
        }
      },
      pickLaps: (n: number) => {
        // in a room the host sets it for everyone; in the menu it's the length of the race you'll create
        if (this.room) this.net.send({ type: 'laps', laps: n });
        else {
          safeStore('pr.laps', String(n));
          this.ui.menuLaps = n;
          this.ui.setLaps(n);
        }
      },
      chat: (text: string) => this.net.send({ type: 'chat', text }),
      invite: () => this.invite(),
      raceAgain: () => {
        this.setScreen('room');
        this.net.send({ type: 'ready', ready: true });
      },
      backToLobby: () => this.setScreen('room'),
    };
  }

  private async invite() {
    const code = this.room?.code;
    if (!code) return;
    const url = `${location.origin}${location.pathname}?room=${code}`;
    if (!this.net.online) {
      this.ui.toast('Offline mode — start the server (npm run dev) to race with friends', 'warn', 3600);
      return;
    }
    const text = `Race me on ${this.world.map.name} in Paper Racers! Code ${code}`;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'Paper Racers', text, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      this.ui.toast(`Invite link copied · ${code}`, 'good');
    } catch {
      this.ui.toast(`Share this code: ${code}`, 'good', 4000);
    }
  }

  private setScreen(s: Screen) {
    if (this.screen === s) return;
    this.screen = s;
    this.ui.setScreen(s);
    if (s === 'room' && this.room) this.ui.renderRoom(this.room, this.me, true);
    if (s === 'menu' || s === 'room' || s === 'results' || s === 'finished') this.rig.transition(0, s === 'finished' ? 3.2 : 2.6);
    // the finish pulls all the way back to reveal the whole track; menus sit a little closer
    this.rig.setOverviewZoom(s === 'finished' || s === 'results' ? 0.8 : 0.55);
    if (s === 'spectate') this.rig.transition(1, 2.4);
    this.input.enabled = s === 'racing';
    const small = innerWidth < 760 || innerHeight < 520;
    this.ui.setChatCollapsed(small && (s === 'racing' || s === 'countdown' || s === 'finished' || s === 'spectate'));
  }

  /**
   * Swap the island. Building takes a moment on the main thread, so let a
   * "loading" toast paint first, then rebuild world, camera framing and UI.
   */
  private loadMap(id: string, then?: () => void) {
    const map = getMap(id);
    if (map.id === this.world.map.id || this.loadingMap === map.id) {
      if (map.id === this.world.map.id) then?.();
      return;
    }
    this.loadingMap = map.id;
    this.ui.toast(`Loading ${map.name}…`, '', 1400);
    setTimeout(() => {
      this.clearRacers();
      this.world.load(map);
      this.track = this.world.track;
      this.rig.setMap(map);
      this.ui.setMap(map, this.track);
      this.ui.setThumbnail(this.world.snapshot());
      this.grid = {};
      this.loadingMap = '';
      if (this.screen === 'menu') this.ui.renderMenu(this.inviteCode);
      then?.();
    }, 60);
  }

  // ------------------------------------------------------------------ attract mode
  /** Unlabelled scenery cars circling the island behind the menu (not players). */
  private startDemo() {
    this.clearRacers();
    const L = this.track.length;
    const count = 6;
    for (let k = 0; k < count; k++) {
      const id = `demo-${k}`;
      const v = new RacerView(id, '', (k + 1) % 8, false, this.track);
      const p = pointAt(this.track, (k / count) * L + 20);
      v.driver = new LocalDriver(this.track, p.x + p.nx * (k % 2 ? 1.5 : -1.5), p.z + p.nz * (k % 2 ? 1.5 : -1.5), Math.atan2(p.tx, p.tz));
      v.driver.ai = new AIDriver({ skill: 0.86 + this.r() * 0.12, seed: k * 97 + 5 });
      v.driver.ai.speedMul = 0.82 + this.r() * 0.12;
      v.mode = 'local';
      this.addRacer(v);
    }
  }

  private addRacer(v: RacerView) {
    this.racers.set(v.id, v);
    this.world.scene.add(v.model.root);
  }

  private removeRacer(id: string) {
    const v = this.racers.get(id);
    if (!v) return;
    v.dispose(this.world.scene);
    this.racers.delete(id);
    if (v === this.local) this.local = null;
    for (let w = 0; w < 2; w++) this.world.skid.break(`${id}:${w}`);
  }

  private clearRacers() {
    for (const id of [...this.racers.keys()]) this.removeRacer(id);
  }

  private leaveToMenu() {
    this.room = null;
    this.me = '';
    this.finishes.clear();
    this.ui.resetHud();
    this.setScreen('menu');
    this.ui.renderMenu(this.inviteCode);
    this.startDemo();
  }

  // ------------------------------------------------------------------ network
  private onMessage(m: S2C) {
    switch (m.type) {
      case 'welcome':
        this.ui.setNet(this.net.online, this.net.rtt);
        break;
      case 'joined':
        this.me = m.you;
        this.clearRacers();
        this.finishes.clear();
        this.ui.setChatHistory(m.chat, this.me);
        this.setScreen('room');
        break;
      case 'left':
        this.leaveToMenu();
        break;
      case 'room':
        this.onRoom(m.room);
        break;
      case 'countdown':
        this.onCountdown(m.startAt, m.grid);
        break;
      case 'states':
        for (const [id, t, s] of m.list) {
          if (id === this.me) continue;
          const v = this.racers.get(id);
          if (v) v.pushSnap(t, s);
        }
        break;
      case 'finished': {
        this.finishes.set(m.id, { time: m.time, place: m.place });
        const v = this.racers.get(m.id);
        if (v && m.id !== this.me && (this.screen === 'racing' || this.screen === 'finished' || this.screen === 'spectate')) {
          this.ui.toast(`🏁 ${v.name} finished ${ordinal(m.place)} · ${fmtTime(m.time)}`, '', 2600);
        }
        break;
      }
      case 'results':
        this.onResults(m.list);
        break;
      case 'chat':
        this.ui.addChat(m.msg as ChatMsg, this.me);
        break;
      case 'error':
        if (this.screen === 'menu') this.ui.renderMenu(this.inviteCode, m.message);
        else this.ui.toast(m.message, 'warn', 3200);
        break;
      case 'pong':
        break;
    }
  }

  private onRoom(room: RoomSnapshot) {
    // a different island (joining, or the host switched): load it, then apply the latest snapshot
    if (room.map !== this.world.map.id) {
      this.pendingRoom = room;
      this.room = room;
      this.loadMap(room.map, () => {
        const latest = this.pendingRoom;
        this.pendingRoom = null;
        if (latest && this.room?.code === latest.code) this.onRoom(latest);
      });
      return;
    }
    const prev = this.room;
    this.room = room;
    this.inviteCode = '';
    this.ui.setLaps(room.laps);
    if (room.phase !== 'lobby' && room.startAt) this.startAt = room.startAt;
    if (prev?.code !== room.code) {
      const q = new URLSearchParams(location.search);
      q.set('room', room.code);
      history.replaceState(null, '', `${location.pathname}?${q}`);
    }
    // sync racer views with members
    const ids = new Set(room.players.map((p) => p.id));
    for (const id of [...this.racers.keys()]) if (!ids.has(id)) this.removeRacer(id);
    room.players.forEach((p, idx) => {
      let v = this.racers.get(p.id);
      if (v && v.color !== p.color) {
        this.removeRacer(p.id);
        v = undefined;
      }
      if (!v) {
        v = new RacerView(p.id, p.name, p.color, p.id === this.me, this.track);
        const slot = gridSlot(this.track, idx);
        v.park(slot.x, slot.z, slot.h);
        v.model.hop = 0;
        if (p.id === this.me) {
          v.driver = new LocalDriver(this.track, slot.x, slot.z, slot.h);
          this.local = v;
        }
        this.addRacer(v);
        v.dropIn(0.05 * idx);
      }
      v.name = p.name;
    });

    if (room.phase === 'lobby') {
      // re-park idle cars in join order (before the first race)
      room.players.forEach((p, idx) => {
        const v = this.racers.get(p.id);
        if (!v || v.placing || v.hasFreshSnaps || (v === this.local && v.mode === 'local')) return;
        const slot = gridSlot(this.track, idx);
        v.placeTo(slot.x, slot.z, slot.h, 0.04 * idx, 0.7);
      });
      // race ended without results (e.g. everyone else left); 'finished' waits for results
      if (this.screen === 'countdown' || this.screen === 'racing' || this.screen === 'spectate') this.setScreen('room');
    } else {
      const mine = room.players.find((p) => p.id === this.me);
      if (mine && !mine.racing && this.screen !== 'spectate' && this.screen !== 'results') this.setScreen('spectate');
    }
    if (this.screen === 'room') this.ui.renderRoom(room, this.me);
  }

  private onCountdown(startAt: number, grid: Record<string, number>) {
    this.startAt = startAt;
    this.grid = grid;
    this.finishes.clear();
    this.lapsDone = 0;
    this.lapStart = 0;
    this.bestLap = null;
    this.myFinish = null;
    this.cpPassed = this.track.checkpoints.map(() => false);
    this.track.checkpoints.forEach((_, i) => this.world.road.setCheckpointPassed(i, false));
    this.camPhase = 0;
    this.ui.resetHud();
    this.lastRankKey = '';
    let k = 0;
    for (const [id, slot] of Object.entries(grid)) {
      const v = this.racers.get(id);
      if (!v) continue;
      const g = gridSlot(this.track, slot);
      v.clearSnaps();
      v.finished = false;
      v.progress = 0;
      v.placeTo(g.x, g.z, g.h, 0.15 + k++ * 0.07, 1.0);
      if (v === this.local && v.driver) {
        v.driver.ai = null;
        v.driver.place(g.x, g.z, g.h);
      }
      for (let w = 0; w < 2; w++) this.world.skid.break(`${id}:${w}`);
    }
    if (this.local && grid[this.me] !== undefined) this.setScreen('countdown');
    else this.setScreen('spectate');
  }

  private onResults(list: ResultRow[]) {
    this.setScreen('results');
    this.ui.showResults(list, this.me);
    this.ui.countdown(null);
    // keep the local car cruising on autopilot while everyone looks at the results
    if (this.local?.driver && !this.local.driver.ai) this.enableAutopilot();
  }

  private enableAutopilot() {
    if (!this.local?.driver) return;
    this.local.driver.ai = new AIDriver({ skill: 0.9, seed: 7 });
    this.local.driver.ai.speedMul = 0.62;
  }

  // ------------------------------------------------------------------ race logic
  private resetLocal() {
    if (this.screen !== 'racing' || !this.local?.driver) return;
    resetCar(this.local.driver.car, this.track);
    this.local.driver.syncPrev();
    this.world.skid.break(`${this.me}:0`);
    this.world.skid.break(`${this.me}:1`);
    this.ui.toast('Car reset ↺', '', 1200);
  }

  private raceTime() {
    return (this.net.serverNow() - this.startAt) / 1000;
  }

  private updateRaceFlow(dt: number) {
    const now = this.net.serverNow();
    const t = now - this.startAt;
    if (this.screen === 'countdown' || this.screen === 'spectate' || (this.screen === 'racing' && t < 1200)) {
      // countdown overlay + start lights
      let cd: 'ready' | 3 | 2 | 1 | 'go' | null = null;
      if (t < -3000) cd = t > -4600 ? 'ready' : null;
      else if (t < -2000) cd = 3;
      else if (t < -1000) cd = 2;
      else if (t < 0) cd = 1;
      else if (t < 900) cd = 'go';
      if (this.screen !== 'spectate' || t > -3000) this.ui.countdown(cd);
      const stage = t < -3000 ? 0 : t < -2000 ? 1 : t < -1000 ? 2 : t < 0 ? 3 : t < 4000 ? 4 : 0;
      if (stage !== this.startLights) {
        this.startLights = stage;
        this.world.road.setStartLights(stage);
      }
      if (this.screen === 'countdown' && this.camPhase === 0 && t > -4700) {
        this.camPhase = 1;
        this.rig.transition(1, 2.6);
      }
      if (this.screen === 'countdown' && t >= 0) {
        this.setScreen('racing');
        // test hook: ?autopilot=1 lets the local car drive itself
        if (new URLSearchParams(location.search).has('autopilot') && this.local?.driver) {
          this.local.driver.ai = new AIDriver({ skill: 1, seed: 1 });
          this.local.driver.ai.speedMul = 1.02;
        }
      }
    } else if (this.startLights !== 0 && t > 4000) {
      this.startLights = 0;
      this.world.road.setStartLights(0);
      this.ui.countdown(null);
    }

    const me = this.local;
    if (this.screen !== 'racing' || !me?.driver) {
      this.ui.wrongWay(false);
      return;
    }
    const c = me.driver.car;
    const L = this.track.length;
    // laps
    const laps = Math.floor(c.progress / L);
    if (laps > this.lapsDone && c.progress > 0) {
      const rt = this.raceTime();
      const lapTime = rt - this.lapStart;
      this.lapStart = rt;
      this.lapsDone = laps;
      this.bestLap = this.bestLap === null ? lapTime : Math.min(this.bestLap, lapTime);
      if (laps >= this.laps) {
        const sp = Math.max(1, Math.hypot(c.vx, c.vz));
        const finish = Math.max(0, rt - (c.progress - this.laps * L) / sp);
        this.myFinish = finish;
        this.net.send({ type: 'finish', time: finish, best: this.bestLap });
        this.setScreen('finished');
        this.ui.countdown(null);
        this.ui.confetti.burst(innerWidth / 2, innerHeight * 0.35, 120);
        this.ui.toast(`🏁 FINISHED · ${fmtTime(finish)}`, 'big', 3500);
        this.enableAutopilot();
        return;
      }
      this.ui.toast(laps === this.laps - 1 ? `Final lap! · ${fmtTime(lapTime)}` : `Lap ${laps + 1}/${this.laps} · ${fmtTime(lapTime)}`, 'big', 2200);
      this.cpPassed.fill(false);
      this.track.checkpoints.forEach((_, i) => this.world.road.setCheckpointPassed(i, false));
    }
    // checkpoints within the current lap
    const lapPos = c.progress - Math.max(0, this.lapsDone) * L;
    this.track.checkpoints.forEach((ci, i) => {
      if (!this.cpPassed[i] && lapPos >= this.track.s[ci] && lapPos < this.track.s[ci] + 40) {
        this.cpPassed[i] = true;
        this.world.road.setCheckpointPassed(i, true);
        this.ui.toast(`✓ Checkpoint ${i + 1}/${this.track.checkpoints.length} · ${fmtTime(this.raceTime() - this.lapStart)}`, 'good', 1300);
      }
    });
    // wrong way
    const fwd = Math.sin(c.h) * this.track.tx[c.idx] + Math.cos(c.h) * this.track.tz[c.idx];
    const moving = Math.hypot(c.vx, c.vz) > 4;
    this.wrongT = fwd < -0.3 && moving ? this.wrongT + dt : Math.max(0, this.wrongT - dt * 2);
    this.ui.wrongWay(this.wrongT > 0.9);
  }

  /** Ordered race standings among racers in the current grid. */
  private standings() {
    const inRace = Object.keys(this.grid).length ? [...this.racers.values()].filter((v) => this.grid[v.id] !== undefined) : [...this.racers.values()];
    const L = this.track.length;
    return inRace
      .map((v) => {
        const fin = this.finishes.get(v.id);
        const progress = v === this.local && v.driver ? v.driver.car.progress : v.progress;
        return { v, fin, progress: fin ? this.laps * L + 1000 - fin.place : progress };
      })
      .sort((a, b) => b.progress - a.progress);
  }

  // ------------------------------------------------------------------ frame
  update(dt: number) {
    this.time += dt;
    const renderTime = this.net.serverNow() - INTERP_DELAY;
    const inputState = this.input.read();

    // resolve view modes (members watching a race they're not in stay hidden)
    const raceOn = this.room !== null && this.room.phase !== 'lobby';
    for (const v of this.racers.values()) {
      v.visible = !(raceOn && this.grid[v.id] === undefined);
      if (v.placing) continue;
      if (v.id.startsWith('demo-')) v.mode = 'local';
      else if (v === this.local) {
        const driving = this.screen === 'countdown' || this.screen === 'racing' || this.screen === 'finished' || !!v.driver?.ai;
        if (driving) v.mode = 'local';
      } else if (v.hasFreshSnaps) v.mode = 'remote';
      else if (v.mode === 'remote') v.park(v.x, v.z, v.h);
    }

    // simulate locally-driven cars
    const obstacles = [...this.racers.values()].filter((v) => v.visible && !v.placing).map((v) => ({ id: v.id, x: v.x, z: v.z, vx: v.vx, vz: v.vz }));
    const alphas = new Map<string, number>();
    for (const v of this.racers.values()) {
      if (v.mode !== 'local' || !v.driver || v.placing) continue;
      const others = obstacles.filter((o) => o.id !== v.id);
      const isMe = v === this.local;
      const canDrive = isMe && this.screen === 'racing' && this.net.serverNow() >= this.startAt;
      const frozen = isMe && this.screen === 'countdown';
      if (frozen) {
        alphas.set(v.id, 1);
        continue;
      }
      alphas.set(v.id, v.driver.step(dt, canDrive ? inputState : null, others));
    }

    for (const v of this.racers.values()) {
      v.update(dt, renderTime, alphas.get(v.id) ?? 1);
      v.apply(dt);
    }

    this.updateRaceFlow(dt);
    this.effects(dt);
    this.camera(dt);
    this.hud();
    this.send(dt);
    this.perf(dt);
    if (Math.floor(this.time * 2) !== Math.floor((this.time - dt) * 2)) this.ui.setNet(this.net.online, this.net.rtt);
  }

  private effects(dt: number) {
    const W = this.world;
    for (const v of this.racers.values()) {
      if (v.placing) continue;
      const sp = Math.abs(v.speed);
      const p = projectOnTrack(this.track, v.x, v.z, v.trackIdx, v.trackIdx < 0 ? 0 : 16);
      if (v.trackIdx < 0) v.trackIdx = p.idx;
      const offroad = Math.abs(p.lat) > this.track.hw + 0.4;
      const localCar = v.mode === 'local' && v.driver ? v.driver.car : null;
      const hardBrake = !!localCar && v === this.local && this.input.state.brake > 0 && v.speed > 14;
      const skidding = sp > 7 && (v.drift > 0.35 || hardBrake);
      const fx = Math.sin(v.h), fz = Math.cos(v.h), rx = -fz, rz = fx;
      for (let w = 0; w < 2; w++) {
        const s = w ? 1 : -1;
        const wx = v.x + rx * s * 1.02 - fx * 1.45, wz = v.z + rz * s * 1.02 - fz * 1.45;
        const key = `${v.id}:${w}`;
        if (skidding && !offroad) W.skid.add(key, wx, v.y, wz, rx, rz, this.time, clamp(v.drift + (hardBrake ? 0.5 : 0), 0.3, 1));
        else W.skid.break(key);
        if ((skidding || (offroad && sp > 5)) && this.r() < dt * (offroad ? 26 : 30)) {
          const col = offroad ? GRASS_DUST : DUST;
          W.particles.emit(wx, v.y + 0.3, wz, -v.vx * 0.12 + (this.r() - 0.5) * 2, 0.8 + this.r(), -v.vz * 0.12 + (this.r() - 0.5) * 2, 0.9 + this.r() * 0.5, 1.2 + this.r() * 0.6, col, 2.2);
        }
      }
      if (v.boost && this.r() < dt * 40) {
        W.particles.emit(v.x - fx * 2.5, v.y + 0.55, v.z - fz * 2.5, -fx * 4 + (this.r() - 0.5) * 2, 0.6, -fz * 4 + (this.r() - 0.5) * 2, 0.45, 0.55, SPARK, 0.4);
      }
      if (localCar && localCar.wallHit > 5) {
        for (let k = 0; k < 6; k++) W.particles.emit(v.x + fx * 1.8, v.y + 0.8, v.z + fz * 1.8, (this.r() - 0.5) * 6, 1 + this.r() * 2, (this.r() - 0.5) * 6, 0.6, 0.9, PUFF, 1.4);
        localCar.wallHit = 0;
      }
      if (v === this.local && localCar && localCar.lastBoost > 0) {
        this.ui.toast(localCar.lastBoost > 1 ? '🔥 Super boost!' : '⚡ Boost!', 'good', 900);
        localCar.lastBoost = 0;
      }
    }
  }

  private camera(dt: number) {
    let target: RacerView | null = null;
    if (this.screen === 'countdown' || this.screen === 'racing') target = this.local;
    else if (this.screen === 'spectate') target = this.standings()[0]?.v ?? null;
    let focus: Focus | null = null;
    if (target) {
      const c = target === this.local && target.driver ? target.driver.car : null;
      focus = {
        x: target.x, y: target.y, z: target.z, vx: target.vx, vz: target.vz,
        drift: target.drift, driftDir: c ? c.driftDir : Math.sign(target.steer), speed: Math.abs(target.speed),
      };
    }
    this.rig.update(dt, focus);
    // soft atmospheric perspective relative to how far out the camera is
    const fog = this.world.scene.fog as THREE.Fog;
    fog.near = this.rig.distance * 1.25;
    fog.far = this.rig.distance * 3.6;

    // tilt-shift: keep a sharp band on the followed car, blur the far/near edges
    const post = this.world.post;
    if (post) {
      const following = !!target && this.rig.following;
      let fy = 0.5;
      if (following && target) {
        this.proj.set(target.x, target.y + 1, target.z).project(this.world.camera);
        fy = clamp(this.proj.y * 0.5 + 0.5, 0.25, 0.75);
      }
      const k = 1 - Math.exp(-4 * dt);
      post.focus += (fy - post.focus) * k;
      post.band += ((following ? 0.09 : 0.16) - post.band) * k;
      post.amount += ((following ? 1.9 : 1.6) - post.amount) * k;
    }
  }

  private hud() {
    const cam = this.world.camera;
    const w = innerWidth, h = innerHeight;
    const standing = this.standings();
    const racing = this.screen === 'countdown' || this.screen === 'racing' || this.screen === 'finished' || this.screen === 'spectate';
    const leader = racing && standing.length > 1 ? standing[0].v.id : '';
    // labels
    const labels = [...this.racers.values()].filter((v) => !v.id.startsWith('demo-')).map((v) => {
      this.proj.set(v.x, v.y + 3.3 + v.model.hop, v.z).project(cam);
      return {
        id: v.id, name: v.name, color: v.color, isMe: v === this.local, leader: v.id === leader,
        sx: (this.proj.x * 0.5 + 0.5) * w, sy: (-this.proj.y * 0.5 + 0.5) * h,
        visible: this.proj.z < 1 && this.proj.z > -1, dim: this.screen === 'results',
      };
    });
    // declutter: stack labels that would overlap (front-most cars keep their spot)
    const placed: { x: number; y: number; w: number }[] = [];
    labels.sort((a, b) => (a.isMe ? -1 : b.isMe ? 1 : b.sy - a.sy));
    for (const l of labels) {
      const w = 22 + l.name.length * 7.4;
      for (let guard = 0; guard < 8; guard++) {
        const hit = placed.find((p) => Math.abs(p.x - l.sx) < (p.w + w) / 2 + 2 && Math.abs(p.y - l.sy) < 21);
        if (!hit) break;
        l.sy = hit.y - 22;
      }
      placed.push({ x: l.sx, y: l.sy, w });
    }
    this.ui.updateLabels(labels);
    if (!racing) return;
    const L = this.track.length;
    const rows: RankRow[] = standing.map((s, i) => ({
      id: s.v.id, name: s.v.name, color: s.v.color, isMe: s.v === this.local,
      place: i + 1, finished: !!s.fin, online: true,
    }));
    const key = rows.map((r) => `${r.id}${r.place}${r.finished}`).join();
    if (key !== this.lastRankKey) {
      this.lastRankKey = key;
      this.ui.renderPlayers(rows);
    }
    const mine = standing.findIndex((s) => s.v === this.local);
    const me = this.local;
    const myProgress = me?.driver ? me.driver.car.progress : 0;
    const t = this.myFinish ?? (this.net.serverNow() - this.startAt) / 1000;
    this.ui.updateHud({
      lap: Math.floor(Math.max(0, myProgress) / L) + 1,
      place: mine >= 0 ? mine + 1 : 0,
      count: standing.length,
      speed: me ? me.speed : 0,
      time: this.screen === 'spectate' ? Math.max(0, t) : t,
      total: this.laps * L,
      racers: standing.map((s) => ({ id: s.v.id, color: s.v.color, progress: Math.max(0, s.fin ? this.laps * L : s.progress), isMe: s.v === this.local })),
    });
    this.ui.minimap.update(standing.map((s) => ({ id: s.v.id, x: s.v.x, z: s.v.z, color: CARS[s.v.color]?.hex ?? '#e8544a', isMe: s.v === this.local })));
  }

  private send(dt: number) {
    const me = this.local;
    if (!this.room || !me?.driver || me.mode !== 'local') return;
    this.sendT += dt;
    if (this.sendT < SEND_INTERVAL) return;
    this.sendT = 0;
    const c = me.driver.car;
    const flags = (c.drifting ? PF_DRIFT : 0) | (c.boost > 0 ? PF_BOOST : 0) | (this.myFinish !== null ? PF_FINISHED : 0);
    this.net.send({ type: 'state', t: this.net.serverNow(), s: packCar(c, flags) });
  }

  /**
   * Adaptive quality: if frames are consistently slow, drop the tilt-shift pass
   * first, then the pixel ratio. `?quality=high` pins the current quality.
   */
  private perf(dt: number) {
    if (this.pinnedQuality) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length > 90) this.frameTimes.shift();
    this.perfT += dt;
    if (this.perfT < 3) return;
    this.perfT = 0;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    if (avg <= 1 / 40) return;
    const post = this.world.post;
    const pr = this.world.quality.pixelRatio;
    if (post?.enabled) post.enabled = false;
    else if (pr > 1) this.world.setPixelRatio(Math.max(1, pr - 0.25));
  }
}

function safeStore(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}
