# GharTak — Trip Planning & Map Rebuild (Build Specification)

**Revision:** 2 (re-audited against `main` @ `db9e6fa`)
**Date:** 2026-12-07
**Status:** Approved plan, ready for implementation
**Scope:** Replace the heuristic door-to-door planner with a timetable-based multimodal journey planner (frequency-based RAPTOR), real pedestrian routing, and a ranked journey UI that behaves like Google Maps.
**Audience:** An autonomous coding agent. This document is self-contained. Do not assume access to prior conversation.

---

## 0. What changed since revision 1

Revision 1 was written against `1f05799`. Upstream landed 13 commits and several of its findings are now obsolete. Read this table before trusting any old notes.

| Revision 1 claim | Status at `db9e6fa` |
|---|---|
| `pmpml_gtfs_compiled.json` does not exist; route detail always 404s | **Obsolete.** The file exists (1.9 MB, 689 route-directions, 7,011 stops) and carries `departuresMin[]` + `stopOffsetsMin[]` |
| Bus timetable is entirely discarded (no times anywhere) | **Partly obsolete.** `pmpml_gtfs_compiled.json` now keeps all 9,738 departures and a per-route running-time profile |
| Google Routes branch throws away the polyline | **Fixed.** `getRoutedDistance` now decodes `routes.polyline.encodedPolyline` |
| Live feed returns `"PMPML Route 541"` and a constant 90 s ETA | **Fixed.** Real headsigns and next-stop names are returned |
| 37 curated routes | **Now 41** |
| Route detail 404s | **Worse than before:** it returns **200 with the wrong route** (see §3.2) |
| Single writer for `pmpml_gtfs_index.json` | **False.** Two scripts write it with incompatible schemas (see §3.3) |
| Raw GTFS not in the repo | **False.** 19.8 MB of GTFS text ships in `public/assets/aistudio/` (see §3.10) |

Everything in §3 below was measured on this machine against `db9e6fa`. Do not "fix around" these defects — replace the logic that produces them.

---

## 1. Mission and success criteria

### 1.1 The problem in one sentence

GharTak chooses transit by **straight-line proximity to stops** and then fills in **hardcoded constants** for ride time, fare, and departures. It never asks "which vehicle can I actually catch, and when does it get me there?" The result is buses going the wrong way, metro legs that require a 23-minute walk, and 82 "matching" buses at once.

### 1.2 What "fixed" looks like

| # | Criterion | Type | Target |
|---|---|---|---|
| 1 | Same transit lines and direction as Google Maps for the same OD pair and clock time | Hard | 8 of 10 spot-check pairs |
| 2 | Boarding stop within 500 m of Google's boarding stop | Hard | 8 of 10 |
| 3 | Same transfer station | Hard | 8 of 10 |
| 4 | No alighting stop more than 1.2 km from the destination unless explicitly labelled `walkToDestinationKm > 1.2` | Hard | 10 of 10 |
| 5 | Every walk leg is a network path: polyline length ≥ 1.02 × straight-line distance, except legs tagged `source: 'estimated'` | Hard | 10 of 10 |
| 6 | Total journey time within ±25 % of Google Maps | Soft — see §4.3 | 8 of 10 |
| 7 | `GET /api/pmpml/search?bus=324` returns route 324 in both directions with real ordered stops | Hard | Pass |
| 8 | `GET /api/pmpml/route/324` returns route number **324**, not 189 | Hard | Pass |
| 9 | Planner p95 server latency < 150 ms with a warm walking cache | Hard | Pass |
| 10 | At most 3 ranked journeys returned, each with a distinct leg sequence | Hard | Pass |

### 1.3 What must not regress

- Auto-rickshaw fare engine (`calculatePuneAutoFare`) and its unit tests.
- The existing `DoorToDoorPlan` response shape — the UI consumes it today.
- Closed-station redirects for the four closed Pink Line stations.
- Live bus feed quality (headsigns, next stop, ETA) — it is working now.
- Live metro train projection in `liveTrains.ts`.
- All i18n (`en` / `mr` / `hi`) behaviour.
- The app must keep working with **no** `GEMINI_API_KEY` set.
- `npm run lint`, `npm test` (61 tests), `npm run validate:transit` (421 checks) must stay green.

---

## 2. Baseline at `db9e6fa`

### 2.1 Stack

| Area | Technology |
|---|---|
| Frontend | React 19, Vite, TypeScript |
| Map | Leaflet **and** `@vis.gl/react-google-maps` (both present) |
| Backend | Express in `server.ts`, executed with `tsx` |
| Tests | `node:test` via `tsx --test` |
| Validation | `tsc --noEmit` |
| Deploy | Cloud Run (multi-stage Dockerfile, Node 20 Alpine) |

### 2.2 Commands

```bash
npm run dev               # tsx server.ts (port 3000)
npm run lint              # tsc --noEmit
npm test                  # 61 tests across 6 files
npm run test:transit      # transitEngine suite only
npm run build             # vite build
npm run validate:transit  # 421 dataset assertions
npm run sync-transit      # download + compile GTFS  ← currently dangerous, see §3.3
npm run build:data        # project metro network -> legacy stations.json
npm run smoke             # API smoke test
```

### 2.3 File map (only the files this work touches)

```
server.ts                                    Express routes, /api/plan, /api/plan/stream
server/services/doorToDoorEngine.ts          3,268 lines — CURRENT planner (to be rewritten)
server/services/pmpmlLive.ts                 live feed, route detail, stage fare
server/services/transitEngine.ts             metro schedule + findPmpmlBuses
server/services/liveTrains.ts                timetable-projected metro vehicles
server/services/transitAgent.ts              Gemini tool-calling + deterministic fallback
server/services/geo.ts                       geocoding + roadRoute
server/data/pune_metro_network.json          50 stations, 3 lines, facilities, closed flags
server/data/pmpml_gtfs_compiled.json         689 route-directions, 7,011 stops, 9,738 departures
server/data/pmpml_gtfs_index.json            same routes, lossier schema (two writers!)
server/data/pmpml_routes.json                41 curated feeder routes (UI copy)
server/data/pmpml_official_catalog.ts        route-number normalisation + catalog metadata
server/data/stationArchitecture.ts           platforms, floors, exits
scripts/compilePmpmlGtfs.mjs                 builds pmpml_gtfs_compiled.json — NOT in package.json
scripts/syncTransitData.mjs                  downloads GTFS, writes the lossy index
scripts/validateTransitData.mjs              421 assertions
public/assets/aistudio/*.txt                 raw GTFS text — 19.8 MB, publicly served
src/types/doorToDoor.ts                      shared plan types
src/pages/TripPlanResult.tsx                 PRIMARY plan screen (103 KB)
src/pages/LiveMap.tsx                        map page
src/features/map/TransitMap.tsx              map layers (108 KB)
src/features/plan/DoorToDoorJourneyCard.tsx  desktop plan card
src/desktop/DesktopPlanResult.tsx            desktop plan screen
src/context/AppContext.tsx                   app state + API polling
```

### 2.4 Request flow today

```
POST /api/plan
  -> handleChatPlan()              server/services/transitAgent.ts
       -> Gemini tool call (optional, needs GEMINI_API_KEY)
       -> planDoorToDoorTrip()     server/services/doorToDoorEngine.ts   <-- TARGET
  -> { plan, replyText, structuredPlan, demandSignals }

GET /api/pmpml/search   -> findPmpmlBuses()        transitEngine.ts
GET /api/pmpml/route/:n -> getPmpmlRouteDetail()   pmpmlLive.ts
GET /api/pmpml/live     -> getLivePmpmlBuses()     pmpmlLive.ts
GET /api/metro/map      -> getMapPayload()         transitEngine.ts
```

### 2.5 Baseline health (measured)

```
npm run lint             -> clean
npm test                 -> 61 pass, 0 fail
npm run validate:transit -> PASS, 421 checks
```

---

## 3. Verified defects (evidence)

Every number below was produced by running the current code. Reproduce with the commands shown; do not take them on faith.

### 3.1 Bus search sees 41 routes out of 689

`findPmpmlBuses()` (`server/services/transitEngine.ts:792`) filters `getPmpmlRoutes()`, which loads `server/data/pmpml_routes.json` — **41 curated routes**.

```
GET /api/pmpml/search?bus=324                        -> 0 matches
GET /api/pmpml/search?origin=Hinjawadi&to=Swargate   -> 0 matches
```

The compiled dataset contains **346 route numbers / 689 directed routes**. Route 324 exists twice (routeId `635` UP, `636` DOWN). The API cannot see either.

### 3.2 Route detail returns the wrong route, with status 200

`getPmpmlRouteDetail()` (`pmpmlLive.ts:782`) looks up `gtfs.routesById[clean]` **before** trying route numbers. `routesById` is keyed by GTFS `route_id`, and a route with `route_id = "324"` happens to exist — it is route **number 189**, not 324.

Measured:

```
getPmpmlRouteDetail('324')
  -> routeNumber 189
  -> routeName  "Dhangar Vasti → Hadapsar Gadital"
  -> headsign   "Dhangar Vasti"
  -> stops      Hadapsar Gadital -> Dhangar Vasti   (22 stops, 15 shape points)

getPmpmlRouteDetail('635')
  -> routeNumber 324
  -> routeName  "Hinjawadi Maan Phase 3 → Bhosari Terminal"   (44 stops, 66 shape points)
```

`GET /api/pmpml/route/324` therefore returns **200 with route 189's geometry**. That is worse than the old 404: it silently draws the wrong bus line on the map. The numeric-ID/route-number namespace collision must be eliminated.

### 3.3 Two scripts write the same file with incompatible schemas

| Writer | Output of `pmpml_gtfs_index.json` |
|---|---|
| `scripts/compilePmpmlGtfs.mjs` (manual, **not** in `package.json`) | `generatedAt`, `stops`, `routes[]` with `routeId, routeNumber, routeName, headsign, direction, isMetroFeeder, frequencyMin, stopIds` |
| `scripts/syncTransitData.mjs` (wired to `npm run sync-transit`) | `schemaVersion, syncedAtIso, source, stopCount, routeCount, stops, routes[]` with `routeNumber, routeName, isMetroFeeder, frequencyText, stopIds` |

The sync script also **samples at most 6 trips per (route, direction)**, keeps only the longest, and drops every `arrival_time`/`departure_time` (`syncTransitData.mjs:208-243`, `:258-264`). Running `npm run sync-transit` today silently downgrades the dataset and loses `headsign`, `direction`, and `frequencyMin`.

There must be exactly **one** writer per artifact.

### 3.4 The metro leg is always constructed, never justified

`planDoorToDoorTrip` (`doorToDoorEngine.ts:2963`) computes `findNearestStations()` for origin and destination. That function (`:1537`) is pure haversine with **no viability threshold**. A station kilometres from the destination still becomes the alighting station, and the metro leg is built unless the trip is under 1.5 km or both ends share a station.

Measured, Hinjawadi Phase 1 → Swargate, weekday 09:30 IST:

```
metro      Maan - MIDC Circle, Phase II -> Swargate
           pink + purple, 24 stops, 53 min, ₹82
first mile 2.3 km / 23 min WALK to the metro
last mile  1,188 m / 16 min walk
```

The nearest station is 0.73 km away in a straight line, but the planner accepts a 2.3 km, 23-minute access walk because nothing caps it. Google would never propose that first mile.

### 3.5 Metro ride time and fare are constants

`estimateMetroLeg` (`doorToDoorEngine.ts:1589`):

- Same line: `estKm = haversine(boarding, alighting) × 1.15`, fare from slab table (`:1678-1679`).
- Interchange: `fareInr = slab(lineA, leg1Stops × 1.05) + slab(lineB, leg2Stops × 1.05)` (`:1703-1705`) — a fixed **1.05 km per stop**.
- Ride time: `Math.max(3, Math.round(stopsCount × 1.9) + (requiresInterchange ? 7 : 0))` (`:1786`) — a fixed **1.9 min per stop**.

The bundled data already knows `minutesPerStop` per line (pink 2.0, purple 1.8, aqua 1.8) and has real fare slabs, but neither is used for the estimate.

### 3.6 Metro departures are invented, and headways contradict the bundled data

`estimateMetroLeg` (`:1745-1760`):

```ts
const headwayMin = isPeak ? 6 : 9;
for (let i = 1; i <= 3; i += 1) nextDeparturesEstimated.push(now + i * headwayMin);
```

Measured output: `next 09:36 / 09:42 / 09:48` at 09:30 — i.e. `now + 6/12/18`, with no timetable behind it.

The bundled `pune_metro_network.json` says:

| Line | Peak headway | Off-peak headway | App claims off-peak |
|---|---|---|---|
| pink | 6 min | 10 min | 8–10 min |
| purple | 7 min | 12 min | 8–10 min ✗ |
| aqua | 7 min | 12 min | 8–10 min ✗ |

### 3.7 Bus candidates are ranked by the wrong thing

`searchDirectGtfsRoutes` (`doorToDoorEngine.ts:1959`):

1. Nearest origin stop by **haversine**.
2. Destination stop must appear **after** the origin index in `route.stopIds`.
3. **Dedupes by `routeNumber`** (`:2013`) — UP and DOWN variants collide and an arbitrary one wins.
4. Ranks by `originWalkMeters / 1000 + dropStraightKm` (`:2031-2036`).

Never ranks by arrival time, never checks whether the bus has already departed, never limits the list.

Measured consequence, same Hinjawadi → Swargate query:

```
pmpmlOption.matches: 82 routes
  alighting at Ghorpade Peth / Lakshminarayan / Nehru Stadium / Hirabaag
  i.e. 0.8–1.4 km PAST Swargate
  including RATRANI 1, RATRANI 2, RATRANI 3 (night routes) at 09:30
modeRecommendation: "bus — Best value: PMPML 15, 207, 235, … (save ₹20)"
```

A single recommendation listing 82 route numbers, all of which overshoot the destination, several of which do not run in daylight, is the core UX failure.

### 3.8 Walking legs still leak straight lines

`getPedestrianWalkLeg` (`:1388`):

- `minStraightMeters <= 120` → returns a 2-point `routeGeometry` (`:1421-1424`).
- `useDirectFootpath` (≤320 m straight-line but >2.1× detour) → returns a 2-point `routeGeometry` (`:1451-1455`).

`getRoutedDistance` (`:1246`) still returns a 2-point line labelled `estimated_haversine` when both Google and OSRM fail (`:1370-1379`). The UI draws these as paths, so a 300 m straight line through buildings looks like a walking route.

The Google branch **is** fixed (polyline decoded at `:1303-1311`), and OSRM geometry **is** preserved (`:1334-1346`). Only the fallbacks and the short-walk shortcut need work.

### 3.9 There is no journey concept

`DoorToDoorPlan` is a fixed five-part shape: `firstMile`, `metroLeg`, `lastMileWalk`, `pmpmlOption`, `autoOption`. There is no representation of:

- a complete walk-only journey,
- a bus-only journey with two legs,
- two alternative metro corridors,
- "fastest" vs "fewest transfers" vs "least walking".

`buildModeRecommendation` (`:2790`) can only return `'walk' | 'bus' | 'auto'` and chooses by an if-chain over distance thresholds. Metro can never be the recommendation even when the plan is built around it.

### 3.10 19.8 MB of raw GTFS text ships in `public/`

```
public/assets/aistudio/stop_times_142c54d6.txt   15.34 MB
public/assets/aistudio/shapes_71c4b0de.txt        3.56 MB
public/assets/aistudio/trips_c58ff30d.txt         0.51 MB
public/assets/aistudio/stops_131892cc.txt         0.33 MB
public/assets/aistudio/routes_fe50bf51.txt        0.04 MB
                                         total  19.79 MB
```

Vite copies `public/` verbatim into `dist/`, so every deployment serves the full PMPML timetable to anyone who guesses the filename. These are build inputs, not assets.

---

## 4. Data assets

### 4.1 What exists and is trustworthy

| Asset | Contents | Verdict |
|---|---|---|
| `server/data/pmpml_gtfs_compiled.json` | 689 directed routes, 7,011 stops, 9,738 departures, per-route stop offsets, simplified shapes | **Keep.** This is the timetable. |
| `server/data/pune_metro_network.json` | 50 stations, 53 line-memberships, facilities, lifts, exits, closed flags, headways, fare slabs | **Keep** for facilities, i18n, status. Not for geometry. |
| `server/data/pmpml_official_catalog.ts` | Route-number normalisation, service category, first/last bus | **Keep.** |
| `server/data/pmpml_routes.json` | 41 curated feeder routes | **Keep** for feeder UI copy only. |
| Live feed (`maps.reclaim.city`) | Real vehicles, headsigns, next stop | **Keep.** |
| `server/data/pmpml_gtfs_index.json` | Duplicate of compiled, lossier | **Retire** — see §12. |

### 4.2 What is missing

| Missing | Why it matters |
|---|---|
| Metro timetable with per-stop times | Ride time and departures are constants today |
| Per-OD metro fares | Fares are slab estimates, and Pink is a different operator |
| Metro transfer times | `transfers.txt` gives 300/360/420 s at District Court; the app guesses |
| Metro shapes | Track drawing uses `corridorPath` with 16–24 points |
| Station ID mapping (app kebab-case ↔ GTFS snake_case) | Blocks joining app facilities to GTFS timetable |
| Walking network | OSRM is called per-leg, never batched, never cached |
| Journey output type | Nothing to render ranked alternatives |

### 4.3 Data quality warning (read before writing acceptance tests)

The bus `stop_times` in this feed are **generated from shape distance at ~20 km/h**, not official PMPML timetables. `stopOffsetsMin` is therefore a modelled running-time profile, identical for every trip on a route-direction.

Implication:

- **Which bus, which direction, which stops, and which departure you can catch will be correct** — that is the defect being fixed.
- **Minute-level ETA accuracy will not match Google**, because Google has better PMPML timing data.
- Therefore criterion 6 in §1.2 is **soft**, and every bus leg must carry `timeSource: 'modelled'` so the UI can be honest.

Metro times from `metro.zip` are timetable-derived and can be trusted more; tag those `timeSource: 'scheduled'`.

### 4.4 Verified dataset facts (use as fixtures)

**Bus (`pmpml_gtfs_compiled.json`)**

```
generatedAt     2026-12-06T11:39:37.745Z
source          "Official PMPML GTFS (8-file dataset)"
routesCount     689        stopsCount 7011
route fields    routeId, routeNumber, longName, headsign, direction, isMetroFeeder,
                frequencyMin, durationMin, departuresMin[], stopIds[], stopOffsetsMin[], shape[]
total departures 9,738  (matches the source trip count)

route number 324
  routeId 635, direction UP,   "Hinjawadi Maan Phase 3 to Bhosari Terminal (UP)"
    44 stops, 66 shape points, frequencyMin 20, durationMin 73, 30 departures
    departuresMin  [395, 415, 435, 455, 475, 495, 515, 525, 535, 545, ...]
    stopOffsetsMin [0, 1, 2.5, 4.1, 5.4, 6.4, 7.9, 9.6, 11.3, 13.3, ...]
  routeId 636, direction DOWN, "Bhosari Terminal to Hinjawadi Maan Phase 3 (DOWN)"
    45 stops, 77 shape points
  routeId 324 is a DIFFERENT route: routeNumber 189, "Hadapsar Gadital to Dhangar Vasti (DOWN)"
```

**Metro (`pune_metro_network.json`)**

```
53 line-memberships over 50 unique stations (district-court is on purple AND aqua)
pink 23, purple 14, aqua 16
4 closed pink stations:
  baner-gaon             (seq 15) -> aundh
  baner-pashan-link-road (seq 16) -> aundh
  bhosalenagar-rbi       (seq 20) -> pune-university
  shivajinagar           (seq 22) -> district-court
pink    23.2 km, 2.0 min/stop, headway 6 peak / 10 off-peak
purple  16.6 km, 1.8 min/stop, headway 7 peak / 12 off-peak
aqua    14.7 km, 1.8 min/stop, headway 7 peak / 12 off-peak
fares   pink ₹12/25/37/43/49/62   purple+aqua ₹10/20/25/30/35 (single ticket at District Court)
```

**Metro GTFS (`reclaimchennai/India_GTFS`, `maharashtra/pune/metro.zip`, 153 KB)**

```
routes      3 — purple #7B3F98, aqua #27B3E3, pink #E4317F
stops       48 with real coordinates
trips       1,602
shapes      550 points
frequencies peak 300 s, off-peak 600 s, per day type MF / SA / SU
transfers   district_court purple<->aqua 300 s, purple<->pink 420 s, aqua<->pink 360 s
fares       maha-metro ₹10..35, pitcmrl ₹12..62, plus a per-OD fare_rules table
```

---

## 5. Hard constraints and guardrails

### 5.1 Runtime and bundle

1. **Never import timetable data into the client bundle.** Compiled artifacts live in `server/data/` and are read with `fs` on the server. Nothing under `src/` may import them.
2. **Move raw GTFS text out of `public/`.** It is a build input, not an asset (§3.10).
3. Compiled artifacts load **once**, cached in module scope, matching the existing `cachedStations` / `cachedCompiled` pattern.
4. Total compiled artifact size stays **under 5 MB** on disk. Use integer stop indices and whole seconds.

### 5.2 Code style

1. Match the surrounding style: 2-space indent, single quotes, semicolons, `interface` for object shapes, explicit return types on exported functions.
2. **No `any`.** `npm run lint` runs `tsc --noEmit` and must pass.
3. Comments explain *why*, not *what*. Keep the file-header docblock convention.
4. Do not add runtime dependencies. RAPTOR is ~250 lines; write it.

### 5.3 Behaviour

1. The deterministic path must work with **no** `GEMINI_API_KEY`. The planner must never call Gemini.
2. The planner must be a **pure function of `(originCoords, destinationCoords, nowIST, preferences)`** apart from walking-service calls. Same inputs at the same clock time must produce the same journeys.
3. Never invent a fare, a departure, or a distance. If a value is estimated, set `fareSource` / `timeSource` so the UI can label it.
4. Operational status comes from the app (`pune_metro_network.json`); geometry, sequence and schedule come from the timetable. The app's closed-station data is **more accurate** than the feed, which models Pink Line 3 as running to Shivajinagar.

### 5.4 Do not touch

- `firestore.rules`, `storage.rules`, `firebase.json`, `.firebaserc`
- Anything Firebase-related in `server.ts`
- `calculatePuneAutoFare()` and its tests
- `liveTrains.ts` projection logic
- i18n dictionaries, except to add new keys
- `src/desktop/*` layout, except to render the new journey list

---

## 6. Target architecture

```
                    +---------------------------+
   GPS / origin --->|  walkingNetwork.ts         |
                    |  OSRM /table, /route,      |
                    |  /nearest  (cached)        |
                    +-------------+-------------+
                                  |
                                  v
   compiled timetable -->+---------------------------+      +--------------------+
   (Phase 1)             |  journeyPlanner.ts        |----->|  ranked Journey[]  |
                         |  frequency RAPTOR, K=4    |      |  Fastest / Fewest  |
                         |  footpaths + transfers    |      |  transfers / Least |
                         |  fares + geometry         |      |  walking           |
                         +-------------+-------------+      +--------------------+
                                       ^
                                       |
                         +---------------------------+
                         |  livePmpml.ts             |
                         |  vehicle -> shape snap    |
                         |  real next-stop ETA       |
                         +---------------------------+
```

| Layer | Component | Replaces |
|---|---|---|
| 0 | Compiled timetable artifacts | lossy index, dual writers, 19.8 MB in `public/` |
| 1 | `walkingNetwork.ts` | per-leg OSRM calls, straight-line fallbacks |
| 2 | `journeyPlanner.ts` (RAPTOR) | `searchDirectGtfsRoutes`, `searchNearestCorridorRoutes`, `estimateMetroLeg`, nearest-station-as-decision, `buildModeRecommendation` |
| 3 | `/api/plan` + UI | fixed "metro card + 82-bus list + auto" layout |
| 4 | Live fusion | scheduled-only departures |

---

## 7. Phase 1 — Timetable compilation

**Objective:** one writer, one schema, all times preserved, route numbers unambiguous, metro timetable included.

### 7.1 Files to change

| File | Action |
|---|---|
| `scripts/compilePmpmlGtfs.mjs` | Promote to the single source of truth; add stop index, route-number index, metro section |
| `scripts/syncTransitData.mjs` | Stop writing `pmpml_gtfs_index.json`; keep only the Overpass job |
| `scripts/validateTransitData.mjs` | Add the assertions in §7.8 |
| `server/services/gtfsData.ts` | **New.** Loader + types for the compiled artifacts |
| `public/assets/aistudio/*.txt` | Move to `scripts/gtfs-source/` (or `server/data/gtfs-source/`) and delete from `public/` |
| `package.json` | Add `"compile:gtfs": "node scripts/compilePmpmlGtfs.mjs"` and wire it before `validate:transit` |

### 7.2 Artifact A — `gtfs_bus.json`

Keep the current `pmpml_gtfs_compiled.json` fields, add two indexes, rename the file:

```jsonc
{
  "schemaVersion": "3.0.0",
  "generatedAtIso": "2026-12-07T00:00:00.000Z",
  "source": "PMPML GTFS (compat build)",

  "stops": {
    "648": { "id": "648", "name": "Suncity", "lat": 18.474701, "lng": 73.813499 }
  },

  "routesById": {
    "635": {
      "routeId": "635",
      "routeNumber": "324",
      "longName": "Hinjawadi Maan Phase 3 to Bhosari Terminal (UP)",
      "headsign": "Bhosari Terminal",
      "direction": "UP",
      "isMetroFeeder": false,
      "frequencyMin": 20,
      "durationMin": 73,
      "departuresMin": [395, 415, 435],
      "stopIds": ["648", "..."],
      "stopOffsetsMin": [0, 1, 2.5],
      "shape": [[18.57657, 73.68825], ["..."]]
    }
  },

  "routeNumberIndex": { "324": ["635", "636"] },
  "stopRouteIndex": { "648": [["635", 0], ["636", 43]] }
}
```

- `routeNumberIndex` fixes §3.2: every lookup by route number is a **list**, never a scalar.
- `stopRouteIndex[stopId] = [[routeId, position], ...]` is the hot index for RAPTOR. Size ≈ 24k entries.

### 7.3 Artifact B — `gtfs_metro.json`

Compile from `metro.zip`:

```jsonc
{
  "schemaVersion": "3.0.0",
  "generatedAtIso": "2026-12-07T00:00:00.000Z",
  "lines": [
    { "id": "purple", "name": "Purple Line", "color": "7B3F98", "operator": "Maha Metro" }
  ],
  "stops": [
    { "id": "district_court", "name": "District Court", "lat": 18.5231, "lng": 73.8562 }
  ],
  "routes": [
    {
      "id": "purple",
      "stopIds": ["pcmc", "..."],
      "shape": [[18.6, 73.7], ["..."]],
      "offsetsSec": [0, 96, 204],
      "trips": [
        { "startSec": 21600, "serviceId": "MF" },
        { "startSec": 21900, "serviceId": "MF" }
      ]
    }
  ],
  "transfers": [
    { "from": "district_court", "to": "district_court", "fromLine": "purple", "toLine": "aqua", "minTransferSec": 300 }
  ],
  "fares": {
    "purple": { "pcmc|anand_nagar": 35 },
    "aqua":   { "...": 0 },
    "pink":   { "...": 0 }
  },
  "services": {
    "MF": { "days": [true, true, true, true, true, false, false], "start": "20261207", "end": "20271207" }
  }
}
```

If `metro.zip` is unavailable, **fall back** to synthesising `routes[].trips` from `pune_metro_network.json` headways (6/10, 7/12) over 06:00–23:00, and set a top-level `"synthetic": true`. Every leg built from a synthetic trip must be tagged `timeSource: 'modelled'`.

### 7.4 Artifact C — `gtfs_station_links.json`

App station IDs are kebab-case; GTFS metro stop IDs are snake_case, and the sets do not match 1:1 (50 vs 48).

```jsonc
{
  "schemaVersion": "3.0.0",
  "links": [
    { "appStationId": "district-court", "gtfsStopId": "district_court", "line": "purple" },
    { "appStationId": "district-court", "gtfsStopId": "district_court", "line": "aqua" },
    { "appStationId": "shivaji-chowk-hinjawadi", "gtfsStopId": null, "line": "pink" }
  ]
}
```

Matching rules, in order:

1. Normalise both names (lowercase, strip punctuation, strip `station`/`metro`, collapse spaces) and compare.
2. Nearest GTFS stop within **150 m**.
3. Manual override table in `gtfsData.ts`.

Any `gtfsStopId: null` must be printed as a **warning** by `validate:transit` with the station name. It means that station cannot be used by the planner.

### 7.5 Operational status overlay

`pune_metro_network.json` remains the source of truth for open/closed:

```
pink: baner-gaon, baner-pashan-link-road, bhosalenagar-rbi, shivajinagar are CLOSED
      redirects: aundh, aundh, pune-university, district-court
```

Implementation:

1. Build `closedStopIds: Set<string>` of GTFS metro stop IDs for closed app stations.
2. RAPTOR must not board or alight at a closed stop.
3. When the nearest station to a point is closed, redirect to `redirectStationId` and push a warning preserving today's wording, e.g. `"Baner Gaon is currently CLOSED (scheduled to open by Jan 2027). Use Aundh instead."`
4. Do not delete closed stations from the dataset — facility metadata is used by other screens.

### 7.6 Single-writer rule

1. `scripts/compilePmpmlGtfs.mjs` is the **only** writer of `gtfs_bus.json`, `gtfs_metro.json`, `gtfs_station_links.json`.
2. `scripts/syncTransitData.mjs` keeps **only** the Overpass job that produces `osm_pune_transit.json`.
3. Delete `server/data/pmpml_gtfs_index.json` and every reader of it (§12).
4. Add `"compile:gtfs"` to `package.json` and make `"validate:transit"` depend on the artifacts existing.

### 7.7 Atomic writes

Write to `*.tmp` then `fs.renameSync`. Never truncate a good artifact on failure. If the metro source fails, keep the previous metro artifact and report `ok: false` for that source; the bus artifact must still update independently.

### 7.8 New assertions in `validateTransitData.mjs`

Fail with a literal message on each violation:

1. `gtfs_bus.stops` count > 5,000
2. `Object.keys(gtfs_bus.routesById).length` >= 600
3. Total `departuresMin` entries >= 9,000
4. Every `routeNumberIndex[n]` is a non-empty array of existing route IDs
5. Route number `"324"` maps to exactly 2 route IDs, and neither has `routeNumber === "189"`
6. Every `stopRouteIndex` entry references an existing route and a position within that route's `stopIds`
7. `stopOffsetsMin.length === stopIds.length` for every route
8. `stopOffsetsMin` is non-decreasing within every route
9. `departuresMin` is sorted ascending and every value is within 0..1800 minutes
10. Every route's `shape` has ≥ 2 points, and `shape[0]` is within 1 km of `stops[stopIds[0]]`
11. `gtfs_metro.lines` has exactly 3 entries with IDs `pink`, `purple`, `aqua`
12. Every metro route's `offsetsSec` is non-decreasing and matches `stopIds.length`
13. Every metro OD pair reachable on one line has a fare entry (warn, do not fail, on missing)
14. All 4 closed Pink stations resolve to a valid `redirectStationId`
15. Every `gtfs_station_links` entry with a non-null `gtfsStopId` references an existing metro stop
16. No `.txt` GTFS source file exists under `public/`

---

## 8. Phase 2 — Walking network

**New file:** `server/services/walkingNetwork.ts`

**Objective:** replace `haversine × 1.2` and 2-point straight lines with batched, cached pedestrian routing.

### 8.1 Public API

```ts
export interface WalkLeg {
  distanceKm: number;
  durationMin: number;
  /** [lat, lng] pairs. Never 2 points unless source === 'estimated'. */
  geometry: [number, number][];
  source: 'osrm' | 'google_routes' | 'estimated';
}

/** Walking durations from one point to many candidates — ONE network call. */
export async function walkTable(
  from: LatLng,
  to: LatLng[],
  opts?: { maxMinutes?: number }
): Promise<Array<{ index: number; durationMin: number; distanceKm: number; source: WalkLeg['source'] }>>;

/** Full walking route with geometry, for display. Cached. */
export async function walkRoute(from: LatLng, to: LatLng): Promise<WalkLeg>;

/** Snap a noisy GPS fix onto the pedestrian network. */
export async function snapToNetwork(p: LatLng): Promise<{ coords: LatLng; offNetworkMeters: number }>;
```

### 8.2 Implementation rules

1. **Primary:** `https://routing.openstreetmap.de/routed-foot` (already used at `doorToDoorEngine.ts:1324`).
   - Table: `/table/v1/foot/{lng},{lat};{lng},{lat};...?annotations=duration,distance`
   - Route: `/route/v1/foot/...?overview=simplified&geometries=geojson`
   - Nearest: `/nearest/v1/foot/{lng},{lat}`
2. **Cache:** `Map<string, { value, expiresAt }>` keyed by coordinates rounded to **5 dp**. TTL 24 h for tables/routes, 6 h for `nearest`.
3. **Hard timeout:** `AbortSignal.timeout(3500)`.
4. **Batch cap:** the table endpoint accepts up to 100 coordinates. Chunk at 90.
5. **Fallback:** on any failure return `haversine × 1.25` at 4.8 km/h with `source: 'estimated'`. Never throw.
6. **Never** return fewer than 2 geometry points for a non-zero distance, and never let a non-`estimated` leg be a 2-point line.
7. **Concurrency:** cap in-flight requests at 4 with a small semaphore. When saturated, fall back to `estimated` rather than queueing indefinitely.

### 8.3 Fix the existing leaks

In `doorToDoorEngine.ts`:

1. `getPedestrianWalkLeg` must call `walkRoute()` for **every** leg, including ≤120 m and the `useDirectFootpath` case. Keep the distance correction (a 50 m downstairs walk should stay ~50 m) but replace the 2-point geometry with a real path; if the network path is unavailable, label it `estimated`.
2. `getRoutedDistance` may keep its haversine fallback, but the caller must propagate `source` into `WalkLegDetail` so the UI can render `estimated` legs differently (dotted, no turn cues).
3. Add `source` to `WalkLegDetail` in `src/types/doorToDoor.ts`.

---

## 9. Phase 3 — Frequency-based RAPTOR

**New file:** `server/services/journeyPlanner.ts`

**Objective:** answer "what is the fastest way from A to B right now, using walk + bus + metro?" by searching the compiled timetable.

The compiled bus data is a **frequency model**: each route-direction has a list of trip start times (`departuresMin`) and one running-time profile (`stopOffsetsMin`). That is exactly the input a frequency-based RAPTOR needs, so no new download is required for buses.

### 9.1 Types

```ts
export type JourneyMode = 'walk' | 'bus' | 'metro' | 'auto';
export type TimeSource = 'live' | 'scheduled' | 'modelled';
export type FareSource = 'gtfs' | 'stage' | 'rta' | 'free' | 'estimated';

export interface JourneyStop {
  stopId: string | null;      // null for the origin/destination point
  name: string;
  coords: LatLng;
}

export interface JourneyLeg {
  mode: JourneyMode;
  from: JourneyStop;
  to: JourneyStop;

  departSec: number | null;   // seconds since service-day start
  arriveSec: number | null;
  durationMin: number;
  distanceKm: number;
  geometry: [number, number][];

  routeNumber?: string;       // bus
  routeName?: string;         // bus
  headsign?: string;          // bus + metro
  lineId?: 'pink' | 'purple' | 'aqua';
  stopsCount?: number;

  fareInr: number;
  fareSource: FareSource;
  timeSource: TimeSource;
  walkMeters?: number;
}

export interface Journey {
  id: string;
  legs: JourneyLeg[];
  departSec: number;
  arriveSec: number;
  totalMinutes: number;
  walkMinutes: number;
  walkMeters: number;
  transfers: number;
  fareInr: number;
  rankScore: number;
  tags: Array<'fastest' | 'fewest-transfers' | 'least-walking'>;
  warnings: string[];
}

export interface PlanPreferences {
  preference?: 'fastest' | 'fewest-transfers' | 'least-walking';
  maxTransfers?: number;      // default 3
  maxAccessWalkMin?: number;  // default 15
  searchWindowMin?: number;   // default 180
  allowAutoAccess?: boolean;  // default true, Phase 5
}
```

### 9.2 Algorithm

**Inputs:** `originCoords`, `destinationCoords`, `nowIST`, `preferences`.
**Constants:** `K = min(maxTransfers + 1, 4)`, `MIN_BOARD_SEC = 60`, `MIN_TRANSFER_SEC = 60`.

```
1. Service day
   - IST weekday -> active services from gtfs_metro.services
   - bus trips are service-agnostic in the compiled model (single WEEKDAY profile);
     tag them timeSource: 'modelled'
   - nowSec = seconds since service-day start, IST

2. Access set (round 0)
   - candidates = stops within 2.5 km straight-line of origin
   - exclude closed metro stops, and stops with no departure inside the search window
   - cap at 40, closest first
   - walkTable(origin, candidateCoords) -> walkSec per candidate
   - drop candidates where walkSec > maxAccessWalkMin * 60
   - tau[stop] = nowSec + walkSec

3. Egress set
   - stops within 2.5 km of destination, same filters
   - walkTable(destination, egressCoords) once -> walkSec per egress stop

4. Footpaths (precomputed once, cached)
   - bus stop <-> bus stop within 250 m
   - metro interchange pairs from gtfs_metro.transfers (300/360/420 s)
   - metro stop <-> bus stop within 250 m
   - self-transfer at the same stop: 60 s
   - build with a 0.0025 degree grid so this is not an O(n^2) scan at request time

5. Rounds
   tau[stop] = INF; pred[stop] = null
   apply access set
   scannedRouteRound = Int32Array(numRoutes).fill(-1)

   for k = 1 .. K:
     marked = stops improved in round k-1, sorted ascending by tau
     for p of marked:
       for [routeId, pos] of stopRouteIndex[p]:
         if scannedRouteRound[routeIdx] === k: continue
         scannedRouteRound[routeIdx] = k
         route = routesById[routeId]

         // first departure we can physically catch at this stop
         earliestStartSec = tau[p] - route.stopOffsetsMin[pos]*60 + MIN_BOARD_SEC
         d = firstDepartureAtOrAfter(route.departuresMin, earliestStartSec)
         if d === null: continue

         for j = pos+1 .. route.stopIds.length-1:
           s = stopIndex[route.stopIds[j]]
           t = d + route.stopOffsetsMin[j]*60
           if t < tau[s]:
             tau[s] = t
             pred[s] = { kind: 'ride', routeId, boardPos: pos, alightPos: j, tripStartSec: d, prevStop: p }
             mark s for round k+1

     // footpath relaxation
     for p of marked:
       for fp of footpaths[p]:
         if tau[p] + fp.sec < tau[fp.to]:
           tau[fp.to] = tau[p] + fp.sec
           pred[fp.to] = { kind: 'foot', fromStop: p, walkSec: fp.sec }
           mark fp.to for round k+1

6. Pick egress
   score[s] = tau[s] + egressWalkSec[s]
   keep the best 6 distinct egress stops

7. Reconstruct
   - walk pred chains backwards
   - merge consecutive ride segments that share routeId and tripStartSec
   - drop journeys with zero transit legs unless walk-only is genuinely best
   - deduplicate by (mode + routeNumber + boardStop + alightStop) sequence
```

**Correctness notes:**

- Because `stopOffsetsMin` is a single monotonic profile per route, the **first catchable departure is always the best one** for that route at that stop. No inner departure loop is needed. This is what makes the scan cheap.
- `scannedRouteRound` prevents rescanning the same route in the same round.
- `MIN_BOARD_SEC = 60` prevents recommending a bus you cannot reach.
- Never board or alight at a closed metro stop.
- A journey must not contain the same route number twice in a row in the same direction.
- Metro routes are scanned with the same code path: their `trips[].startSec` plays the role of `departuresMin`, and `offsetsSec` plays the role of `stopOffsetsMin`.

**Complexity:** 689 routes × ~35 stops ≈ 24k stop-route pairs; 4 rounds. Worst case a few million integer relaxations — tens of milliseconds in JS with typed arrays. Log a warning above 400 ms.

### 9.3 Ranking

```ts
rankScore = totalMinutes + 5 * transfers + 0.4 * walkMinutes;
```

`totalMinutes` already includes walking; the `0.4` is a mild extra dislike for walking, mirroring the semantics of Google's `LESS_WALKING` routing preference. Document this in a comment.

Derive three named picks from the Pareto set:

| Tag | Selection |
|---|---|
| `fastest` | minimum `totalMinutes` |
| `fewest-transfers` | minimum `transfers`, tie-break `totalMinutes` |
| `least-walking` | minimum `walkMeters`, tie-break `totalMinutes` |

Return at most 3 journeys, best first. A journey may carry more than one tag.

### 9.4 Fares

| Mode | Source | Rule |
|---|---|---|
| `metro` | `gtfs_metro.fares` | Look up `(line, fromStopId, toStopId)`; try the reverse direction; if absent use the `pune_metro_network.json` slab and set `fareSource: 'estimated'` |
| `bus` | `calculatePmpmlStageFare(distanceKm, false)` | `distanceKm` from the **shape slice**, not haversine |
| `walk` | — | `0`, `fareSource: 'free'` |
| `auto` | `calculatePuneAutoFare()` | existing engine |

Journey `fareInr` = sum of legs. **Pink Line is a separate operator** — do not merge its fare into a Purple/Aqua ticket. When a journey crosses operators, add a warning: `"Separate tickets required at District Court (Pink Line is a different operator)."`

### 9.5 Geometry attachment

For every ride leg, slice the route shape between board and alight:

```ts
function sliceShape(shape: [number, number][], from: LatLng, to: LatLng): [number, number][] {
  const i0 = nearestPointIndex(shape, from);
  const i1 = nearestPointIndex(shape, to);
  const out = i0 <= i1 ? shape.slice(i0, i1 + 1) : shape.slice(i1, i0 + 1).reverse();
  if (distanceMeters(out[0], from) > 30) out.unshift([from.lat, from.lng]);
  if (distanceMeters(out[out.length - 1], to) > 30) out.push([to.lat, to.lng]);
  return out.length >= 2 ? out : [[from.lat, from.lng], [to.lat, to.lng]];
}
```

Walk legs use `walkRoute()` geometry. Auto legs use the driving geometry.

### 9.6 Compatibility with `DoorToDoorPlan`

`planDoorToDoorTrip(input: DoorToDoorInput): Promise<DoorToDoorPlan>` **keeps its signature and export**.

Internally:

1. Call the planner.
2. Map the best journey onto the existing fields so today's UI keeps rendering:
   - `metroLeg` ← the metro legs of the best journey (boarding/alighting station, lines, stops, fare, ride minutes, platform, interchange guide, track segments)
   - `pmpmlOption.matches` ← the bus legs, mapped into `DoorToDoorPmpmlMatch`
   - `autoOption` ← existing direct-auto calculation
   - `modeRecommendation` ← the primary mode of the best journey
   - `skipMetro` / `skipMetroReason` ← set when the best journey has no metro leg
3. **Add** the new fields:

```ts
export interface DoorToDoorPlan {
  // ...all existing fields unchanged...
  journeys?: Journey[];        // NEW — ranked alternatives, best first
  planWarnings?: string[];     // NEW — closed stations, modelled timings, separate tickets
}

export interface TravelModeRecommendation {
  recommendedMode: 'walk' | 'bus' | 'auto' | 'metro';  // extended
  headline: string;
  reason: string;
  walkSummary: string;
  busSummary: string;
  autoSummary: string;
  metroSummary?: string;                                // NEW
}
```

`Journey` and `JourneyLeg` are exported from `src/types/doorToDoor.ts` and **duplicated** in `server/services/journeyPlanner.ts`. They are pure data — no runtime import from `src/` into `server/`.

---

## 10. Phase 4 — API and UI

### 10.1 API

`POST /api/plan` and `POST /api/plan/stream` gain one optional field:

```jsonc
{
  "query": "Swargate",
  "lang": "en",
  "userCoords": { "lat": 18.5983, "lng": 73.7125 },
  "destinationCoords": { "lat": 18.5018, "lng": 73.8636 },
  "originText": "Hinjawadi Phase 1",
  "preference": "fastest",
  "luggageCount": 0,
  "nightMode": false,
  "activeAlerts": []
}
```

Response `structuredPlan.journeys` is the array from §9.1. `replyText` stays human-readable.

**Fix `GET /api/pmpml/search`** so it searches the full timetable:

```ts
findPmpmlBuses({ busNumber: '324' })
// -> 2 directions, real ordered stops, 200
```

Rules:

1. Resolve by `routeNumberIndex` first, then fall back to the curated 41-route list.
2. Return **both directions**, each with `routeId`, `direction`, `headsign`, and ordered stops.
3. Never resolve a numeric string as a `routeId` when it matches a `routeNumber`. Route numbers win; IDs require an explicit `?routeId=` parameter.

**Fix `GET /api/pmpml/route/:routeNumber`** to use the same resolver, so `/api/pmpml/route/324` returns route 324.

### 10.2 UI — mobile

`src/pages/TripPlanResult.tsx`:

1. If `structuredPlan.journeys?.length`, render a **ranked journey list** at the top; otherwise fall back to today's layout.
2. Collapsed row: total minutes, fare, transfers, walk metres, and line chips (`PMPML 324`, `Metro Purple`).
3. Expanded row: every leg with boarding stop, departure time, `live` / `scheduled` / `modelled` badge, ride stops, alighting stop, and walking distance to the next leg.
4. Tag pills: **Fastest**, **Fewest transfers**, **Least walking**.
5. Never show a metro leg without the walk/auto leg that connects it to the destination.
6. Selecting a journey sets the map geometry for the whole journey.

### 10.3 UI — desktop

`src/desktop/DesktopPlanResult.tsx` and `src/features/plan/DoorToDoorJourneyCard.tsx` render the same `<JourneyList>` component. Do not fork the markup.

### 10.4 Map

`src/features/map/TransitMap.tsx`:

1. New `JourneyGeometryLayer` that draws `journeys[0].legs[].geometry`:
   - walk: dashed grey
   - bus: `#E4317F`-adjacent accent
   - metro: the line colour (`#7B3F98` / `#27B3E3` / `#E4317F`)
   - auto: amber
2. Replace station-to-station metro segments with polylines from `gtfs_metro.routes[].shape`, served via `GET /api/metro/map` (extend the existing payload).
3. Keep the existing `corridorPath` layer as a fallback only.

### 10.5 Performance guard

- Cache compiled artifacts at module load; never re-read per request.
- Cache walking tables by coordinate for 24 h.
- Target p95 < 150 ms warm. Log a warning above 400 ms.

---

## 11. Phase 5 — Live vehicle fusion

**File:** `server/services/pmpmlLive.ts`

The feed is already returning real headsigns and next-stop names (measured: `299 | Bhosari Terminal | next Bhosari Terminal | eta 15 s`). Do not rebuild it — snap it.

1. The feed's `routeId` is the GTFS `route_id`. Map it through `routesById` (already done at `pmpmlLive.ts:524`); log any unmatched IDs.
2. On module load, build `routeId -> shape` from `gtfs_bus.routesById`.
3. For each live vehicle:
   - project `(lat, lng)` onto its route shape,
   - find the next stop position along the shape,
   - estimate `secondsToNextStop` from remaining shape distance ÷ observed average speed (fall back to 18 km/h),
   - set `nextStopName`, `headsign`, `etaNextStopSec` from that computation.
4. In the planner, at the boarding stop: if a live vehicle on the chosen route is within `2 × frequencyMin` minutes, use its live ETA and set `timeSource: 'live'`; otherwise use the scheduled departure and `timeSource: 'modelled'` (bus) or `'scheduled'` (metro).
5. Never present a live ETA for a route with no matched vehicle.

---

## 12. Phase 6 — Cleanup and deletion

Delete or de-register, in this order. `grep` for remaining references before each removal.

| Remove | Where |
|---|---|
| `searchDirectGtfsRoutes`, `searchNearestCorridorRoutes` | `doorToDoorEngine.ts` |
| `estimateMetroLeg`, `estimateSingleLineFare` | `doorToDoorEngine.ts` (replaced by GTFS fares) |
| `findNearestStations` as a *decision* function | keep only as a UI helper for "nearest station to me" |
| `buildModeRecommendation` if-chain | `doorToDoorEngine.ts` |
| `server/data/pmpml_gtfs_index.json` and all readers | `loadPmpmlIndex`, `pmpmlLive` fallback |
| The `syncTransitData.mjs` GTFS section | `scripts/syncTransitData.mjs` |
| Hardcoded `frequencyText` fallbacks | `syncTransitData.mjs`, `pmpmlLive.ts`, `doorToDoorEngine.ts:2154` |
| 2-point straight-line walk geometry as a primary value | `doorToDoorEngine.ts:1421`, `:1451` |
| Raw GTFS text under `public/` | `public/assets/aistudio/*.txt` |
| Synthetic station exits as the primary path | run the Overpass sync so `osm_pune_transit.json` exists |

**Do not delete:** `pune_metro_network.json`, `pmpml_routes.json`, `pmpml_official_catalog.ts`, the auto fare engine, `liveTrains.ts`.

Add to `package.json`:

```json
"compile:gtfs": "node scripts/compilePmpmlGtfs.mjs",
"bench:plan": "node scripts/benchPlanner.mjs"
```

---

## 13. Testing and verification

### 13.1 New unit tests — `server/services/journeyPlanner.test.ts`

Use `node:test` + `node:assert/strict`. **No network calls** — inject a fake `walkTable`.

1. **Direction correctness** — a synthetic 2-stop route where only the correct direction reverses the stop order is chosen.
2. **Cannot board a departed trip** — `tau[p]` later than the last feasible departure excludes the route.
3. **First catchable departure** — with `departuresMin [600, 620, 640]` and `tau = 615`, the 620 trip is used, not 600.
4. **Transfer penalty** — the journey with fewer transfers wins when total minutes tie.
5. **Closed stop exclusion** — a closed metro stop is never a boarding or alighting stop.
6. **Fare lookup** — a known Purple OD pair returns the exact table value.
7. **Geometry** — every ride leg has ≥ 2 points and length ≥ 1.02 × straight-line distance between its endpoints.
8. **Determinism** — the same inputs at the same clock time produce identical journeys.
9. **No straight-line walking** — a walk leg with `source !== 'estimated'` is never exactly 2 points when distance > 100 m.
10. **Empty network** — returns walk-only rather than throwing.
11. **Route number resolution** — `resolveRoute('324')` returns route IDs `635` and `636`, never `324`.

### 13.2 Existing tests to update, not delete

`server/services/doorToDoorEngine.test.ts`:

- `loadMetroStations: 53 total stations, Pink Line has 19 OPEN and 4 CLOSED` — **keep**, still true.
- `closed Baner Gaon redirects cleanly with warning` — **keep**, verify the warning survives.
- `Hinjawadi Phase 1 -> Savitribai Phule Udyan returns full 5-part plan` — update assertions to the new field values, keep the structural check.
- `resolves real GTFS bus … across random Pune destinations` — assert on `journeys[0].legs` instead of `pmpmlOption.matches`.

Do not weaken a test to make it pass. If a premise is genuinely obsolete, rewrite it with a comment explaining why.

### 13.3 Bench harness — `scripts/benchPlanner.mjs`

1. Runs the 10 spot-check pairs from §14.2 at a **fixed** clock time (weekday 09:30 IST).
2. Prints per pair: lines, board stop, transfer, alight stop, total minutes, fare, transfers, walk metres.
3. Writes `server/data/bench-planner.json` for before/after diffing.
4. Accepts `--time=09:30` and `--date=2026-12-10`.

### 13.4 Manual spot-check protocol

For each pair, at weekday 09:30 IST, compare against the Google Maps app and record:
`lines`, `direction`, `board stop`, `transfer station`, `alight stop`, `total time`.

Score against §1.2 and append a "Rebuild validation" section to `docs/TRANSIT_UPGRADE_PLAN.md`.

### 13.5 CI gates

```bash
npm run compile:gtfs      # artifacts written, summary logged
npm run validate:transit  # exit 0
npm run lint              # tsc --noEmit clean
npm test                  # all suites green
npm run build             # vite build succeeds
npm run bench:plan        # produces bench-planner.json
```

---

## 14. Acceptance checklist

### 14.1 Functional checks

- [ ] `GET /api/pmpml/search?bus=324` → 2 directions, ordered stops, 200
- [ ] `GET /api/pmpml/route/324` → `routeNumber === '324'`, `shape.length > 2`
- [ ] `GET /api/pmpml/route/189` → route 189, not 324
- [ ] `POST /api/plan` with Hinjawadi Phase 1 → Swargate → `structuredPlan.journeys.length >= 1`
- [ ] Every journey's walk legs have real geometry or `source: 'estimated'`
- [ ] No journey alights more than 1.2 km from the destination unless labelled
- [ ] No journey recommends a RATRANI route between 06:00 and 22:00
- [ ] No journey has an access walk longer than `maxAccessWalkMin`
- [ ] The 82-route `pmpmlOption.matches` list is gone; at most 3 journeys are returned
- [ ] App runs with `GEMINI_API_KEY` unset
- [ ] `baner-gaon` still redirects to `aundh` with a warning
- [ ] No `.txt` GTFS source remains under `public/`

### 14.2 Spot-check pairs

| # | Origin | Destination |
|---|---|---|
| 1 | Hinjawadi Phase 1 | Swargate |
| 2 | Wakad Chowk | Kothrud |
| 3 | Baner | Kharadi |
| 4 | Pimple Saudagar | Pune Station |
| 5 | Vanaz | Ramwadi |
| 6 | Katraj | Shivajinagar |
| 7 | Hadapsar | Hinjawadi |
| 8 | Aundh | Camp |
| 9 | PCMC | Swargate |
| 10 | Kothrud | Viman Nagar |

### 14.3 Definition of done

Do not report success because it compiles. Report success when `npm run bench:plan` produces a journey for all 10 pairs, and no journey in the output alights more than 1.2 km from its destination.

---

## Appendix A — Baseline evidence (measured 2026-12-07)

Reproduce with the commands shown. These are the "before" numbers for the diff.

### A.1 Route resolution

```bash
npx tsx -e "import { getPmpmlRouteDetail } from './server/services/pmpmlLive.ts';
const d = getPmpmlRouteDetail('324');
console.log(d?.routeNumber, d?.routeName, d?.stops.length, d?.shape.length);"
```

```
324 -> 189 | Dhangar Vasti → Hadapsar Gadital | 22 stops | 15 shape points   WRONG
635 -> 324 | Hinjawadi Maan Phase 3 → Bhosari Terminal | 44 stops | 66 points
```

### A.2 Bus search

```bash
npx tsx -e "import { findPmpmlBuses } from './server/services/transitEngine.ts';
console.log(findPmpmlBuses({ busNumber: '324' }).data?.matches.length);"
```

```
0
```

### A.3 Full plan, Hinjawadi Phase 1 → Swargate, 2026-12-10 09:30 IST

Origin `18.5983, 73.7125`, destination `18.5018, 73.8636`.

```
status        ok
skipMetro     false
top           metro

metro         Maan - MIDC Circle, Phase II -> Swargate
              pink + purple, 24 stops, 53 min, ₹82
              next departures 09:36 / 09:42 / 09:48     (invented)

first mile    2.3 km / 23 min WALK
              (nearest station is 0.73 km straight-line)

last mile     1,188 m / 16 min walk

direct bus    one_transfer 79>111M 129 min
              one_transfer 77>199 133 min

pmpmlOption   82 matches, alighting at Ghorpade Peth / Lakshminarayan /
              Nehru Stadium / Hirabaag  (0.8–1.4 km PAST Swargate)
              includes RATRANI 1, RATRANI 2, RATRANI 3 at 09:30

mode rec      "bus — Best value: PMPML 15, 207, 235, … (save ₹20)"
```

### A.4 Nearest stations (straight-line)

```
ORIGIN  Maan - MIDC Circle, Phase II  0.73 km  open
        Maan Bus Depot                0.92 km  open
        Maan                          1.33 km  open
        Hinjawadi Phase II - Circle II 1.56 km open

DEST    Swargate                      0.66 km  open
        Mahatma Phule Mandai          1.43 km  open
        Kasba Peth                    2.20 km  open
```

### A.5 Live feed (working — do not regress)

```
source reclaim_live
299 | Bhosari Terminal      | next Bhosari Terminal       | eta  15 s | 53 stops | DOWN
228 | Katraj                | next Bhegde Lawns           | eta 252 s | 87 stops | UP
29  | Alandi                | next Swargate Police Line   | eta  15 s | 50 stops | DOWN
64  | Nda 10 No. Gate       | next Vandevi Karve Road     | eta  15 s | 61 stops | DOWN
15A | Shewalewadi Depot     | next Shewalewadi Depot      | eta  90 s | 56 stops | UP
```

---

## Appendix B — Defect → fix table

| # | File | Line | Defect | Fixed by |
|---|---|---|---|---|
| 1 | `transitEngine.ts` | 792 | `findPmpmlBuses` searches 41 curated routes | §10.1 route-number index |
| 2 | `pmpmlLive.ts` | 787 | `routesById[clean]` resolves IDs before numbers | §7.2 `routeNumberIndex` |
| 3 | `syncTransitData.mjs` | 208-243, 258-264 | Samples 6 trips, drops times, hardcodes frequency | §7.6 single writer |
| 4 | `doorToDoorEngine.ts` | 1537, 2963 | Nearest station by haversine, no viability threshold | §9.2 access/egress |
| 5 | `doorToDoorEngine.ts` | 1678-1705, 1786 | Fare and ride time are constants | §9.4, §9.2 |
| 6 | `doorToDoorEngine.ts` | 1745-1760 | Departures invented; headways contradict data | §9.2 metro trips |
| 7 | `doorToDoorEngine.ts` | 1959-2036 | Ranked by drop-stop proximity; dedupe by route number | §9.2 |
| 8 | `doorToDoorEngine.ts` | 1421, 1451 | 2-point walk geometry | §8.3 |
| 9 | `doorToDoorEngine.ts` | 2790 | Mode recommendation if-chain, never metro | §9.3 |
| 10 | `public/assets/aistudio/` | — | 19.8 MB of GTFS text served publicly | §7.1 move to build source |

---

## Appendix C — Glossary

| Term | Meaning |
|---|---|
| **GTFS** | General Transit Feed Specification — the standard timetable format |
| **RAPTOR** | Round-Based Public Transit Routing — finds earliest-arrival journeys in rounds, where round *k* = journeys with *k* vehicles |
| **Frequency model** | A timetable expressed as "route R runs at these start times, with this running-time profile" rather than one record per trip |
| **Footpath** | A walkable connection between two stops (or the same stop) that is not a transit ride |
| **Access / egress** | The walk from the origin to the first stop, and from the last stop to the destination |
| **Headway** | Time between consecutive vehicles on a route |
| **Pareto set** | Journeys where none is better than another on every criterion |
| **PMPML** | Pune Mahanagar Parivahan Mahamandal Limited — the city bus operator |
| **`timeSource`** | Whether a leg's timing is `live`, `scheduled` (from a timetable), or `modelled` (derived from shape distance at ~20 km/h) |
| **`fareSource`** | Whether a fare is `gtfs` (exact OD table), `stage` (PMPML distance stages), `rta` (auto meter), `free`, or `estimated` |

---

## Appendix D — Handoff notes

Three things determine whether an autonomous agent succeeds with this document.

1. **Give it the repository, not just this file.** The spec references real paths and line numbers. Without the code it will invent structure.

2. **Make it go phase by phase, and stop after each.**

   > "Implement Phase 1 only. Run `npm run compile:gtfs` and `npm run validate:transit`. Show me the artifact sizes and the validation output. Do not start Phase 2."

   Phases 1 and 3 carry almost all the value. If it tries all six at once, it will produce code that compiles and plans incorrectly.

3. **Use §14 as the finish line, not "it compiles."** The bench harness (§13.3) and the 10 OD pairs (§14.2) are the real test.

One caveat to repeat from §4.3: bus `stop_times` are generated from shape distance at ~20 km/h, not official PMPML timetables. The rebuild will get **which bus, which direction, which stops** right — that is the actual bug — but bus ETAs will not match Google minute-for-minute. Every such leg is tagged `timeSource: 'modelled'` so the UI stays honest.
