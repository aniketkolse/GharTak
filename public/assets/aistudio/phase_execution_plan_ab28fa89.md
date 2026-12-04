# GharTak — Rapid Phase Execution Plan (2-Hour Build Sprint)

## Phase 0: Setup & Foundations (0:00 – 0:20)
- [ ] Initialize React + Vite + TypeScript + Tailwind CSS project.
- [ ] Configure Firebase project (Firestore with 30-min TTL on `expiresAt`, Anonymous Auth, Hosting).
- [ ] Add `src/styles/tokens.css` from `DESIGN.md` and `src/data/line3_stations.json`.
- [ ] Seed 3 realistic live reports in Firestore so the `TODAY` card is active immediately.

## Phase 1: Core UI, PLAN & REPORT Loop (0:20 – 0:55)
- [ ] Build Home Screen: `TODAY` live alerts card + 3 pill buttons (`PLAN`, `GUIDE`, `REPORT`) + Language (`mr/hi/en`) + `Extra Help` toggle.
- [ ] Wire `PLAN` to Gemini 2.5 Flash with `get_station_info`, `get_live_alerts`, and `calculate_fair_auto_fare` (Google Maps Routes API).
- [ ] Render the **Fair Fare Proof Card** with RTA breakdown.
- [ ] Wire `REPORT` 1-tap chips (`No autos`, `Lift broken`, `Bus late`, `Overcharging`) to Firestore with `expiresAt = now + 30m` and verify `< 1s` `onSnapshot` sync across two tabs/phones.

## Phase 2: Gemini Voice & Camera GUIDE (0:55 – 1:30)
- [ ] Connect mic + rear camera stream to **Gemini Live API** (with one-shot camera snapshot + `gemini-2.5-flash` fallback).
- [ ] Add client-side face blur (`privacyBlur.ts`) before frame transmission.
- [ ] Fuse camera sign reading with live Firestore exit alerts so Gemini speaks a live reroute in Marathi/Hindi/English.

## Phase 3: Civic Brief, Night Mode & Deploy (1:30 – 2:00)
- [ ] Add **Night Mode** strip (last train time + Google Maps Places `openNow` count near exit + `112` button).
- [ ] Add **Civic Report Card** modal with 1-click **"Generate AI Action Brief"** (Gemini summary of active/weekly reports).
- [ ] Deploy to **Firebase Hosting** (`firebase deploy`), test end-to-end on a real mobile phone, and verify WCAG 2.2 AA focus & contrast.