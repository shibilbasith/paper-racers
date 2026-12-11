/** Per-map scenery layout (world units). Anything left out simply isn't built. */

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
export interface Pt {
  x: number;
  z: number;
}

export interface Decor {
  pitStop?: Pt & { ry: number };
  cities: Rect[];
  apartments: [number, number, number][]; // x, z, floors
  villages: Rect[];
  farm?: Pt & { ry: number };
  fields?: Rect; // striped farmland paint
  sports?: Pt;
  park?: Pt & { r: number };
  construction?: Pt & { rx: number; rz: number };
  turbines: Pt[];
  lighthouse?: Pt;
  radioTower?: Pt;
  windmill?: Pt;
  beach?: Rect; // umbrellas & huts
  lifeguard?: Pt;
  piers: (Pt & { len: number; ry: number; width?: number; hut?: boolean })[];
  moored: [number, number, number][];
  serviceRoad?: [number, number][];
  domes: (Pt & { r: number })[]; // observatories
  waterfalls: (Pt & { ry: number; width: number })[];
  boats: { cx: number; cz: number; rx: number; rz: number; speed: number; sail: string; stripe: string }[];
  motorboat: { z: number; amp: number };
  town: Rect; // sparse trees
  noTrees: Rect[]; // beaches etc.
  pineHeight: number; // pines above this ground height
  pineZones: Rect[];
  cliff?: { a: string; b: string; rock: string }; // cliff/rock paint
}

const COASTAL: Decor = {
  pitStop: { x: -8, z: 34, ry: 0 },
  cities: [
    { x0: -58, x1: -24, z0: 14, z1: 34 },
    { x0: 20, x1: 50, z0: 12, z1: 42 },
  ],
  apartments: [[68, 18, 4], [78, 22, 3], [60, 26, 5], [86, 30, 2], [70, 32, 3]],
  villages: [{ x0: -104, x1: -66, z0: 19, z1: 37 }],
  farm: { x: 104, z: -50, ry: 0.4 },
  fields: { x0: 70, x1: 114, z0: -78, z1: -53 },
  sports: { x: 25, z: -19 },
  park: { x: 6, z: 22, r: 9 },
  construction: { x: 27, z: -65, rx: 17, rz: 8.5 },
  turbines: [
    { x: 78, z: -64 },
    { x: 92, z: -73 },
    { x: 107, z: -64 },
    { x: 14, z: -79 },
    { x: 118, z: -40 },
  ],
  lighthouse: { x: 123, z: 41 },
  radioTower: { x: -18, z: -29 },
  windmill: { x: -116, z: 63 },
  beach: { x0: -4, x1: 92, z0: 66, z1: 82 },
  lifeguard: { x: 58, z: 74 },
  piers: [
    { x: 40, z: 71, len: 22, ry: 0.05, width: 3, hut: true },
    { x: -46, z: 70, len: 16, ry: -0.2, width: 2.6 },
    { x: -34, z: 72, len: 12, ry: 0.15, width: 2.4 },
    { x: 62, z: 3, len: 9, ry: Math.PI + 0.1, width: 2.4 },
  ],
  moored: [[-42, 80, 0.1], [-39.5, 75, -0.1], [-38, 82, 0.2], [65.2, -3, 0.1]],
  serviceRoad: [
    [-56, 30], [-30, 33], [-18, 26], [-4, 26], [12, 36], [34, 44], [58, 40], [80, 32], [88, 18],
    [80, 8], [56, 9], [30, 6], [10, 8], [-10, 10], [-34, 10], [-54, 16],
  ],
  domes: [],
  waterfalls: [],
  boats: [
    { cx: 40, cz: 98, rx: 22, rz: 5, speed: 0.05, sail: '#ffffff', stripe: '#3f86e0' },
    { cx: -70, cz: 96, rx: 26, rz: 8, speed: -0.04, sail: '#f4c236', stripe: '#e8544a' },
    { cx: 142, cz: 20, rx: 6, rz: 26, speed: 0.045, sail: '#ffffff', stripe: '#58b86a' },
    { cx: 66, cz: -12, rx: 11, rz: 6.5, speed: 0.07, sail: '#f39a8c', stripe: '#3f86e0' },
    { cx: -142, cz: -10, rx: 6, rz: 28, speed: -0.035, sail: '#ffffff', stripe: '#9a6fe0' },
  ],
  motorboat: { z: 100, amp: 110 },
  town: { x0: -60, x1: 92, z0: -2, z1: 46 },
  noTrees: [{ x0: -8, x1: 95, z0: 60, z1: 90 }],
  pineHeight: 9,
  pineZones: [{ x0: -130, x1: -60, z0: -90, z1: -10 }],
};

const SUMMIT: Decor = {
  pitStop: { x: 62, z: 42, ry: -0.35 },
  cities: [{ x0: -34, x1: 14, z0: 44, z1: 76 }],
  apartments: [[-8, 88, 3], [8, 86, 2]],
  villages: [
    { x0: -56, x1: -32, z0: -18, z1: 16 },
    { x0: -54, x1: -34, z0: 60, z1: 96 },
  ],
  farm: { x: -8, z: -46, ry: 0.3 },
  fields: { x0: -26, x1: 8, z0: -36, z1: -6 },
  park: { x: -10, z: 30, r: 8 },
  turbines: [
    { x: 96, z: -56 },
    { x: 100, z: -80 },
  ],
  lighthouse: { x: -104, z: 70 },
  windmill: { x: -36, z: -34 },
  beach: { x0: -60, x1: -14, z0: 124, z1: 136 },
  piers: [
    { x: -30, z: 132, len: 16, ry: 0.05, width: 3, hut: true },
    { x: 34, z: 2, len: 8, ry: Math.PI, width: 2.4 },
    { x: -96, z: 40, len: 10, ry: -0.6, width: 2.4 },
  ],
  moored: [[-25, 142, 0.1], [-35, 144, -0.15], [38, -4, 0.2]],
  serviceRoad: [[-40, 42], [-10, 38], [14, 46], [18, 66], [4, 84], [-26, 86], [-44, 70]],
  domes: [
    { x: -8, z: -134, r: 5 },
    { x: 74, z: -128, r: 3.6 },
  ],
  waterfalls: [{ x: 46, z: -34, ry: 0, width: 9 }],
  boats: [
    { cx: 46, cz: -12, rx: 9, rz: 5, speed: 0.08, sail: '#ffffff', stripe: '#3f86e0' },
    { cx: 20, cz: 138, rx: 26, rz: 5, speed: 0.04, sail: '#ffffff', stripe: '#e8544a' },
    { cx: 132, cz: 40, rx: 6, rz: 30, speed: -0.04, sail: '#f4c236', stripe: '#3f86e0' },
    { cx: -134, cz: 0, rx: 6, rz: 34, speed: 0.035, sail: '#ffffff', stripe: '#58b86a' },
  ],
  motorboat: { z: 142, amp: 90 },
  town: { x0: -44, x1: 24, z0: 34, z1: 96 },
  noTrees: [{ x0: -80, x1: 0, z0: 118, z1: 145 }],
  pineHeight: 17,
  pineZones: [],
  cliff: { a: '#c9c3b6', b: '#b3aea3', rock: '#a9a8a4' },
};

const DECOR: Record<string, Decor> = { coastal: COASTAL, summit: SUMMIT };

export function getDecor(mapId: string): Decor {
  return DECOR[mapId] ?? COASTAL;
}
