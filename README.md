# Paper Racers

*Small Cars. Big Friends. Real Fun.*

**▶ Play it live:** [paper-racers.onrender.com](https://paper-racers.onrender.com/)

A multiplayer miniature racing game that runs in the browser. Each track sits on a stylised 3D island built like a model on a tile, and the camera stays high above it so you can see the course while you drive. Up to 8 friends race together in a room.

**Islands:** *Coastal Run* (beach straights, a lagoon bridge, mountain switchbacks) and *Summit Cliffs* (tall grey cliffs, a waterfall lagoon, a climb to the observatory with a tunnel). Pick one in the menu before creating a race; the host can switch islands in the lobby, and everyone in the room follows.

**Cars:** eight toy models, each in its own colour: *Spider* (red), *Formula* (blue), *Supercar* (yellow), *Classic* (green), *Hot Rod* (purple), *Rally* (orange), *Muscle* (white) and *Bubble* (cyan). Each car can be taken by only one player per room. The cars differ only in looks: they all drive the same.

## Run it

```bash
npm install
npm run dev        # race server (ws :8787) + Vite client (http://localhost:5173)
```

For a production-style run (one port, serves the built client and the WebSocket):

```bash
npm run build
npm start          # http://localhost:8787   (PORT=xxxx to change)
```

If the client can't reach a race server (for example, the build is on a static host), it falls back to an **offline mode**. The same room logic then runs in the browser, so you can still practise solo.

### Playing with friends

1. Enter a name, pick 1, 2 or 3 laps and a car, then click **Create race**. The room gets a code like `PAPER-42`.
2. Click **Invite friends** to copy a `?room=PAPER-42` link. Friends on the same server can also type the code under **Join race**.
3. When everyone has clicked **Ready**, the race starts: a camera sweep, then 3 · 2 · 1 · GO. On your own, clicking **Ready** starts a solo practice race.
4. Race the chosen number of laps (the host can change it in the lobby). Shortly after everyone finishes you get the results card, with **Race again**, **Back to lobby** and **Invite**. Anyone still racing 90 seconds after the first finisher is marked DNF.

Anyone who joins during a race watches it, and races in the next one.

### Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake / Reverse |
| A / ← · D / → | Steer |
| Space | Drift (hold through a corner, release for a mini-boost) |
| R | Reset car onto the road |
| Enter | Chat |

On touch devices, on-screen buttons appear during a race.

## How it's built

- **Vite + TypeScript + Three.js** client. The track, terrain, buildings, trees and textures are all generated in code, so there are no image or model assets.
- **Node + `ws`** server (`server/index.ts`) hosts the rooms.
- **`src/shared/`** holds code that runs on both the client and the server:
  - `maps/`: one file per island (`coastal.ts`, `summit.ts`): coastline, height function, track control points and stats. `terrain.ts` holds the shared shape helpers.
  - `track.ts`: turns a map's control points into the sampled track. Road heights, bridges and tunnels are worked out from the terrain.
  - `physics.ts`: arcade car physics (fixed 60 Hz steps, drift with a slip-angle limit, boost, barriers).
  - `ai.ts`: the autopilot driver (the unlabelled scenery cars behind the menu, and your car cruising after you finish).
  - `room.ts`: the room that decides race outcomes. It handles the lobby, ready state, countdown, finish tracking, results and chat.
- Each player's own car runs on their own machine. The server forwards every car's state 20 times a second. Remote cars are drawn 120 ms behind the server clock. The game interpolates between their updates, predicts ahead briefly when updates are late, and eases out small corrections, so remote cars move smoothly instead of jumping.
- Rendering: shadows are drawn once and reused, because the sun never moves. Cars get soft blob shadows instead. Static scenery is merged into shared meshes, and trees are drawn with instancing. If frame times drop, the game lowers its render resolution automatically.

### Dev helpers

- `npm run check:physics`: simulates autopilot lap times and a drift manoeuvre.
- `npx tsx scripts/debug-map.ts <coastal|summit> out.png`: writes a top-down image of an island's terrain and track (bridges in red, tunnels in purple), plus corner and bridge stats.
- Scenery per island (buildings, landmarks, boats) is laid out in `src/world/decor.ts`.
- Car models are built from simple shapes in `src/world/car.ts` (one builder per model, listed in `CARS` in `src/shared/protocol.ts`). The picker cards are studio renders made when the game loads (`src/world/carthumbs.ts`).
- URL flags for testing: `?autopilot=1` makes your car drive itself once the race starts. `?dtmax=0.25` allows larger frame steps, which helps on slow software-GL browsers.
