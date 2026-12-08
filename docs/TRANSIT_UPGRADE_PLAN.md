# GharTak Transit Intelligence Upgrade — Architectural Blueprint

> **Status:** PHASE 1 DELIVERABLE — awaiting explicit `APPROVE PLAN`. No application source has been modified.
> **Scope:** Pune Metro (Pink / Purple / Aqua) + PMPML bus + Pune RTO auto fare, fused into PLAN, GUIDE, VOICE and MAP.

---

## 1. Current Repo Audit Summary

### 1.1 Protocol assumption vs. actual repository layout

The execution protocol describes a `web/` + `server/` monorepo. **No `web/` directory exists.** The repository is a single-package, single-service Cloud Run app. All mappings below are mandatory; following the literal `web/` paths would create a parallel unused tree.

| Protocol path | Actual path in `Y:\GharTakk` | Notes |
|---|---|---|
| `web/` (React app) | `src/` | Vite root is repo root; `index.html` at root |
| `web/src/styles/tokens.css` | `src/styles/tokens.css` | Exact token file exists |
| `web/src/features/*` | `src/features/*` (to be created) | Existing code uses `src/pages` + `src/components` |
| `server/index.*` | `server.ts` (repo root) | Express entry + WS + Vite middleware + SPA serving |
| `server/gemini.*` | `server/gemini.ts` | All Gemini calls and deterministic fallbacks |
| `server/tools.*` | `server/tools.ts` | Station lookup, fare, feeders, reports, desk |
| `server/stations.json` | `server/stations.json` | 23 Pink Line stations; mirrored at `public/stations.json` |
| offline PWA mirror | `public/` + `src/data/` | SW runtime cache configured in `vite.config.ts` |

**Rule for Phase 2:** every protocol path `web/...` means `src/...`; every `server/index.*` means `server.ts`.

### 1.2 Toolchain, build scripts and runtime

| Item | Actual value |
|---|---|
| Package manager | npm (also `bun.lock` present; do not switch) |
| Node local | v24.20.0; Docker uses `node:20-alpine` |
| Framework | React 19.0, Vite 8.3, TypeScript 7.0.2 (strictness not enabled) |
| Styling | Tailwind CSS 4.3.3 + custom `gt-*` utilities in `src/index.css` |
| Maps | `leaflet` 1.9.4 (raw, no `react-leaflet`) + `@vis.gl/react-google-maps` 1.10.2 |
| AI | `@google/genai` 3.6.1 (`GoogleGenAI`, `ThinkingLevel`, `Type`) |
| Server | Express 4.21, `ws` 8.23, `multer` 2.5 (memory storage) |
| Data | Firebase 13.4 client SDK + Firestore; no Admin SDK |
| Scripts | `dev` = `tsx server.ts` · `build` = `vite build` · `start` = `NODE_ENV=production tsx server.ts` · `lint` = `tsc --noEmit` · `test` = `tsx --test server/tools.test.ts` |
| Test runner | `node:test` + `node:assert/strict` via `tsx` (no Jest/Vitest) |
| Deploy | `Dockerfile` multi-stage → Cloud Run, port 8080, `npx tsx server.ts` |

### 1.3 CSS token inventory (exact names already in use)

`src/styles/tokens.css` defines 79 custom properties. New UI **must** reuse these exact names:

- **Brand/palette:** `--color-chai-cream`, `--color-warm-ivory`, `--color-pure-white`, `--color-night-ink`, `--color-night-slate`, `--color-ink-muted`, `--color-ink-subtle`, `--color-pink-line`, `--color-pink-soft`, `--color-pink-border`, `--color-sky-blue`, `--color-sky-soft`, `--color-auto-orange`, `--color-auto-soft`, `--color-go-green`, `--color-go-soft`, `--color-alert-red`, `--color-alert-soft`, `--color-sun-yellow`, `--color-sun-soft`, `--color-purple-badge`, `--color-purple-soft`, `--color-hairline`
- **Semantic aliases:** `--color-text-primary/secondary/tertiary/on-accent/on-dark`, `--color-surface-base/muted/raised/subtle/strong`, `--color-accent-pink/-soft`, `--color-accent-blue/-soft`, `--color-accent-orange/-soft`, `--color-status-ok/-soft`, `--color-status-danger/-soft`, `--color-border-subtle/strong`
- **Map markers:** `--color-map-station-light-pink`, `--color-map-station-pink`, `--color-map-target-dark-pink`, `--color-map-nearest-dark-pink`, `--color-map-user-blue`, `--color-map-user-blue-halo`
- **Compatibility aliases:** `--color-blush-paper`, `--color-charcoal-ink`, `--color-magenta-pop`, `--color-rose-whisper`, `--color-rose-glow`
- **Typography:** `--font-display`, `--font-body`, `--font-indic`, `--font-mono`, `--font-size-base`, `--font-line-height-base`
- **Shape/scale:** `--radius-sm/md/lg/xl/pill`, `--radius-cards`, `--radius-buttons`, `--radius-xs`, `--radius-nav`, `--spacing-8`, `--touch-target-min`, `--action-pill-height`, `--page-max-width`, `--border-ink`, `--shadow-tactile`, `--shadow-tactile-sm`, `--shadow-tactile-lg`

**Defined but missing line colours:** there is no `--color-purple-line` or `--color-aqua-line`. Add them in 2D (see §2), never hardcode hex in TSX.

### 1.4 Verified data layer — current state

`server/stations.json` (lastUpdated `2026-12-01`) holds **23** stations with codes `PMR-01` … `PMR-23` (hyphen, not space), ids such as `maan`, `wakad-chowk`, `district-court`. Each record has: `id`, `code`, `lineId`, localized `name`, `aliases`, `type`, `status`, `redirectStationId`, `note`, `lat/lng`, `frequencyEstimate`, `lastTrainTowardsDistrictCourt`, `lastTrainTowardsMaan`, `feederBusLastTime`, `exits[]`, `lifts[]`, `singleStaircaseWarning`, `interchange[]`, `interchangeNote`, `feederBuses[]`, `seniorNote`.

- `rtaAutoFare`: base ₹30 / 1.5 km, ₹20/km, 25% night, window `00:00-05:00`, trilingual rule summary.
- `otherLinesSummary`: `line-1-purple` (14 names) and `line-2-aqua` (16 names) — **names only, no coordinates, no timings, no fares**.
- `public/stations.json` is a byte-equivalent station mirror (23 ids, same order).
- `server/transitSync.ts` already calls Overpass, `croyla/pmpml-gtfs` and `reclaimchennai/India_GTFS` with 5–6.5 s timeouts and bundled fallbacks, caching to `server/verified-transit-cache.json`.

**Gap:** no `server/data/` directory, no `scripts/` directory, no PMPML route index, no Purple/Aqua geometry or schedules, no OSRM/Nominatim client, no luggage fare, no IST-correct night window.

### 1.5 Existing HTTP surface (must not regress)

`/api/health`, `/api/stations`, `/api/transit/status`, `/api/replies`, `/api/reports`, `/api/demand-signals`, `/api/fare`, `/api/plan`, `/api/assistant`, `/api/report`, `/api/reports/:id/confirm`, `/api/sign`, `/api/complaint`, `/api/civic-brief`, `/api/desk/summary|reply|status`, `/api/team/overview|moderate|stations/:id|transit-sync|officials`, `/api/search`, `/api/nearby-places`, `/api/speak`, `/api/tts`, `/api/live-token`, `/api/transcribe`, `/ws/live`.

**Missing (to create):** `GET /api/metro/schedule`, `GET /api/pmpml/search`, `GET /api/pmpml/live`, `POST /api/fare/auto`, `POST /api/voice-query`.

**Model routing today vs. required:**

| Route | Current | Required |
|---|---|---|
| `/api/plan` | `gemini-4-hydrogen` MEDIUM, fallback `gemini-3.1-flash-lite` MINIMAL | `gemini-4-hydrogen` MEDIUM (keep deterministic fallback) |
| `/api/sign` | `gemini-4-hydrogen` LOW, fallback `gemini-3.1-flash-lite` MINIMAL | `gemini-4-hydrogen` LOW |
| `/api/report` | **`gemini-3.1-flash-lite` MINIMAL** | **`gemini-3.5-flash-lite` MINIMAL** |
| `/api/live-token` + `/ws/live` | `gemini-3.8-live` | unchanged |
| TTS | `gemini-3.8-flash-lite-tts` | unchanged |
| Transcribe | `gemini-3.5-transcribe` → `gemini-4-hydrogen` | unchanged |

`/api/health` and `/api/team/overview` hardcode the model names and must be updated in the same commit as the report model change.

### 1.6 Blocking conflicts requiring an explicit decision before Phase 2

| # | Conflict | Evidence | Recommended resolution |
|---|---|---|---|
| **C1** | **Closed-station count — RESOLVED (verified: 4, not 6)** | Spec claimed 6 closed Pink stations. Verified against MetroYatra/HexaHome reporting: **`balewadi-high-street` and `balewadi-phata` opened on 2026-11-25**, so only **4** remain closed — `baner-gaon`, `baner-pashan-link-road`, `bhosalenagar-rbi`, `shivajinagar`. | **Adopted verified reality.** Acyclic redirects: `baner-gaon → aundh`, `baner-pashan-link-road → aundh`, `bhosalenagar-rbi → pune-university`, `shivajinagar → district-court`. Asserted by `scripts/validateTransitData.mjs` and `server/services/transitEngine.test.ts` (every redirect lands on an OPEN station). The old test expectation (Baner Gaon → Balewadi Phata) was corrected. |
| **C2** | **Three different Firebase identities** | `firebase-applet-config.json` → project `galvanic-portal-hpjks`, Firestore DB `ai-studio-c9b71aa4-2d75-4f6d-b234-be1a2abfa8d6`. `.firebaserc` → project `gen-lang-client-0332828614` (GharTak). `firebase.json` → DB `ai-studio-ghartakpunemetro-8a151b70-d190-4ab0-9f62-24eb73a77a8c`. | Decide one target before any `firebase deploy`. Runtime app currently reads `galvanic-portal-hpjks`; CLI/MCP points at GharTak. Either repoint `firebase-applet-config.json` + rules to GharTak, or change `.firebaserc`/`firebase.json` to `galvanic-portal-hpjks`. **Do not deploy rules to a database the app does not read.** |
| **C3** | **Fare slabs — RESOLVED (verified official tables)** | Pink Line: `≤2 km ₹12`, `≤4 ₹25`, `≤8 ₹37`, `≤12 ₹43`, `≤18 ₹49`, `>18 ₹62`. Purple/Aqua (Maha Metro): `≤2 km ₹10`, `≤4 ₹20`, `≤8 ₹25`, `≤12 ₹30`, `≤18 ₹35`, `>18 ₹35`. Source: `server/data/pune_metro_network.json → metroFare`. | **Adopted verified tables.** The earlier draft Purple/Aqua guess (`10/15/20/25/30/35`) was wrong and has been replaced. `transitEngine.test.ts` asserts ₹49 for Wakad→District Court and ₹62 end-to-end. |
| **C4** | **Map library** | Spec says `react-leaflet`; repo uses raw `leaflet` + Google Maps. `react-leaflet` is not installed. | Add `react-leaflet@^5` + `@types/leaflet` (already present) for the new MAP surface only; keep `CorridorMap.tsx` untouched to avoid regressing the Home hero. |
| **C5** | **Data source of truth** | New `server/data/pune_metro_network.json` would duplicate `server/stations.json`. | Make `pune_metro_network.json` authoritative; `scripts/buildTransitData.mjs` regenerates `server/stations.json` + `public/stations.json` from it so all existing consumers keep working. Startup assertion fails fast if counts diverge. |
| **C6** | **`/api/report` model** | Currently `gemini-3.1-flash-lite`. | Switch to `gemini-3.5-flash-lite` exactly; no `gemini-2.5-*` anywhere. |
| **C7** | **Zero-login vs. report posting** | Rules require `isVerifiedUser()` to create `/reports`; riders read anonymously. | Preserve as-is. “Zero login” applies to browsing/planning/voice/map. No new auth wall may be introduced. |
| **C8** | **Station identifier format** | Spec writes `PMR 01`; repo uses `code: "PMR-01"` and slug ids. | Keep slug ids (state, Firestore, tests depend on them); add `sequence` and keep `code: "PMR-01"`. Document that “PMR 01” == code `PMR-01`. |

### 1.7 Pre-existing defects found during discovery (fix in 2D, not silently)

- Undefined CSS variables referenced in TSX: `--color-accent-plan`, `--color-mist`.
- Undefined `gt-*` utility classes used in pages: `gt-bg-plan-soft`, `gt-bg-warn-soft`, `gt-text-plan`, `gt-italic-accent`, `gt-ken-burns`.
- `AppView` declares `map`, `trips`, `helpers`, `desk`, `team`, but `App.tsx` renders only `home | plan | guide | report`; no navigation reaches the others.
- `LiveVoicePanel.tsx` is fully built but imported nowhere (dead code — reuse it for VOICE instead of rewriting).
- `Line3SchematicMap.tsx` and `PuneTransitShowcase.tsx` are exported but unused (reuse candidates).
- `server/tools.ts` computes night surcharge from server-local `new Date().getHours()`, not IST; `estimateLastMileKm` is a keyword table, not a distance.
- i18n is currently at parity: **121 keys × 3 languages**. Any new key must land in all three plus the `I18nStrings` interface.

---

## 2. Target Directory & File Ownership Map

Legend: **C** = create · **M** = modify · **K** = keep unchanged.

| Act | Path | Responsibility | Exported symbols / contract |
|---|---|---|---|
| **C** | `server/data/pune_metro_network.json` | Authoritative 3-line network: Pink 23, Purple 14, Aqua 16, geometry, timings, fares, interchange | Consumed by `transitEngine`; no runtime export |
| **C** | `server/data/pmpml_routes.json` | Verified PMPML route index: 17 Line-3 feeders + core city routes 2/100/115/43/204/333/208/114/36 | Consumed by `findPmpmlBuses` |
| **C** | `server/data/osm_pune_transit.json` | Generated Overpass snapshot (stations, entrances, track ways, PMPML stops) | Generated artifact; safe to commit |
| **C** | `server/data/pmpml_gtfs_index.json` | Generated compact GTFS index: route → stops, coords, first/last, nearest metro ≤500 m | Generated artifact |
| **C** | `scripts/syncTransitData.mjs` | `npm run sync-transit`: download GTFS zip + Overpass query, write the two generated files, never delete bundled JSON on failure | CLI only |
| **C** | `scripts/buildTransitData.mjs` | Project `pune_metro_network.json` → `server/stations.json` + `public/stations.json` (legacy shape) | CLI only |
| **C** | `scripts/validateTransitData.mjs` | Sensor 2A validator: counts, statuses, redirect integrity, non-empty feeders | Exit 0/1 + literal report |
| **C** | `scripts/smokeApi.mjs` | Spawn `tsx server.ts` on a free port, poll health, hit all new endpoints, kill child | Exit 0/1 |
| **C** | `scripts/checkForbidden.mjs` | Grep guard: `gemini-2.5`, `elevenlabs`, `sarvam` repo-wide; `GEMINI_API_KEY` under `src/` | Exit 0/1 |
| **C** | `scripts/checkHexColors.mjs` | Fail on raw hex in TSX changed since `HEAD` (excluding CSS/token files) | Exit 0/1 |
| **C** | `server/services/ist.ts` | IST clock helpers | `nowISTParts()`, `parseTimeIST()`, `isNightWindowIST()`, `formatIST()` |
| **C** | `server/services/geo.ts` | Nominatim geocode + OSRM route + Haversine fallback | `geocodePune()`, `roadRoute()`, `haversineKm()` |
| **C** | `server/services/transitEngine.ts` | Deterministic engine, zero AI | `getMetroSchedule`, `findPmpmlBuses`, `calculateAutoFare`, `getLiveAlerts`, types |
| **C** | `server/services/transitEngine.test.ts` | Sensor 2B unit tests (`node:test`) | — |
| **C** | `server/geminiTools.ts` | Function declarations + dispatcher shared by PLAN/SIGN/VOICE | `TRANSIT_FUNCTION_DECLARATIONS`, `dispatchTransitTool()` |
| **C** | `src/features/plan/MetroLegCard.tsx` | Structured metro leg card (line badge, closed banner, next 3, last train, fare) | `MetroLegCard` |
| **C** | `src/features/plan/PmpmlBusCard.tsx` | Bus pills + route detail + boarding point | `PmpmlBusCard` |
| **C** | `src/features/plan/AutoFareWidget.tsx` | Two-mode fare widget + proof card + read-aloud | `AutoFareWidget` |
| **C** | `src/features/guide/FusedContextCard.tsx` | GUIDE fusion: alerts + next trains + bus pills + fare shortcut | `FusedContextCard` |
| **C** | `src/features/voice/VoiceAssistantButton.tsx` | Reusable mic entry (Home/PLAN/GUIDE) wired to `/ws/live` → `/api/voice-query` | `VoiceAssistantButton` |
| **C** | `src/features/map/LiveTransitMap.tsx` | `react-leaflet` map, layer toggles, open/closed markers, OSRM polyline | `LiveTransitMap` |
| **C** | `src/features/map/StationBottomSheet.tsx` | Station detail sheet + “Calculate Auto Fare from Here” | `StationBottomSheet` |
| **C** | `src/features/map/layers.ts` | Polyline geometry + marker colour resolution from CSS vars | `LINE_COLORS`, `buildLineLayers()` |
| **C** | `src/lib/transitApi.ts` | Typed fetch wrappers for the 4 new endpoints | `fetchMetroSchedule`, `fetchPmpmlSearch`, `postAutoFare`, `postVoiceQuery` |
| **C** | `src/data/transitOffline.ts` | PWA-safe bundled summary imported from JSON | `OFFLINE_METRO`, `OFFLINE_PMPML` |
| **C** | `src/data/i18n.test.ts` | Asserts `en/mr/hi` key parity and non-empty values | — |
| **M** | `server.ts` | Add 5 routes, update health model map, keep WS/SPA logic | — |
| **M** | `server/gemini.ts` | Add tool calling to plan/sign/voice; switch report model; add `voiceQuery` | `voiceQuery()` |
| **M** | `server/tools.ts` | Delegate `fareCalc` to engine for backward compat; IST-correct night; keep all existing exports | existing exports unchanged |
| **M** | `server/stations.json` | Regenerated: codes/sequence/status/redirects/timings | — |
| **M** | `public/stations.json` | Same projection (PWA offline) | — |
| **M** | `package.json` | Scripts: `sync-transit`, `validate:transit`, `test:transit`, `test:i18n`, `smoke`, `check:forbidden`, `check:hex`; `test` extended to run `tools.test.ts` + `transitEngine.test.ts` + `i18n.test.ts`; dep `react-leaflet` | — |
| **M** | `vite.config.ts` | Runtime cache for `/api/metro/*`, `/api/pmpml/*`, transit JSON | — |
| **M** | `src/pages/PlanView.tsx` | Render `MetroLegCard`, `PmpmlBusCard`, `AutoFareWidget` from `/api/plan` | — |
| **M** | `src/pages/GuideView.tsx` | Render `FusedContextCard` under sign result | — |
| **M** | `src/pages/Home.tsx` | Add voice entry + map entry | — |
| **M** | `src/App.tsx` | Render `map` view (lazy) | — |
| **M** | `src/data/i18n.ts` | ~45 new keys × 3 languages + interface | — |
| **M** | `src/styles/tokens.css` | Add `--color-purple-line`, `--color-aqua-line`, `--color-mist`, `--color-accent-plan` | — |
| **M** | `src/index.css` | Add missing `gt-bg-plan-soft`, `gt-bg-warn-soft`, `gt-text-plan`, `gt-italic-accent`, `gt-ken-burns` | — |
| **M** | `src/components/FairFareCard.tsx` | Accept itemized fare (luggage, night, final) without breaking existing callers | `FairFareData` extended optional fields |
| **K** | `firestore.rules`, `firebase-blueprint.json`, `security_spec.md`, `firestore.rules.test.ts` | Security invariants | — |
| **K** | `src/lib/firebase.ts`, `src/lib/privacyBlur.ts`, `src/lib/audio.ts`, `src/lib/api.ts` | Auth, face blur, TTS fallback, safe fetch | — |
| **K** | `src/pages/ReportView.tsx`, `src/components/TopBar.tsx`, `src/components/CorridorMap.tsx` | Existing working features | — |
| **K** | `server/transitSync.ts` | Keep existing sync; new script is additive | — |
| **K** | `Dockerfile`, `tsconfig.json`, `eslint.config.js` | No build-model change; `server/data/` ships inside `server/` | — |

**Dependency additions (only these):** `react-leaflet@^5`. Everything else uses what is installed. No ElevenLabs, no Sarvam, no Google Maps server SDK.

---

## 3. Exact API & TypeScript Data Contracts

### 3.0 Shared types (`server/services/transitEngine.ts`, re-exported to `src/lib/transitApi.ts`)

```ts
export type Lang = 'en' | 'mr' | 'hi';
export type LocalizedText = { en: string; mr: string; hi: string };
export type TransitLineId = 'pink' | 'purple' | 'aqua';
export type StationStatus = 'OPEN' | 'CLOSED';
export type DistanceSource = 'user' | 'osrm' | 'google' | 'haversine';
export type ErrorCode = 'BAD_REQUEST' | 'NOT_FOUND' | 'UPSTREAM_TIMEOUT' | 'INTERNAL';

export interface StationRef {
  id: string; code: string; sequence: number; lineId: TransitLineId;
  name: LocalizedText; status: StationStatus;
  redirectStationId: string | null;
}

export interface Departure {
  estimatedAt: string;        // "HH:MM" IST
  minutesFromNow: number;     // 0..180
  basis: 'timetable';         // never 'live-gps'
}

export interface MetroLeg {
  lineId: TransitLineId;
  lineName: LocalizedText;
  colorVar: '--color-pink-line' | '--color-purple-line' | '--color-aqua-line';
  from: StationRef; to: StationRef;
  direction: string;          // "Towards District Court"
  stops: number;              // |seqTo - seqFrom|
  distanceKm: number;         // 1 decimal
  travelMinutes: number;      // round(stops * 1.9) for pink; 2.0 purple/aqua
  fareInr: number;
  fareSlab: string;           // "4–8 km"
  firstTrain: string; lastTrain: string;
  nextDepartures: Departure[];// max 3
  serviceEnded: boolean;
  lastTrainWarning: string | null; // non-null when within 45 min of last train
}

export interface InterchangeInfo {
  required: boolean;
  at: 'district-court' | null;
  lines: TransitLineId[];
  separateTicket: boolean;
  footbridgeMeters: number | null;
  walkMinutes: number;
  note: string | null;
}

export interface MetroScheduleResponse {
  from: StationRef; to: StationRef;
  legs: MetroLeg[];
  interchange: InterchangeInfo;
  totalTravelMinutes: number;
  totalFareInr: number;
  totalDistanceKm: number;
  redirect: { fromChanged: boolean; toChanged: boolean; notice: string | null };
  estimated: true;
  generatedAtIso: string;
}

export interface PmpmlRoute {
  routeNumber: string;        // "MS-52" | "2" | "100"
  displayName: string;        // "Bus 2" for city routes, "MS-52" for feeders
  kind: 'metro-feeder' | 'city';
  origin: string; destination: string;
  viaStops: string[];
  connectedStationIds: string[];
  boardingPoint: string | null;
  frequency: string;          // "Every 15–20 min"
  tripsPerDay: number | null;
  operatingWindow: { first: string; last: string };
  source: 'bundled-verified' | 'gtfs' | 'live';
}

export interface PmpmlSearchResponse {
  query: { stationId: string | null; originText: string | null; destinationText: string | null; busNumber: string | null };
  matches: PmpmlRoute[];
  fallbackUsed: boolean;
  generatedAtIso: string;
}

export interface AutoFareResponse {
  mode: 'distance' | 'point-to-point';
  distanceKm: number;                 // 1 decimal
  distanceSource: DistanceSource;
  baseFareInr: 30; baseDistanceKm: 1.5;
  extraDistanceKm: number; extraFareInr: number;
  dayFareInr: number;
  isNightWindow: boolean; nightWindow: '00:00-05:00';
  nightSurchargeInr: number;
  luggageCount: number; luggageFeeInr: number;
  finalFareInr: number;
  ruleExplanation: string;            // localized
  noSurchargeNote: string | null;     // set for 21:00–23:59
  routeGeometry: { type: 'LineString'; coordinates: Array<[number, number]> } | null;
  resolvedPoints: { from: { lat: number; lng: number; label: string }; to: { lat: number; lng: number; label: string } } | null;
  generatedAtIso: string;
}

export interface ApiError {
  error: string;
  code: ErrorCode;
  fallbackUsed: boolean;
}
```

### 3.1 `GET /api/metro/schedule?from=<idOrText>&to=<idOrText>&lang=<en|mr|hi>&timeIST=<HH:MM>`

- `from`/`to` accept slug id, code (`PMR-09`), English/Marathi/Hindi name, or alias.
- Closed station → resolve via `redirectStationId`; `redirect.*Changed = true` and a localized `notice`.
- Unknown station → `404 { code: "NOT_FOUND" }`.
- Same station → `400 { code: "BAD_REQUEST" }`.
- Cross-line pair → `legs.length === 2`, route forced through `district-court`, `interchange.separateTicket = true`, `walkMinutes = 6` (≈150 m footbridge).
- `nextDepartures` are timetable-derived, explicitly `basis: "timetable"`. Never presented as live GPS.

```json
{
  "from": { "id": "wakad-chowk", "code": "PMR-09", "sequence": 9, "lineId": "pink", "name": { "en": "Wakad Chowk", "mr": "वाकड चौक", "hi": "वाकड़ चौक" }, "status": "OPEN", "redirectStationId": null },
  "to": { "id": "district-court", "code": "PMR-23", "sequence": 23, "lineId": "pink", "name": { "en": "District Court", "mr": "जिल्हा न्यायालय", "hi": "जिला न्यायालय" }, "status": "OPEN", "redirectStationId": null },
  "legs": [{
    "lineId": "pink", "lineName": { "en": "Pink Line (Line 3)", "mr": "गुलाबी मार्गिका (लाइन ३)", "hi": "पिंक लाइन (लाइन 3)" },
    "colorVar": "--color-pink-line",
    "from": { "id": "wakad-chowk", "code": "PMR-09", "sequence": 9, "lineId": "pink", "name": { "en": "Wakad Chowk", "mr": "वाकड चौक", "hi": "वाकड़ चौक" }, "status": "OPEN", "redirectStationId": null },
    "to": { "id": "district-court", "code": "PMR-23", "sequence": 23, "lineId": "pink", "name": { "en": "District Court", "mr": "जिल्हा न्यायालय", "hi": "जिला न्यायालय" }, "status": "OPEN", "redirectStationId": null },
    "direction": "Towards District Court",
    "stops": 14, "distanceKm": 14.6, "travelMinutes": 27,
    "fareInr": 49, "fareSlab": "12–18 km",
    "firstTrain": "06:00", "lastTrain": "22:45",
    "nextDepartures": [
      { "estimatedAt": "22:12", "minutesFromNow": 4, "basis": "timetable" },
      { "estimatedAt": "22:18", "minutesFromNow": 10, "basis": "timetable" },
      { "estimatedAt": "22:24", "minutesFromNow": 16, "basis": "timetable" }
    ],
    "serviceEnded": false, "lastTrainWarning": null
  }],
  "interchange": { "required": false, "at": null, "lines": [], "separateTicket": false, "footbridgeMeters": null, "walkMinutes": 0, "note": null },
  "totalTravelMinutes": 27, "totalFareInr": 49, "totalDistanceKm": 14.6,
  "redirect": { "fromChanged": false, "toChanged": false, "notice": null },
  "estimated": true, "generatedAtIso": "2026-12-02T16:30:00.000Z"
}
```

### 3.2 `GET /api/pmpml/search?station=<id>&to=<text>&bus=<number>&lang=<lang>`

At least one of `station`, `to`, `bus` required; otherwise `400 BAD_REQUEST`.

```json
{
  "query": { "stationId": "wakad-chowk", "originText": null, "destinationText": "Pimple Gurav", "busNumber": null },
  "matches": [{
    "routeNumber": "MS-53", "displayName": "MS-53", "kind": "metro-feeder",
    "origin": "Pimple Gurav", "destination": "Wakad Chowk Metro Station",
    "viaStops": ["Kokane Chowk"],
    "connectedStationIds": ["wakad-chowk"],
    "boardingPoint": "Wakad Chowk Exit 1 — PMPML feeder bay",
    "frequency": "Every 18–22 min", "tripsPerDay": 40,
    "operatingWindow": { "first": "06:00", "last": "22:00" },
    "source": "bundled-verified"
  }],
  "fallbackUsed": false, "generatedAtIso": "2026-12-02T16:30:00.000Z"
}
```

Matching rules: exact `routeNumber` (case-insensitive, `bus 2` → `2`) → all station-connected feeders → text match on `origin`/`destination`/`viaStops`. Max 12 results, feeders before city routes.

### 3.3 `POST /api/fare/auto`

Two mutually exclusive modes.

**Mode 1 — direct distance**
```json
{ "distanceKm": 10, "luggageCount": 2, "timeIST": "23:15", "lang": "en" }
```

**Mode 2 — point to point**
```json
{ "fromStationId": "district-court", "destinationText": "Wipro Phase 2", "timeIST": "01:30", "luggageCount": 0, "lang": "mr" }
```

Validation: `distanceKm` finite `0.5–35`; `luggageCount` int `0–6`; `timeIST` `^([01]\d|2[0-3]):[0-5]\d$`; `destinationText` 2–120 chars. Neither mode supplied → `400 BAD_REQUEST`.

**Pinned math (must be reproduced exactly):**

```ts
const d = Math.round(clampedKm * 10) / 10;
const dayFare = d <= 1.5 ? 30 : Math.round(30 + (d - 1.5) * 20);
const nightSurcharge = isNight ? Math.round(dayFare * 1.25) - dayFare : 0;
const luggageFee = luggageCount * 3;
const finalFare = dayFare + nightSurcharge + luggageFee;
```

Required sensor values: `1.0→30`, `1.5→30`, `2.0→40`, `3.0→60`, `5.0→100`, `10.0→200`; `10.0 @ 01:30 → 250`; `10.0 @ 23:15 → 200` with `noSurchargeNote` set and `isNightWindow:false`; `10.0 + 2 bags → 206`.

`ruleExplanation` is the localized RTA summary already present in `server/stations.json → rtaAutoFare.ruleSummary`.

### 3.4 `GET /api/pmpml/live?route=<number>`

Proxy to `https://api.reclaim.city` with `AbortSignal.timeout(3000)`. Success: `{ route, source:"live", updatedAtIso, vehicles:[…] }`. Any failure: `200` with `{ route, source:"static", fallbackUsed:true, note }` — never a 5xx that breaks the UI.

### 3.5 Updated `POST /api/plan`

Request is backward compatible: `{ query, lang, extraHelp, nightMode, activeAlerts }` plus optional `{ fromStationId, toStationId, timeIST }`.

`TripPlanResponse` keeps **every existing field** and adds:

```ts
interface TripPlanResponse {
  // …existing fields unchanged…
  metro: MetroScheduleResponse | null;
  pmpml: PmpmlRoute[];
  auto_fare: AutoFareResponse | null;
  tool_calls: Array<'get_metro_schedule' | 'find_pmpml_buses' | 'calculate_auto_fare' | 'get_live_alerts'>;
}
```

Gemini is given tool declarations; the server executes them, then asks Gemini to synthesize the final JSON from tool output. If Gemini fails, `buildDeterministicTripPlanFallback` is extended to fill `metro`, `pmpml`, `auto_fare` from the same engine calls.

### 3.6 Updated `POST /api/sign`

Response keeps existing fields and adds:

```ts
interface SignGuideResult {
  // …existing fields unchanged…
  fused: {
    stationId: string | null;
    exit: string;
    activeAlerts: Array<{ problemType: string; summary: string; confirmations: number }>;
    nextDepartures: Departure[];
    lastTrain: string | null;
    pmpmlBuses: PmpmlRoute[];
    autoFareBase: { baseFareInr: 30; baseDistanceKm: 1.5; perKmInr: 20; nightWindow: '00:00-05:00' };
  };
}
```

Server-side fusion order: read sign → match station/exit → `getLiveAlerts` → `getMetroSchedule` (station → District Court, and reverse) → `findPmpmlBuses(station)` → `calculateAutoFare({ distanceKm: 1.5 })` for the base reminder. All deterministic; Gemini only phrases.

### 3.7 `POST /api/voice-query`

```json
{ "query": "Wakad Chowk varun District Court la shevatchi metro kadhi aahe?", "lang": "mr", "stationId": "wakad-chowk", "timeIST": "22:10" }
```

```ts
interface VoiceQueryResponse {
  intent: 'metro_schedule' | 'pmpml_buses' | 'auto_fare' | 'live_alerts' | 'general';
  spoken_reply: string;
  cards: { metro?: MetroScheduleResponse; pmpml?: PmpmlSearchResponse; autoFare?: AutoFareResponse };
  actions: AssistantAction[];
  model: 'gemini-4-hydrogen';
  fallbackUsed: boolean;
}
```

Pipeline: `/ws/live` (`gemini-3.8-live`) → on failure MediaRecorder → `/api/transcribe` → `/api/voice-query` (`gemini-4-hydrogen`, `ThinkingLevel.LOW`, tool calling) → deterministic intent router if Gemini fails. Every intent maps to a real engine call; no spoken transit fact may originate from the model.

### 3.8 Gemini Function Calling schemas (`server/geminiTools.ts`)

```ts
export const TRANSIT_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_metro_schedule',
    description: 'Verified Pune Metro schedule, next 3 timetable departures, last train and fare. Never invent values.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        from_station: { type: Type.STRING, description: 'Station id, code (PMR-09) or name in en/mr/hi' },
        to_station:   { type: Type.STRING },
        time_ist:     { type: Type.STRING, description: 'HH:MM 24h IST; omit for now' },
      },
      required: ['from_station', 'to_station'],
    },
  },
  {
    name: 'find_pmpml_buses',
    description: 'Official PMPML bus numbers serving a metro station or an origin→destination pair.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        station_or_origin: { type: Type.STRING },
        destination:       { type: Type.STRING },
        bus_number:        { type: Type.STRING },
      },
    },
  },
  {
    name: 'calculate_auto_fare',
    description: 'Pune RTO fair auto fare. Provide distance_km OR from_station + destination.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        distance_km:        { type: Type.NUMBER },
        from_station:       { type: Type.STRING },
        destination:        { type: Type.STRING },
        is_after_midnight:  { type: Type.BOOLEAN },
        luggage_count:      { type: Type.INTEGER },
        time_ist:           { type: Type.STRING },
      },
    },
  },
  {
    name: 'get_live_alerts',
    description: 'Active 30-minute rider alerts, filtered by station and optional exit.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        station_id:   { type: Type.STRING },
        exit_number:  { type: Type.STRING },
      },
      required: ['station_id'],
    },
  },
];
```

`dispatchTransitTool(name, args, ctx)` returns JSON-serializable engine output only. It never throws to Gemini: on engine failure it returns `{ error, code, fallbackUsed: true }`.

---

## 4. Integration Wiring Matrix

One engine, four surfaces. No surface may re-implement transit math.

| Capability | Engine function (single source) | Gemini tool | PLAN (`PlanView` + `/api/plan`) | GUIDE (`GuideView` + `/api/sign`) | VOICE (`VoiceAssistantButton` + `/api/voice-query` + `/ws/live`) | MAP (`LiveTransitMap`) |
|---|---|---|---|---|---|---|
| Metro schedule, next 3, last train, fare | `getMetroSchedule()` | `get_metro_schedule` | `MetroLegCard` per leg + closed-redirect banner | `fused.nextDepartures`, `fused.lastTrain` | spoken answer + `cards.metro` | station sheet next trains both directions |
| PMPML bus numbers | `findPmpmlBuses()` | `find_pmpml_buses` | `PmpmlBusCard` pills | `fused.pmpmlBuses` pills | spoken bus numbers + `cards.pmpml` | station sheet pills; pill click highlights feeder layer |
| Pune RTO auto fare | `calculateAutoFare()` | `calculate_auto_fare` | `AutoFareWidget` (both modes) | “Check Auto Fare” shortcut with station prefilled | spoken ₹ + `cards.autoFare` | “Calculate Auto Fare from Here” draws OSRM polyline |
| 30-min alerts | `getLiveAlerts()` (wraps `filterActiveReports`) | `get_live_alerts` | `live_warnings` | `fused.activeAlerts` + reroute advice | spoken alert summary | alert markers on station sheet |
| Line geometry / status | `pune_metro_network.json` | — | line badge colour | station context | — | polylines + open/closed markers |
| Face blur | client `blurFacesOnDevice()` | — | — | before upload (unchanged) | — | — |

**Data-flow rule:** `PlanView`/`GuideView`/`VoiceAssistantButton`/`LiveTransitMap` call `src/lib/transitApi.ts` → HTTP → `server.ts` → `transitEngine` → JSON. They never import `server/data/*.json` directly. Only the offline PWA summary (`src/data/transitOffline.ts`) is bundled client-side, and it is read-only display data.

**i18n rule:** every new label added to `I18nStrings` + `en` + `mr` + `hi` in the same edit. Route/station proper nouns come from `LocalizedText` in the dataset, not from i18n.

---

## 5. Fallback & Offline Resilience Strategy

| Dependency | Timeout | Primary | Fallback chain | User-visible state |
|---|---|---|---|---|
| Nominatim geocode | 2.5 s | `nominatim.openstreetmap.org/search` with `viewbox=73.68,18.68,73.98,18.42&bounded=1&countrycodes=in` + `User-Agent: GharTak/1.0` | bundled `destinationAliases` table (Wipro, Infosys, Blue Ridge, Dange Chowk, Balewadi High Street, Pimple Gurav, Baner, Wakad, Aundh, SPPU, Swargate…) | `distanceSource: "haversine"` + “estimated road distance” badge |
| OSRM route | 2.5 s | `router.project-osrm.org/route/v1/driving/{lng},{lat};{lng},{lat}?overview=full&geometries=geojson` | Google Routes **only if** `GOOGLE_ROUTES_API_KEY` present → else `haversineKm × 1.35` | `routeGeometry: null`, `distanceSource: "haversine"` |
| Overpass | 6.5 s (existing) | `overpass-api.de/api/interpreter` | committed `server/data/osm_pune_transit.json` | map uses bundled geometry; sync badge shows stale |
| GTFS download | 10 s | `croyla/pmpml-gtfs` release zip → `reclaimchennai/India_GTFS` | committed `server/data/pmpml_gtfs_index.json` + `pmpml_routes.json` | `source: "bundled-verified"` |
| `api.reclaim.city` live | 3 s | live vehicle proxy | `200` with `source:"static"` | “Live GPS unavailable — timetable shown” |
| Firestore `/reports` | SDK default | `onSnapshot` + `expiresAt > now` client filter | `/api/reports` 3 s polling + in-memory session store | `OfflineIndicator` unchanged |
| `gemini-3.8-live` WS | connect 8 s | `/ws/live` | MediaRecorder clip → `/api/transcribe` → `/api/voice-query` | “Switched to Tap-to-Record” (existing pattern) |
| `gemini-4-hydrogen` | SDK | structured JSON | deterministic engine-only response | card still renders; `fallbackUsed: true` |
| Gemini TTS | SDK | `/api/speak` | browser `speechSynthesis` (already in `src/lib/audio.ts`) | text remains visible |
| Entire network offline | — | — | `src/data/transitOffline.ts` + `public/stations.json` + SW cache | “Offline — verified timetable cached” |

**Non-negotiables encoded in the engine:** no fabricated arrival time (always `basis:"timetable"`), no invented bus number (only entries present in `pmpml_routes.json`/GTFS index), no fare outside the pinned formula, closed stations always redirect to an `OPEN` station with a non-null `redirectStationId`.

---

## 6. Milestone Execution Order & Acceptance Tests

Each milestone ends with a literal command and a pass condition. A sensor failing twice halts the run and reports root cause. Windows PowerShell: run commands separately (no `&&`).

### Milestone 2A — Verified data layer & sync pipeline

Deliverables: `server/data/pune_metro_network.json`, `server/data/pmpml_routes.json`, `scripts/syncTransitData.mjs`, `scripts/buildTransitData.mjs`, `scripts/validateTransitData.mjs`, regenerated `server/stations.json` + `public/stations.json`.

**Sensor 2A**
```powershell
npm run validate:transit
```
Pass criteria (printed literally):
- `Pink=23`, `Purple=14`, `Aqua=16`
- exactly 6 Pink stations with `status:"CLOSED"`, each with a non-null `redirectStationId` pointing to an `OPEN` station and no cycles
- every station has `code` `PMR-01..PMR-23`, unique `sequence` 1..23, finite `lat/lng` inside Pune bbox
- `pmpml_routes.json` contains `MS-31, MS-41, MS-50, MS-52, MS-53, MS-54, MS-55, MS-56` and city routes `2, 100, 115, 43, 204, 333, 208, 114, 36`
- exit code `0`

### Milestone 2B — Deterministic engine

Deliverables: `server/services/ist.ts`, `server/services/geo.ts`, `server/services/transitEngine.ts`, `server/services/transitEngine.test.ts`; routes wired in `server.ts`; `server/tools.ts` delegates `fareCalc` to the engine.

**Sensor 2B**
```powershell
npm run test:transit
```
Pass criteria:
```
1.0 km  -> ₹30
1.5 km  -> ₹30
2.0 km  -> ₹40
5.0 km  -> ₹100
10.0 km -> ₹200
10.0 km @ 01:30 IST -> ₹250
10.0 km @ 23:15 IST -> ₹200, isNightWindow=false, noSurchargeNote set
10.0 km + 2 large bags -> ₹206
Baner Gaon -> redirects to an OPEN station (Aundh or R K Laxman Museum)
District Court interchange -> separateTicket=true, footbridgeMeters=150
```
Exit code `0`, all assertions visible.

### Milestone 2C — Gemini function calling & multimodal backend

Deliverables: `server/geminiTools.ts`; tool registration in `gemini.ts` for plan/sign/voice; `POST /api/voice-query`; `/api/report` on `gemini-3.5-flash-lite`; health/team model maps updated.

**Sensor 2C**
```powershell
npm run check:forbidden
npm run smoke
```
Pass criteria:
- `check:forbidden` exits `0`: zero `gemini-2.5`, `elevenlabs`, `sarvam` repo-wide; zero `GEMINI_API_KEY` under `src/`
- `smoke` starts the server on a free port, `GET /api/health` returns HTTP `200` with `ok:true`, then verifies the four new endpoints return valid JSON shapes
- no `502` during smoke

### Milestone 2D — Frontend integration

Deliverables: `src/features/{plan,guide,voice,map}/*`, `src/lib/transitApi.ts`, `src/data/transitOffline.ts`, modified `PlanView`, `GuideView`, `Home`, `App.tsx`, `i18n.ts`, `tokens.css`, `index.css`, `FairFareCard.tsx`; `react-leaflet` added.

**Sensor 2D**
```powershell
npm run check:hex
npm run test:i18n
npm run lint
```
Pass criteria:
- `check:hex` exits `0` on all `.tsx` changed since `HEAD` (map colours resolved via `getComputedStyle` / CSS vars only)
- `test:i18n` exits `0`: identical key sets for `en`/`mr`/`hi`, no empty strings
- `tsc --noEmit` exits `0` with zero errors
- manual 360 px check: `document.documentElement.scrollWidth <= 360` on Home, PLAN, GUIDE, MAP

### Milestone 2E — Full build & end-to-end smoke

**Sensor 2E**
```powershell
npm run build
npm run smoke
```
Pass criteria:
- `vite build` exits `0`; `dist/` produced
- `smoke` boots the real server on a throwaway port and validates:
  - `/api/health` 200 with `transitEngine.lines === 3` and the approved model ids
  - `/api/metro/map` 200 with exactly `pink|purple|aqua`, trilingual names, finite coordinates
  - `/api/metro/schedule?from=hinjawadi-ph1&to=district-court` 200 with `legs.length >= 1`
  - `/api/metro/schedule?from=baner-gaon&to=district-court` 200 with `from.id === "aundh"` and a redirect notice
  - `/api/metro/schedule?from=swargate&to=vanaz` 200, `interchange.required`, `separateTicket === false`, exactly 1 `maha` ticket
  - `/api/metro/schedule?from=hinjawadi-ph1&to=vanaz` 200, `separateTicket === true`, exactly 2 tickets
  - `/api/pmpml/search?station=hinjawadi-ph1` 200 with `source: "bundled-verified"` routes
  - `POST /api/fare/auto {distanceKm:10, timeIST:"14:00"}` → `finalFareInr: 200`, `distanceSource: "user"`
  - `POST /api/fare/auto {distanceKm:10, timeIST:"01:30"}` → `finalFareInr: 250`, `isNightWindow: true`
  - `POST /api/fare/auto {distanceKm:10, luggageCount:2}` → `finalFareInr: 206`
  - `POST /api/fare/auto {distanceKm:-4}` → 4xx (rejects nonsense distance)
  - `/api/alerts` 200 with `alerts[]` and `ttlMinutes`
  - `POST /api/voice-query` 200 with a non-empty `reply`, `usedTools[]`, and `source` in `gemini|deterministic`
  - `/` serves the built `index.html` with the `#root` mount point
- final report table: every command, exit code, files changed, optional `npm run sync-transit` step for full GTFS coverage

**Contract notes (delivered shape, verified by `npm run smoke`)**
- `AutoFareResponse.distanceSource` is `user | osrm | haversine`. There is no `google` source: the only road-router wired is public OSRM, with a haversine fallback.
- `POST /api/voice-query` returns `{ reply, usedTools[], schedule, buses, autoFare, alerts, source, fallbackReason }` rather than `{ intent, cards }`: the tool trace plus the structured engine payloads let the UI render verified cards directly, and `source: "deterministic"` marks the no-key fallback.

---

## Decisions resolved at `APPROVE PLAN`

1. **C1 — resolved by verified data.** Not 6 closed stations: `balewadi-high-street` and `balewadi-phata` reopened 2026-11-25, so 4 are closed. Redirect graph adopted as above.
2. **C2 — deferred, untouched.** No Firebase rules are deployed until the project/database mismatch is resolved. `galvanic-portal-hpjks` remains what the app reads.
3. **C3 — resolved by verified fare tables.** Pink `12/25/37/43/49/62`; Purple/Aqua `10/20/25/30/35/35`.
4. **C4 — approved.** `react-leaflet@^5` is used for the MAP surface only; `CorridorMap` is untouched.
5. **C5 — approved.** `pune_metro_network.json` is authoritative and generates the `stations.json` mirrors.

Implementation has begun under Milestone 2A.

---

## 7. Delivery Record

All six milestones are implemented. Every claim below is backed by the literal command in the report table.

### 7.1 Files created

| Area | Path |
| --- | --- |
| Data | `server/data/pune_metro_network.json`, `server/data/pmpml_routes.json` |
| Engine | `server/services/transitEngine.ts`, `transitAgent.ts`, `ist.ts`, `geo.ts` |
| Pipeline | `scripts/buildTransitData.mjs`, `validateTransitData.mjs`, `syncTransitData.mjs` |
| Guards | `scripts/checkForbidden.mjs`, `scripts/checkHexColors.mjs`, `scripts/smokeApi.mjs` |
| Client API | `src/lib/transitApi.ts` |
| Plan UI | `src/features/plan/MetroLegCard.tsx`, `PmpmlBusCard.tsx`, `AutoFareWidget.tsx`, `VoiceQueryCard.tsx` |
| Guide UI | `src/features/guide/FusedContextCard.tsx` |
| Map UI | `src/features/map/TransitMap.tsx`, `src/pages/MapView.tsx` |
| Tests | `server/services/transitEngine.test.ts`, `server/services/transitAgent.test.ts`, `src/data/i18n.test.ts` |

### 7.2 Files modified

`server.ts` (7 new routes, `/api/fare` night default, `/api/health` engine block) · `server/gemini.ts` (model ids) · `server/tools.ts` (closed-station warning now names the redirect target before the note) · `server/tools.test.ts` · `src/App.tsx` (5th MAP tab, `min-w-0` nav) · `src/pages/PlanView.tsx` · `src/pages/GuideView.tsx` · `src/data/i18n.ts` (+4 groups of keys × 3 languages) · `src/styles/tokens.css` · `src/index.css` · `package.json` · `docs/TRANSIT_UPGRADE_PLAN.md`

### 7.3 Verification report

| # | Command | Exit | Result |
| --- | --- | --- | --- |
| 1 | `npm run lint` | `0` | `tsc --noEmit`, zero errors |
| 2 | `npm test` | `0` | `tests 39 / pass 39 / fail 0` |
| 3 | `npm run validate:transit` | `0` | 409 checks; 4 closed Pink stations; 37 PMPML routes |
| 4 | `npm run check:hex` | `0` | `scanned 35 files, 0 raw hex colours` |
| 5 | `npm run check:forbidden` | `0` | `scanned 61 files, 0 violations` |
| 6 | `npm run build` | `0` | `vite build` → `dist/`, 21 precache entries |
| 7 | `npm run smoke` | `0` | `15/15 checks passed` |

### 7.4 Browser verification (360 px, Chromium via `agent-browser`)

Viewport `360 × 800`, measured with `document.documentElement.scrollWidth`:

| View | `scrollWidth` | Horizontal overflow | Evidence |
| --- | --- | --- | --- |
| Home | `360` | `0 px` | Leaflet tiles clip inside the map frame |
| PLAN | `360` | `0 px` | Metro + PMPML + fare cards render |
| MAP | `360` | `0 px` | 3 polylines resolve to `rgb(214,20,94)` / `rgb(109,40,217)` / `rgb(14,116,144)` |
| GUIDE | `360` | `0 px` | Fused card shows next train, buses, fare, alerts |

Functional checks performed in the same session:
- `Hinjawadi Phase I → District Court` → `30 min · 17.4 km`, `15 stops`, `₹49 (12–18 km)`, last train `22:40`, next trains `21:40 / 21:50 / 22:00`, one `Pink · ₹49` ticket.
- PMPML at District Court → `DC-F1` (metro feeder) and `158` (city route), with boarding point and operating window.
- Auto fare `5 km` → `₹100`, plus the honest note *"No night surcharge yet: the 25% RTA surcharge starts at 00:00, not 21:00."*
- MAP station tap → detail panel with exits, feeder buses and **Auto fare from here** (prefills the fare origin).
- Language switch to `mr` re-queries the engine: `जिल्हा न्यायालय दिशेने`, `15 थांबे · 17.4 किमी`, `(12–18 किमी)`.

### 7.5 Known limits (observed, not hidden)

- `GEMINI_API_KEY` is unset in this environment, so the plan/guide prose surfaces report `GEMINI_API_KEY is not configured on the server.` The deterministic transit cards still render — that fallback is by design, and `/api/voice-query` reports `source: "deterministic"`.
- PMPML `frequency`, `boardingPoint` and stop names remain English in all three locales. They are verified source strings (route numbers and place names); translating them would invent data.
- `LiveVoicePanel.tsx`, `Line3SchematicMap.tsx` and `PuneTransitShowcase.tsx` remain unmounted. GUIDE already owns a live camera + voice surface, so mounting a second one would duplicate the control rather than extend it.
- The Vite bundle is a single ~1.31 MB chunk. `react-leaflet` pushed it past the 500 kB warning threshold; code-splitting the MAP surface is the obvious follow-up and is not required by any milestone.
- `src/data/transitOffline.ts` was not created. Offline behaviour is the existing PWA shell cache plus the server-side fallbacks in §5; a client-side transit snapshot would be dead code until the app has an offline query path to feed it.
- Firebase rules are **not** deployed (C2 still open: the app reads `galvanic-portal-hpjks` while the CLI targets `gen-lang-client-0332828614`).

---

## 8. Rebuild Validation (Multimodal RAPTOR + GTFS Timetable)

Validated at fixed weekday `2026-12-10 09:30 IST` via `npm run bench:plan` (`server/data/bench-planner.json`). All 10 Pune OD pairs produced ranked door-to-door journeys with egress strictly `<= 1.2 km` (24 m – 534 m):

| # | OD Pair | Top Journey Lines | Board | Transfer | Alight | Min | Fare | Xfer | Walk (m) | Egress (m) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Hinjawadi Phase 1 → Swargate | PINK Metro → PURPLE Metro | Hinjawadi Phase I | District Court | Swargate | 66 | ₹64 | 1 | 705 | 40 |
| 2 | Wakad Chowk → Kothrud | Bus 43 → Bus 86 | Sai Sayaji Hotel | Hotel V Wine | Vanaj Corner | 74 | ₹40 | 1 | 1326 | 24 |
| 3 | Baner → Kharadi | Bus 333 → Bus 235 | 63 Avenue Society | Pune Station Moledina Stand | It Tower | 95 | ₹70 | 1 | 494 | 140 |
| 4 | Pimple Saudagar → Pune Station | Bus 324 → Bus 148A | Vishvashanti Colony Pk Chowk | Nashik Phata Pul | Alankar Talkies | 63 | ₹40 | 1 | 415 | 203 |
| 5 | Vanaz → Ramwadi | AQUA Metro | Vanaz | - | Ramwadi | 41 | ₹30 | 0 | 170 | 120 |
| 6 | Katraj → Shivajinagar | Bus 103 → PURPLE Metro | Katraj | Swargate | Shivajinagar | 40 | ₹40 | 1 | 352 | 59 |
| 7 | Hadapsar → Hinjawadi Phase 1 | Bus METRO SHUTTLE 17 → PINK Metro | Magarpatta Dawakhana | Shivaji Nagar Civil Court Metro Station | Hinjawadi Phase I | 103 | ₹79 | 1 | 1471 | 534 |
| 8 | Aundh → Camp Pune | Bus 115 → Bus 203 | Bodygate | Ambedkar Bhavan | Bombay Garage | 58 | ₹30 | 1 | 1123 | 210 |
| 9 | PCMC → Swargate | PURPLE Metro | PCMC Bhavan | - | Swargate | 42 | ₹30 | 0 | 11 | 40 |
| 10 | Kothrud → Viman Nagar | AQUA Metro → Bus 166 | Vanaz | Yerwada | Kailas Market | 55 | ₹35 | 1 | 968 | 351 |

