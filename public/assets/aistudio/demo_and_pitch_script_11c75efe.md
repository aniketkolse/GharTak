# GharTak — 2-Minute Live Demo & Judging Script

## Tagline
**"Metro gets you to the station. GharTak gets you home."**

## 2-Minute Demo Storyboard

| Time | Beat | What Happens on Screen | Tech Highlighted |
| :--- | :--- | :--- | :--- |
| **0:00 – 0:15** | **The Problem** | Show Pune Line 3 station exit confusion: closed stations, no autos, English-only signs. | Hyper-local Pune Line 3 research |
| **0:15 – 0:45** | **PLAN in Marathi** | Rider taps `PLAN` and speaks Marathi (*"Mala Wipro Phase 2 la 9:30 paryant jaychay"*). App warns Baner Gaon is closed, routes via Balewadi Phata, and shows the **₹60 RTA Fair Fare Card**. | Gemini Function Calling + Verified JSON + Google Maps Routes API |
| **0:45 – 1:25** | **Hero Moment: Live Loop + Context-Aware GUIDE** | Split-screen: Phone A taps `No autos at Exit 2`. Within 1 second, Phone B points its camera at an **Exit 2 sign**. Gemini reads the sign, sees the live Firestore alert, and speaks in Marathi: *"Exit 2 has no autos right now—take the Exit 1 feeder bus."* | Gemini Live / Multimodal Vision + Voice + Firebase Firestore `onSnapshot` |
| **1:25 – 1:45** | **Extra Help & Night Mode** | Toggle `Extra Help` (big text, lift-first) and `Night Mode` (last train 10:30 PM, open shops via Places API, `112` button). | WCAG 2.2 AA Design System + Google Maps Places API |
| **1:45 – 2:00** | **AI Civic Dispatch** | Open Weekly Report Card, click **"Generate AI Action Brief"** -> Gemini outputs actionable Metro/PMPML fixes. End on tagline. | Closed-loop civic impact + DPDP privacy (30-min TTL, no login) |

## Backup Plan
Keep a 1080p screen-recorded backup of the exact 2-minute flow in case venue Wi-Fi or mobile 4G drops during live judging.