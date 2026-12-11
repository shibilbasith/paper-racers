/** Wire protocol shared by client, server and the in-browser local host. */

export type CarKind = 'spider' | 'formula' | 'supercar' | 'classic' | 'hotrod' | 'rally' | 'muscle' | 'bubble';

/** The eight cars on the grid — each model has its own paint, so a car doubles as a player's colour. */
export const CARS: readonly { kind: CarKind; name: string; paint: string; hex: string }[] = [
  { kind: 'spider', name: 'Spider', paint: 'Red', hex: '#e8544a' },
  { kind: 'formula', name: 'Formula', paint: 'Blue', hex: '#3f86e0' },
  { kind: 'supercar', name: 'Supercar', paint: 'Yellow', hex: '#f4c236' },
  { kind: 'classic', name: 'Classic', paint: 'Green', hex: '#58b86a' },
  { kind: 'hotrod', name: 'Hot Rod', paint: 'Purple', hex: '#9a6fe0' },
  { kind: 'rally', name: 'Rally', paint: 'Orange', hex: '#f28c38' },
  { kind: 'muscle', name: 'Muscle', paint: 'White', hex: '#f3efe6' },
  { kind: 'bubble', name: 'Bubble', paint: 'Cyan', hex: '#3cc4d2' },
];

/** Race length the host can pick in the lobby. */
export const LAP_CHOICES = [1, 2, 3] as const;
export const DEFAULT_LAPS = 3;
export const toLaps = (n: unknown) => ((LAP_CHOICES as readonly number[]).includes(Number(n)) ? Number(n) : DEFAULT_LAPS);

export type Phase = 'lobby' | 'countdown' | 'racing';

export interface PlayerInfo {
  id: string;
  name: string;
  color: number; // car index into CARS (model + paint)
  ready: boolean;
  host: boolean;
  racing: boolean; // part of the current race (false = spectating)
}

export interface RoomSnapshot {
  code: string;
  map: string; // map id (see shared/maps)
  phase: Phase;
  players: PlayerInfo[];
  laps: number;
  max: number;
  startAt: number; // server ms when GO happens (countdown / racing)
}

export interface ChatMsg {
  id: string; // player id ('' for system)
  name: string;
  color: number;
  text: string;
  t: number; // server ms
  system?: boolean;
}

/** Packed car state: [x, z, y, h, vx, vz, steer, drift, progress, flags] */
export type PackedState = number[];
export const PF_DRIFT = 1;
export const PF_BOOST = 2;
export const PF_FINISHED = 4;

export interface ResultRow {
  id: string;
  name: string;
  color: number;
  place: number;
  time: number | null; // seconds, null = DNF
  best: number | null;
}

export type C2S =
  | { type: 'create'; name: string; color: number; map: string; laps?: number }
  | { type: 'join'; code: string; name: string; color: number }
  | { type: 'leave' }
  | { type: 'ready'; ready: boolean }
  | { type: 'color'; color: number }
  | { type: 'map'; map: string }
  | { type: 'laps'; laps: number }
  | { type: 'chat'; text: string }
  | { type: 'state'; t: number; s: PackedState }
  | { type: 'finish'; time: number; best: number }
  | { type: 'ping'; c: number };

export type S2C =
  | { type: 'welcome'; id: string; serverTime: number }
  | { type: 'joined'; code: string; you: string; chat: ChatMsg[] }
  | { type: 'left' }
  | { type: 'room'; room: RoomSnapshot }
  | { type: 'chat'; msg: ChatMsg }
  | { type: 'countdown'; startAt: number; grid: Record<string, number> }
  | { type: 'states'; t: number; list: [string, number, PackedState][] } // [id, sampleTime, state]
  | { type: 'finished'; id: string; time: number; place: number }
  | { type: 'results'; list: ResultRow[] }
  | { type: 'error'; message: string }
  | { type: 'pong'; c: number; s: number };

export function normalizeCode(input: string) {
  const digits = input.toUpperCase().replace(/[^0-9]/g, '');
  return digits ? `PAPER-${digits}` : '';
}

export function sanitizeName(name: string) {
  const clean = (name ?? '').replace(/[^\p{L}\p{N}_\-. ]/gu, '').trim().slice(0, 14);
  return clean || 'racer';
}
