import { AIDriver } from '../src/shared/ai';
import { createCar, forwardSpeed, PHYS_DT, stepCar } from '../src/shared/physics';
import { MAPS } from '../src/shared/maps';
import { buildTrack, gridSlot } from '../src/shared/track';

for (const map of MAPS) {
const tr = buildTrack(map);
console.log(`--- ${map.name}`);
// 1) CPU lap times at several skills
for (const skill of [0.86, 0.92, 0.98, 1]) {
  const g = gridSlot(tr, 0);
  const car = createCar(tr, g.x, g.z, g.h);
  const ai = new AIDriver({ skill, seed: 3 });
  let t = 0, walls = 0, lastLap = 0; const laps: number[] = [];
  while (laps.length < 3 && t < 400) {
    const inp = ai.update(car, tr, PHYS_DT);
    stepCar(car, inp, tr, PHYS_DT);
    if (car.wallHit > 3) walls++;
    t += PHYS_DT;
    const l = Math.floor(car.progress / tr.length);
    if (l > laps.length && car.progress > 0) { laps.push(+(t - lastLap).toFixed(2)); lastLap = t; }
  }
  console.log(`skill ${skill}: laps ${laps.join(' / ')}  total ${t.toFixed(1)}s  wall hits ${walls}`);
}
// 2) scripted drift: full throttle, then steer right + drift
{
  const g = gridSlot(tr, 0);
  const car = createCar(tr, g.x, g.z, g.h);
  const inp = { throttle: 1, brake: 0, steer: 0, drift: false };
  for (let i = 0; i < 100; i++) stepCar(car, inp, tr); // ~1.7s: still on the start straight
  const v0 = forwardSpeed(car);
  inp.steer = 1; inp.drift = true;
  let maxSlip = 0;
  for (let i = 0; i < 70; i++) {
    stepCar(car, inp, tr);
    const vh = Math.atan2(car.vx, car.vz);
    let slip = Math.abs(((vh - car.h + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    maxSlip = Math.max(maxSlip, slip);
  }
  const wasDrifting = car.drifting, dt = car.driftTime;
  inp.drift = false; inp.steer = 0;
  stepCar(car, inp, tr);
  console.log(`drift: speed before ${v0.toFixed(1)} u/s, drifting=${wasDrifting}, driftTime ${dt.toFixed(2)}s, max slip ${(maxSlip * 57.3).toFixed(0)}°, boost after release ${car.boost.toFixed(2)}s`);
}
}
