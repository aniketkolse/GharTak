# GharTak — System Architecture

## 1. High-Level Architecture Diagram

```text
+-------------------------------------------------------------------+
|                   RIDER PHONE (PWA - React/Vite)                  |
|  [PLAN] [GUIDE (Cam+Mic)] [REPORT] | [Extra Help] [Night Mode]    |
|  - MediaPipe On-Device Face Blur                                  |
|  - Service Worker (Offline line3_stations.json)                   |
+-------------------+-------------------------+---------------------+
                    | HTTPS / WSS             | Firestore SDK (onSnapshot)
                    v                         v
+-----------------------------------+   +---------------------------+
|  CLOUD RUN / FIREBASE FUNCTIONS   |   |    FIREBASE FIRESTORE     |
|  - Gemini API Proxy & Ephemeral   |   |  - /reports (30-min TTL)  |
|    Live Session Token Issuer      |   |  - /demand_signals        |
|  - Proximity & Spam Validator     |   |  - /weekly_aggregates     |
|  - Civic Action Brief Generator   |   |  - Anonymous Auth + AppCk |
+--------+-----------------+--------+   +---------------------------+
         |                 |
         v                 v
+------------------+  +---------------------------------------------+
| GOOGLE AI STUDIO |  |            GOOGLE MAPS PLATFORM             |
| (Gemini 2.5 /    |  |  - Maps JS API (Station & Exit Pins)        |
|  Gemini Live)    |  |  - Routes API (Driving km -> RTA Auto Fare) |
| - Voice I/O      |  |  - Places API (openNow shops for Night Mode)|
| - Vision OCR     |  +---------------------------------------------+
| - Tool Calling   |
+------------------+
```

## 2. Core Data Flows

### A. PLAN Flow (Grounded Tool-Calling)
1. Rider speaks or types in Marathi/Hindi/English (e.g., *"Wipro Phase 2 la 9:30 paryant jaychay"*).
2. Gemini parses intent and invokes tools:
   - `getStationInfo(query)` -> reads verified `line3_stations.json` (detects closed stations like Baner Gaon and redirects to Balewadi Phata).
   - `getLiveExitAlerts(stationId)` -> queries active Firestore `/reports` (`expiresAt > now`).
   - `calculateLastMileFare(exitCoords, destCoords)` -> calls Google Maps Routes API + Pune RTA formula.
3. Gemini returns a structured JSON card + optional spoken audio summary.

### B. GUIDE Flow (Context-Aware Spatial Fusion)
1. Rider opens **GUIDE** and points rear camera at a station sign, exit board, or ticket machine.
2. Client blurs any detected faces locally via MediaPipe WASM.
3. Frame + user's GPS + active Firestore exit alerts are sent to **Gemini Live / Gemini 2.5 Flash**.
4. Gemini reads the sign, fuses live exit alerts (*"Exit 2 has no autos right now—take the Exit 1 feeder bus"*), and speaks back in the user's chosen language.

### C. REPORT -> Live Reroute Loop
1. Rider taps a 1-tap chip (`No autos`, `Lift broken`, `Bus late`) or speaks a problem.
2. Backend checks proximity to the station and writes to Firestore `/reports` with `expiresAt = now + 30m`.
3. Firestore `onSnapshot` pushes the update in `< 1s` to all nearby riders' `TODAY` cards and live map pins.
4. Repeated queries in `PLAN` also increment `/demand_signals` to solve the Day-1 cold-start problem.

### D. Civic Weekly Report Card
1. Aggregated, anonymized counts (zero PII) populate `/weekly_aggregates`.
2. City operators (Metro, PMPML, PMC) click **"Generate AI Action Brief"** -> Gemini synthesizes root-cause patterns and agency-specific action items.