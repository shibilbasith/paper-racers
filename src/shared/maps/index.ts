import { COASTAL } from './coastal';
import { SUMMIT } from './summit';
import type { MapDef } from './types';

export type { MapDef } from './types';

export const MAPS: MapDef[] = [COASTAL, SUMMIT];
export const DEFAULT_MAP = COASTAL.id;

export function getMap(id: string | undefined | null): MapDef {
  return MAPS.find((m) => m.id === id) ?? COASTAL;
}
