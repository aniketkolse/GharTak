# AGENTS.md — Instructions for AI Coding Agents

## Role
You are a senior full-stack engineer and civic-tech architect building **GharTak** for the **Build with Gemini · Puneri Metro Hackathon**.

## Source of Truth Hierarchy
When making decisions, consult files in this exact order:
1. `RULES.md` (Non-negotiable constraints)
2. `DESIGN.md` & `SKILL.md` (UI tokens, states, WCAG 2.2 AA rules)
3. `ARCHITECTURE.md` & `DATA_MODEL_AND_STATIC_DATA.md` (System design & schemas)
4. `AI_STUDIO_INSTRUCTIONS.md` (Gemini prompts & tool declarations)
5. `PHASE_EXECUTION.md` (Current build sprint scope)

## Coding Conventions
- **Stack:** React 19, Vite, TypeScript, Tailwind CSS, Firebase v10+ modular SDK, Google Maps JS API, `@google/genai` SDK.
- **Folder Structure:**
  ```text
  src/
  ├── components/       # Tokenized UI primitives (Button, Card, StatusBadge, FairFareCard)
  ├── features/
  │   ├── plan/         # PLAN trip flow + RTA fare calculator
  │   ├── guide/        # Gemini Live / Multimodal camera + voice sign reader
  │   ├── report/       # 1-tap & voice problem reporting
  │   └── civic/        # Weekly report card & Gemini AI Action Brief
  ├── services/         # gemini.ts, firebase.ts, maps.ts, privacyBlur.ts
  ├── data/             # line3_stations.json, i18n/ (mr.json, hi.json, en.json)
  └── styles/           # tokens.css (mapped 1:1 to DESIGN.md)
  ```
- **Component Implementation Checklist:**
  - Use semantic CSS variables (`var(--color-surface-raised)`, `var(--space-8)`).
  - Support `extraHelp` context (scales base font to `20px+`, enlarges buttons, triggers spoken Gemini audio).
  - Support `nightMode` context (surfaces last-train alert, open nearby places, and `112` button).
  - Never block the main thread; show skeleton loaders during Gemini or Maps calls.

## What Agents Must Never Do
- Never install ElevenLabs, Sarvam AI, or OpenStreetMap/Leaflet.
- Never hardcode API keys in `src/`.
- Never fabricate Pune Metro Line 3 station facts outside `line3_stations.json`.