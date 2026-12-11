/**
 * Authoritative race room. Runs on the Node server, or in the browser as an
 * offline host — it only needs a `send` function and a clock.
 * Each player simulates their own car (client authority); the room runs the
 * lobby, countdown, finishes and results, and relays car states to everyone.
 */
import { getMap } from './maps';
import { rng } from './math';
import type { CarState } from './physics';
import {
  CARS, type C2S, toLaps, type ChatMsg, type PackedState, type Phase, type PlayerInfo,
  type ResultRow, type RoomSnapshot, type S2C, sanitizeName,
} from './protocol';
import { buildTrack, MAX_PLAYERS, type Track } from './track';

export interface RoomIO {
  send(to: string, msg: S2C): void;
  now(): number;
}

interface Member extends PlayerInfo {
  joinedAt: number;
}

interface RaceEntry {
  id: string;
  name: string;
  color: number;
  finished: boolean;
  time: number | null;
  best: number | null;
  progress: number;
}

export const COUNTDOWN_MS = 5600; // card exit + camera sweep + 3·2·1
const RESULTS_DELAY_MS = 2500; // let the last finisher enjoy the camera pull-back
const DNF_TIMEOUT_MS = 90000; // stragglers after the first finisher

export class Room {
  readonly code: string;
  map: string;
  laps: number;
  phase: Phase = 'lobby';
  members: Member[] = [];
  chat: ChatMsg[] = [];
  startAt = 0;
  private readonly io: RoomIO;
  private track: Track;
  private readonly latest = new Map<string, { t: number; s: PackedState }>();
  private race = new Map<string, RaceEntry>();
  private allDoneAt = 0;
  private firstFinishAt = 0;
  private cooldown = false; // after results: keep relaying cars cruising on autopilot
  private readonly chatTimes = new Map<string, number[]>();
  private readonly r = rng((Math.random() * 1e9) | 0);

  constructor(code: string, io: RoomIO, mapId?: string, laps?: number) {
    this.code = code;
    this.laps = toLaps(laps);
    this.io = io;
    const map = getMap(mapId);
    this.map = map.id;
    this.track = buildTrack(map);
  }

  get isEmpty() {
    return this.members.length === 0;
  }

  snapshot(): RoomSnapshot {
    return {
      code: this.code,
      map: this.map,
      phase: this.phase,
      players: this.members.map(({ joinedAt: _j, ...p }) => p),
      laps: this.laps,
      max: MAX_PLAYERS,
      startAt: this.startAt,
    };
  }

  private broadcast(msg: S2C) {
    for (const m of this.members) this.io.send(m.id, msg);
  }
  private broadcastRoom() {
    this.broadcast({ type: 'room', room: this.snapshot() });
  }
  private say(member: { id: string; name: string; color: number } | null, text: string) {
    const msg: ChatMsg = member
      ? { id: member.id, name: member.name, color: member.color, text, t: this.io.now() }
      : { id: '', name: '', color: 0, text, t: this.io.now(), system: true };
    this.chat.push(msg);
    if (this.chat.length > 40) this.chat.shift();
    this.broadcast({ type: 'chat', msg });
  }

  private freeColor(pref: number) {
    const used = new Set(this.members.map((m) => m.color));
    if (pref >= 0 && pref < CARS.length && !used.has(pref)) return pref;
    for (let i = 0; i < CARS.length; i++) if (!used.has(i)) return i;
    return 0;
  }
  private uniqueName(name: string) {
    const taken = new Set(this.members.map((m) => m.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) if (!taken.has(`${name}${i}`.toLowerCase())) return `${name}${i}`;
  }

  // ---------------------------------------------------------------- membership
  addPlayer(id: string, rawName: string, color: number): string | null {
    if (this.members.length >= MAX_PLAYERS) return `That race is full (${MAX_PLAYERS}/${MAX_PLAYERS}).`;
    const name = this.uniqueName(sanitizeName(rawName));
    const m: Member = {
      id, name, color: this.freeColor(color), ready: false,
      host: this.members.length === 0, racing: false, joinedAt: this.io.now(),
    };
    this.members.push(m);
    this.io.send(id, { type: 'joined', code: this.code, you: id, chat: this.chat.slice(-20) });
    this.broadcastRoom();
    this.say(null, `${name} joined the race`);
    return null;
  }

  removeMember(id: string, silent = false) {
    const idx = this.members.findIndex((m) => m.id === id);
    if (idx < 0) return;
    const [m] = this.members.splice(idx, 1);
    this.latest.delete(id);
    this.race.delete(id);
    this.chatTimes.delete(id);
    if (m.host) {
      const next = [...this.members].sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) next.host = true;
    }
    if (!silent) this.say(null, `${m.name} left`);
    if (this.phase !== 'lobby' && this.race.size === 0) this.endRace(false);
    this.broadcastRoom();
    this.maybeStart();
  }

  // ---------------------------------------------------------------- messages
  handle(id: string, msg: C2S) {
    const m = this.members.find((p) => p.id === id);
    if (!m) return;
    switch (msg.type) {
      case 'ready':
        if (this.phase !== 'lobby') return;
        m.ready = !!msg.ready;
        this.broadcastRoom();
        this.maybeStart();
        break;
      case 'color': {
        if (this.phase !== 'lobby') return;
        const c = msg.color | 0;
        if (c >= 0 && c < CARS.length && !this.members.some((p) => p.color === c)) {
          m.color = c;
          this.broadcastRoom();
        }
        break;
      }
      case 'map': {
        // the host picks the island while everyone is in the lobby
        if (!m.host || this.phase !== 'lobby') return;
        const map = getMap(msg.map);
        if (map.id === this.map) return;
        this.map = map.id;
        this.track = buildTrack(map);
        this.cooldown = false; // cars from the previous island stop cruising
        this.latest.clear();
        for (const p of this.members) p.ready = false;
        this.broadcastRoom();
        this.say(null, `${m.name} picked ${map.name}`);
        break;
      }
      case 'laps': {
        // the host sets the race length while everyone is in the lobby
        if (!m.host || this.phase !== 'lobby') return;
        const laps = toLaps(msg.laps);
        if (laps === this.laps) return;
        this.laps = laps;
        for (const p of this.members) p.ready = false;
        this.broadcastRoom();
        this.say(null, `${m.name} set the race to ${laps} ${laps === 1 ? 'lap' : 'laps'}`);
        break;
      }
      case 'chat': {
        const text = String(msg.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);
        // light flood control: at most 5 messages per 5 seconds
        const now = this.io.now();
        const recent = (this.chatTimes.get(id) ?? []).filter((t) => now - t < 5000);
        if (!text || recent.length >= 5) return;
        recent.push(now);
        this.chatTimes.set(id, recent);
        this.say(m, text);
        break;
      }
      case 'state': {
        if (!Array.isArray(msg.s) || msg.s.length < 10) return;
        this.latest.set(id, { t: +msg.t || this.io.now(), s: msg.s.map((v) => +v || 0) });
        const e = this.race.get(id);
        if (e && this.phase === 'racing') e.progress = msg.s[8];
        break;
      }
      case 'finish': {
        const e = this.race.get(id);
        if (!e || e.finished || this.phase !== 'racing') return;
        const minTime = (this.track.length * this.laps) / 60;
        this.finishEntry(e, Math.max(minTime, +msg.time || 0), +msg.best || null);
        break;
      }
      case 'ping':
        this.io.send(id, { type: 'pong', c: msg.c, s: this.io.now() });
        break;
    }
  }

  private maybeStart() {
    if (this.phase !== 'lobby' || this.members.length === 0) return;
    if (this.members.every((m) => m.ready)) this.startCountdown();
  }

  private startCountdown() {
    const now = this.io.now();
    this.phase = 'countdown';
    this.cooldown = false;
    this.startAt = now + COUNTDOWN_MS;
    this.allDoneAt = this.firstFinishAt = 0;
    this.latest.clear();
    this.race.clear();

    // shuffle grid order
    const order = [...this.members];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.r() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const grid: Record<string, number> = {};
    order.forEach((m, slot) => {
      grid[m.id] = slot;
      m.racing = true;
      this.race.set(m.id, { id: m.id, name: m.name, color: m.color, finished: false, time: null, best: null, progress: 0 });
    });
    this.broadcast({ type: 'countdown', startAt: this.startAt, grid });
    this.broadcastRoom();
  }

  private finishEntry(e: RaceEntry, time: number, best: number | null) {
    e.finished = true;
    e.time = time;
    e.best = best;
    if (!this.firstFinishAt) this.firstFinishAt = this.io.now();
    const place = [...this.race.values()].filter((x) => x.finished).length;
    this.broadcast({ type: 'finished', id: e.id, time, place });
  }

  private endRace(withResults: boolean) {
    if (withResults) {
      const rows: ResultRow[] = [...this.race.values()]
        .sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || b.progress - a.progress)
        .map((e, i) => ({ id: e.id, name: e.name, color: e.color, place: i + 1, time: e.time, best: e.best }));
      this.broadcast({ type: 'results', list: rows });
    }
    this.phase = 'lobby';
    this.cooldown = withResults;
    for (const m of this.members) {
      m.ready = false;
      m.racing = false;
    }
    this.broadcastRoom();
  }

  // ---------------------------------------------------------------- per tick (20 Hz)
  tick() {
    const now = this.io.now();
    if (this.phase === 'countdown' && now >= this.startAt) {
      this.phase = 'racing';
      this.broadcastRoom();
    }
    if (this.phase === 'racing') this.checkRaceEnd(now);
    if (this.phase !== 'lobby' || this.cooldown) this.sendStates(now);
  }

  private checkRaceEnd(now: number) {
    const entries = [...this.race.values()];
    if (!entries.length) return this.endRace(false);
    if (entries.every((e) => e.finished)) {
      if (!this.allDoneAt) this.allDoneAt = now;
      if (now - this.allDoneAt > RESULTS_DELAY_MS) return this.endRace(true);
    }
    if (this.firstFinishAt && now - this.firstFinishAt > DNF_TIMEOUT_MS) this.endRace(true);
  }

  private sendStates(now: number) {
    const list: [string, number, PackedState][] = [];
    for (const [id, st] of this.latest) list.push([id, st.t, st.s]);
    if (list.length) this.broadcast({ type: 'states', t: now, list });
  }
}

const r2 = (v: number) => Math.round(v * 100) / 100;
export function packCar(c: CarState, flags: number): PackedState {
  return [r2(c.x), r2(c.z), r2(c.y), Math.round(c.h * 1000) / 1000, r2(c.vx), r2(c.vz), r2(c.steer), r2(c.drift), r2(c.progress), flags];
}
