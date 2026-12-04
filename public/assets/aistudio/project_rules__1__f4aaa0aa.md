# GharTak — Non-Negotiable Engineering & Product Rules

Every contributor and AI coding agent **must** follow these rules without exception.

## 1. Product & Trust Rules (The 7 Promises)
1. **Zero Login:** The app **must** open directly into the home screen (`PLAN`, `GUIDE`, `REPORT`). Never add a login wall, phone number prompt, or sign-up form.
2. **Zero AI Hallucination on Schedules:** Gemini **must never** invent train timings, station open/closed statuses, or auto fares. All schedules and fares **must** be retrieved from `src/data/line3_stations.json` via tool calls.
3. **30-Minute Ephemeral Reports:** Every crowd report **must** carry an `expiresAt` timestamp (`createdAt + 30 minutes`) and **must** be filtered out of the UI and auto-deleted by Firestore TTL after 30 minutes.
4. **On-Device Privacy:** Camera frames in `GUIDE` mode **must** never be saved to Firestore or Cloud Storage. Human faces **must** be blurred client-side before transmission.
5. **Honest Estimates:** Always display train frequency as estimates (e.g., *"about every 5–8 min"*), never fake exact arrival countdowns.
6. **User-Sent Complaints:** GharTak drafts civic complaints; the rider **must** review and send them from their own email/X client.
7. **Safety Disclaimer:** Night Mode and Extra Help screens **must** display a clear `112` emergency action and state that GharTak provides information, not a safety guarantee.

## 2. Technical & Security Rules
- **No Exposed Keys:** Gemini API keys **must** stay on the backend (Cloud Run / Firebase Functions) or use ephemeral tokens for Gemini Live.
- **Strict TypeScript:** No `any` types in API contracts, Firestore models, or Gemini function schemas.
- **Graceful Degradation:** If Gemini Live WebSocket drops or mic/camera permissions are denied, the UI **must** fall back seamlessly to one-shot photo capture + text input.
- **Offline First for Static Data:** `line3_stations.json` **must** be bundled and cached via Service Worker.

## 3. UI & Accessibility Rules (WCAG 2.2 AA)
- **Semantic Tokens Only:** Components **must** use semantic tokens defined in `DESIGN.md`—never raw hex values.
- **Full State Coverage:** Every interactive component **must** implement `default`, `hover`, `focus-visible`, `active`, `disabled`, `loading`, and `error` states.
- **Keyboard & Touch:** Minimum touch target size **must** be `48px × 48px` (`56px × 56px` when **Extra Help** is enabled).
- **Trilingual Parity:** Every user-facing string **must** exist in Marathi (`mr`), Hindi (`hi`), and English (`en`).