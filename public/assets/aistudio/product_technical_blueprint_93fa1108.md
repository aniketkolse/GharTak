# GharTak — Complete Product & Technical Blueprint

## 1. Problem Statement
**"Metro takes you to the station. GharTak helps you get home."**
Commuters on Pune Metro Line 3 (Pink Line) face fragmented last-mile reality: closed stations (Baner Gaon), single-staircase/broken lifts, confusing English signage, separate ticketing at District Court, sudden auto shortages, and overcharging—especially for first-time riders, senior citizens, and women travelling late.

## 2. The Core Flywheel
1. **Plan:** Rider speaks/types destination -> gets verified open station, exit, fair auto fare, and live warnings.
2. **Guide:** Rider points camera at station sign -> Gemini reads it aloud in Marathi/Hindi/English and fuses live exit alerts.
3. **Report:** Rider answers *"Autos here? Yes/No"* in 1 tap (3 seconds) -> pin appears on live map for 30 minutes.
4. **Reroute & Fix:** Next rider is rerouted to the feeder bus; aggregated anonymized counts generate a weekly **AI Civic Action Brief** for Metro/PMPML/PMC.

## 3. Persona Consolidation (Zero Scope Bloat)
Instead of 6 separate apps, one unified 3-button UI adapts via two smart toggles:
- **Default Mode:** First-time & Daily riders (`TODAY` card + `PLAN` + `REPORT`).
- **Extra Help Toggle:** Senior citizens & low-vision/non-English riders (large typography, lift-first routing, auto-spoken Gemini voice, `GUIDE` camera).
- **Night Mode (Auto after 9 PM or manual toggle):** Women travelling late (last-train countdown, Google Maps `openNow` nearby shops, RTA night-fare rules, `112` emergency button).

## 4. API & Module Contracts
- `POST /api/plan` -> `{ query, lang, extraHelp, nightMode, userCoords }` -> Structured Plan JSON + audio.
- `WSS /api/guide-live` (or `POST /api/guide-frame`) -> `{ imageBase64Blurred, stationId, lang, extraHelp }` -> Spoken guidance + text overlay.
- `POST /api/report` -> `{ stationId, exit, problemType, userCoords }` -> Writes 30-min TTL Firestore doc.
- `POST /api/civic-brief` -> Reads `/weekly_aggregates` -> Returns Gemini agency-by-agency action brief.