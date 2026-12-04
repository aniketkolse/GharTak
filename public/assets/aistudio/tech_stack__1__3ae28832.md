# GharTak — Tech Stack

## 1. Philosophy: Google-First, Single-Brain Multimodal
GharTak uses **Gemini AI** as the single multimodal engine for text, Indic voice (Marathi, Hindi, English), and live camera vision. This eliminates multi-vendor SDK glue code, reduces latency, and keeps the entire application within the Google Cloud, Firebase, and Google Maps ecosystem.

---

## 2. Core Platform & AI Stack

| Layer | Primary Technology | Role in GharTak |
| :--- | :--- | :--- |
| **AI Studio & Prototyping** | **Google AI Studio** | Prompt engineering, structured JSON output testing, function-calling validation, and rapid iteration. |
| **Multimodal & Voice AI** | **Gemini 2.5 Flash & Gemini Live API** | Powers **PLAN** (tool-calling trip planner), **GUIDE** (live camera sign reader + Marathi/Hindi/English spoken guidance), **REPORT** (natural language to structured alert), and **Civic Brief** generation. |
| **Database & Real-Time Sync** | **Firebase Firestore** | Stores live commuter reports with **30-minute Native TTL** auto-deletion and `onSnapshot` real-time listeners for instant multi-device map updates. |
| **Security (Zero-Login)** | **Firebase Anonymous Auth + App Check** | Enforces zero-login rider access while preventing bot spam and securing API calls. |
| **Hosting & PWA** | **Firebase Hosting** | Serves the install-free Progressive Web App (PWA) over global CDN with offline caching via Service Workers. |
| **Backend / API Proxy** | **Firebase Functions (2nd Gen) / Google Cloud Run** | Secures Gemini & Google Maps API keys, validates geospatial proximity for reports, and aggregates weekly civic metrics. |
| **Maps & Last-Mile** | **Google Maps Platform** | **Maps JS API** (exit-level pins), **Routes API** (exact driving distance for RTA auto fair-fare calculation), **Places API** (`openNow` lit/open shops near exits for Night Mode). |

---

## 3. Frontend & Open-Source Tooling

| Layer | Technology | Why It Was Chosen |
| :--- | :--- | :--- |
| **Framework** | **React 19 + Vite + TypeScript** | Instant HMR, fast production bundles, strict typing for Gemini schemas and design tokens. |
| **Styling** | **Tailwind CSS + CSS Custom Properties** | Maps directly to the semantic tokens in `DESIGN.md` (`--color-surface-raised`, `--radius-lg`, etc.) with zero runtime overhead. |
| **Icons** | **Lucide React** | Lightweight, high-contrast, WCAG-friendly icons for transit, lifts, autos, and emergency actions. |
| **On-Device Privacy** | **MediaPipe Face Detection (Browser WASM)** | Blurs human faces on-device before any camera frame is sent to Gemini in **GUIDE** mode. |
| **PWA / Offline** | **Vite PWA Plugin (Workbox)** | Caches verified Pune Line 3 station JSON, fares, and Extra Help UI so the app works inside low-signal metro concourses. |

---

## 4. Explicitly Excluded (By Design)
- **No third-party TTS/STT (ElevenLabs, Sarvam AI):** Replaced by Gemini native audio I/O for unified Marathi/Hindi/English voice and camera orchestration.
- **No user account / OTP databases:** Zero-login architecture complies with DPDP Act 2023.
- **No ride-booking or payment gateways:** GharTak informs and protects riders; it does not broker transactions.