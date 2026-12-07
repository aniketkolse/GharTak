# 🚆💥 GHARTAK 💥🚆

### Metro gets you to the station. **GharTak gets you home.**

![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Installable-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white)
![Zero Login](https://img.shields.io/badge/Zero--Login-100%25-brightgreen?style=for-the-badge)

```
   ┌──────────────────────────────┐
   │  ◉ ◉ ◉ ◉ ◉ ◉ ◉ ◉ ◉ ◉ ◉ ◉   │   ← you, finally going home
   └─╥──────────────────────────╥─┘
     ╨          T A K U          ╨      your pocket metro buddy
  ══════════════════════════════════
```

> **Zero login. Zero phone number. Zero nonsense.**
> Just you, Pune Metro, PMPML buses, and a brutally honest trip plan — in **English, मराठी, or हिंदी**.

---

## ⚡ TL;DR

GharTak is a zero-login commuter sidekick for Pune. Tell it where you're going (speak or type), and it builds a complete **door-to-door** plan: walk → auto/bus → Metro → bus/auto → walk. Live map, live crowd reports that expire in 30 minutes, fair auto fares, and a camera that reads station signs out loud. On **every screen size** — phone, tablet, mobile "Desktop site" mode, and full desktop.

---

## 🔥 What's Inside

### 🗣️ Metro AI — just say where
Tap the mic and talk like a normal human: *"Take me to Shivajinagar."* Metro AI (a.k.a. **Taku** 🚆) understands Pune places, verifies open stations, and returns a full Metro + PMPML + auto plan. Typing works too, obviously.

### 🧭 Trip Mode — the step-by-step drawer
Hit **Start Trip** and the live navigation drawer takes over: first mile, platform, stops, exit gate, last mile — for Metro, **Direct Bus**, and auto modes alike. Finish with **End Trip** and you land right in **My Trips**, where the trip waits as a recent trip.

### 🗺️ Live Map — the whole city, moving
All three corridors (Pink, Purple, Blue/Aqua), trains tracked live (GTFS-RT when configured, timetable-projected otherwise), and **live PMPML buses** crawling across Pune in real time.

### 📸 Guide Camera — signs, but make it accessible
Point your camera at an English station board, exit map, or notice. Faces are **blurred on-device** before anything leaves your phone, and Metro AI reads the next step aloud in your language. Frames are never stored. Ever.

### 🚨 30-Minute Crowd Reports — news with an expiry date
No autos? Lift broken? Bus late? Overcharging? Dark exit? Report it in about **3 seconds**. It shows on the map for **30 minutes**, then vanishes into the void. No name kept. No account. Gone.

### 🛡️ The Anti-Fake-Report Shield
Anonymous systems attract fake reports, so we got *creative*:

1. 📍 **Real proximity check** — the server recomputes your GPS distance to the station (≤500 m = verified). Lying in the request? Ignored.
2. ⏱️ **Rate limits** — 5 reports per device per 10 minutes, cooldown between submissions.
3. 👯 **Duplicate suppression** — re-reporting the same issue from the same device corroborates the original instead of spamming new copies.
4. ✅ **One "Me too" per device** — confirmations can't be farmed by tapping repeatedly; an unverified report only becomes trusted after a *second distinct device* confirms it.
5. 🤖 **AI plausibility gate** — gibberish and spam never make it to the map.

Can a determined human with fake GPS still fool it? Sure. But now fakes are slow, labelled, capped, and can't manufacture their own credibility. That's the whole game. 🎯

### ⭐ Helper Points — karma, gamified
Every helping action earns **+10 pts**: sending a report, confirming one ("Me too"), or marking autos available.

| Badge | Points | Title |
|---|---|---|
| 🌱 New Helper | 0+ | Just started. Legend in training. |
| 🤝 Commute Buddy | 100 | The city knows your name (not your number). |
| 🦸 Exit Hero | 250 | Stations fear and respect you. |
| 👑 Line Legend | 400 | Basically a Pune Metro landmark now. |

Your points, level, progress, and **every report you've ever sent** live under **Settings → Your impact** — saved only on your device.

### ❤️ My Trips — your travel memory
- **Recent trips** (up to 5): Go again, **Save** them, or **Delete** them.
- **Saved daily trips** for your office/college run — one tap to plan.
- A big honest **REPORT** button at the bottom for *any* problem, not just autos.

### 💸 Fair Auto Fare — no more "sir, meter kharab hai"
Full RTA meter math (₹30 for the first 1.5 km, ₹20/km after, +25% night rule strictly 12–5 AM) with a 1-tap Marathi audio-proof card to show the driver. Overcharging fear: significantly reduced.

### 🌍 Three languages, zero friction
Full **English / मराठी / हिंदी** throughout — including voice. Switch anytime from onboarding, Settings, or the desktop sidebar.

---

## 📏 One App, Every Screen

| Screen | Width | Layout |
|---|---|---|
| 📱 Phone | < 768px | Full-bleed app, bottom navigation |
| 📱💻 Phone in "Desktop site" mode / Tablet | 768–1023px | Compact sidebar + fluid content (no more phone-floating-in-the-middle) |
| 🖥️ Desktop | ≥ 1024px | Full sidebar, dashboard grids, floating map cards |

Mobile stays mobile. Tablet stops being a big phone. Desktop stops being a stretched phone. Everyone wins. 🏆

---

## 🧰 Tech Stack

| Layer | Weapons of choice |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4 |
| Maps | Leaflet + Google Maps |
| Backend | Express (TypeScript via `tsx`), WebSockets for live voice |
| AI | Google Gemini (trip planning, sign reading, report parsing) |
| Data | Firestore (official replies sync), GTFS/PMPML open feeds |
| PWA | Installable, offline indicator, service worker |

---

## 🚀 Run It Locally

```bash
# 1. install the arsenal
npm install

# 2. drop your keys in .env (see table below)
cp .env.example .env        # Windows: Copy-Item .env.example .env

# 3. unleash it
npm run dev                 # http://localhost:3000
```

Production & checks:

```bash
npm run build    # vite production bundle
npm run lint     # tsc --noEmit typecheck
npm test         # transit engine + i18n test suites
npm run smoke    # API smoke checks
```

---

## 🔑 Environment Variables

| Variable | Required? | What it's for |
|---|---|---|
| `GEMINI_API_KEY` | **Yes** (for AI routes) | Trip planning, sign reading, report parsing, live voice |
| `VITE_GOOGLE_MAPS_API_KEY` | No | Google Maps + Places autocomplete |
| `GTFS_RT_FEED_URL` / `GTFS_RT_API_KEY` | No | Real GTFS-RT metro positions (blank = timetable-projected tracker) |
| `PMPML_LIVE_API_URL` | No | Live PMPML vehicle feed (blank = bundled verified routes) |
| `VITE_FIREBASE_*` / `VITE_FIREBASE_VAPID_KEY` | No | Firestore sync + web push |
| `PORT` | No | Server port (default `3000`) |

Without `GEMINI_API_KEY`, AI routes fail loudly instead of hallucinating answers — by design. 🔇

---

## 🗂️ Project Structure

```
src/
  pages/        screens (Home, Plan, LiveMap, MyTrips, Report, Settings...)
  components/   BottomNav, DesktopRiderSidebar, ActiveTripDrawer, MetroAiOverlay...
  context/      AppContext — the big brain (state, trips, reports, points)
  lib/          api, distance, deviceId, helperLevel, transitApi...
  data/         i18n (EN/MR/HI) + transit datasets
server.ts       Express API + WebSocket live voice
server/         Gemini, transit + door-to-door engines, tools
scripts/        data build/sync/validate + smoke checks
```

---

## 🔒 Privacy, The Boring-But-Important Bit

- **Zero login for riders.** No email, no phone, no Aadhaar cosplay.
- Reports carry **no name** and expire in 30 minutes.
- The anonymous device ID is a random UUID on your phone — used only to rate-limit abuse, erased by **Clear all local data**.
- Camera faces are blurred **on-device**; images are never stored.
- Granular DPDP consent toggles live in **Privacy & Security**.

---

## 🤝 Contributing

Fork it. Branch it. Break nothing. `npm run lint` + `npm test` before you open that PR. Pune's commuters thank you in advance. 🙏

Official desks exist too — City Desk and Team Console portals live at `/desk/login` and `/team` (for verified officials; riders never need them).

---

## 🚆💨

**Metro gets you to the station. GharTak gets you home.**

*Built for Pune's daily warriors — the ones standing at Hinjawadi at 9 PM, manifesting an auto. We see you. This one's for you.*
