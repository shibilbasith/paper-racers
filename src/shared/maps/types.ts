import type { Bounds } from '../terrain';

/** Everything the simulation needs to know about a map (shared client/server). */
export interface MapDef {
  id: string;
  name: string;
  blurb: string;
  km: number; // shown on cards
  elevation: number; // metres, shown on cards
  world: Bounds; // terrain grid extent
  center: { x: number; z: number };
  /** Tall points (x, y, z) the overview camera should keep in frame. */
  peaks: [number, number, number][];
  /** Track control points in race direction; heights come from the terrain. */
  control: [number, number][];
  start: { x: number; z: number };
  roadMin: number; // lowest road height (keeps roads above beaches)
  roadMax: number; // highest road height (higher ground is tunnelled/cut)
  /** Allow pillared bridges over deep land dips too (not just water). */
  landBridges?: boolean;
  coastSdf(x: number, z: number): number; // > 0 water, < 0 land
  beachWeight(x: number, z: number): number; // 0..1 sandy
  naturalHeight(x: number, z: number): number;
}
