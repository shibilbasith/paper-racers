/**
 * SUMMIT CLIFFS — a tall, rocky island: start on the southern shore, red arch
 * bridge, pit-stop loop, cliffside viaduct, waterfall lagoon, switchbacks up to
 * the observatory summit (with a tunnel), then down past the village and lighthouse.
 */
import { smax, smin, smoothstep } from '../math';
import { bumpFlat, mountain, sdCapsule, sdEllipse, sdSuperellipse, shore } from '../terrain';
import type { MapDef } from './types';

function coastSdf(x: number, z: number) {
  let d = sdSuperellipse(x - 2, z + 2, 106, 142, 2.5, 72);
  d += 3.6 * Math.sin(x * 0.07 + 0.4) * Math.cos(z * 0.06 - 0.9);
  d += 2.2 * Math.sin(x * 0.15 - z * 0.11 + 2.1);
  d += 1.2 * Math.sin(x * 0.27 + z * 0.23);
  // lighthouse headland (south-west) and south-east lobe
  d = smin(d, sdEllipse(x + 96, z - 66, 18, 14), 8);
  d = smin(d, sdEllipse(x - 66, z - 92, 30, 26), 8);
  // water: waterfall lagoon, southern inlet (red bridge), eastern cove (viaduct), western inlet (stone bridge)
  const lagoon = sdEllipse(x - 46, z + 12, 21, 14) + 1.2 * Math.sin(x * 0.3 + z * 0.25);
  const inlet = sdCapsule(x, z, 10, 170, 10, 98, 7);
  const cove = sdEllipse(x - 116, z + 6, 22, 24);
  const west = sdEllipse(x + 98, z - 30, 17, 10);
  const water = Math.min(lagoon, inlet, cove, west);
  return smax(d, -water, 4);
}

function beachWeight(x: number, z: number) {
  // sandy south-west shore between the lighthouse and the start
  const bx = Math.exp(-(((x + 38) / 40) ** 4));
  return bx * smoothstep(112, 132, z);
}

function naturalHeight(x: number, z: number) {
  // a tall rock block of an island with a low southern shore for the start
  let land = 11;
  land -= 8 * smoothstep(84, 110, z); // south lowland (start, beach)
  land += 3 * smoothstep(40, 70, x) * (1 - smoothstep(20, 50, z)); // east cliffs above the cove/lagoon
  land += bumpFlat(x, z, -72, -18, 20, 44, 2); // west plateau (village, farms)
  // the northern massif the switchbacks climb, topped by the observatory summit
  land += 15 * smoothstep(-42, -108, z);
  land += mountain(x, z, -8, -136, 62, 40, 0.95, 1.05);
  land += mountain(x, z, -2, -97, 17, 16, 1, 1); // rock spur the high road tunnels through
  land += mountain(x, z, 74, -130, 28, 16, 1, 1);
  land += bumpFlat(x, z, 60, 60, 10, 30, 1.5); // pit-stop terrace
  land += 0.3 * Math.sin(x * 0.1 + 0.5) * Math.sin(z * 0.12 - 0.8);
  return shore(coastSdf(x, z), land, beachWeight(x, z), 2.2);
}

export const SUMMIT: MapDef = {
  id: 'summit',
  name: 'Summit Cliffs',
  blurb: 'Cliff viaducts, a waterfall lagoon and a climb to the observatory.',
  km: 3.8,
  elevation: 220,
  world: { minX: -150, maxX: 150, minZ: -165, maxZ: 150 },
  center: { x: 0, z: -8 },
  peaks: [[-8, 66, -136], [74, 42, -130], [-2, 42, -97]],
  control: [
    // start / finish straight along the southern shore, heading east
    [-54, 111], [-36, 113], [-16, 113],
    // red arch bridge over the inlet, into the south-east lobe
    [10, 113], [34, 110], [58, 104], [78, 90],
    // pit-stop loop
    [82, 70], [68, 58], [50, 58], [40, 46], [46, 30], [66, 22],
    // cliffside viaduct over the eastern cove
    [86, 12], [95, -6], [92, -28],
    // switchbacks up the mountain's south-east face
    [76, -44], [54, -54], [32, -57], [18, -62], [15, -73], [28, -81], [50, -83], [64, -88], [70, -99], [60, -108], [40, -107],
    // high traverse with a short tunnel through the rock spur
    [12, -100], [-18, -98],
    // down the south-west face
    [-44, -92], [-66, -80], [-74, -62], [-70, -44],
    // west plateau: village & farmland
    [-66, -26], [-82, -8], [-86, 14],
    // western inlet bridge, lighthouse headland, back to the start
    [-84, 36], [-76, 56], [-73, 76], [-69, 94], [-63, 106],
  ],
  start: { x: -30, z: 113 },
  roadMin: 3,
  roadMax: 32,
  landBridges: true,
  coastSdf,
  beachWeight,
  naturalHeight,
};
