---
name: ghartak-build-with-gemini-puneri-metro
description: Implementation-ready design system, Gemini multimodal engineering, and Pune Metro Line 3 domain rules for GharTak. Use when building UI components, Gemini prompts, Firestore schemas, or accessibility checks.
---

# GharTak · Build with Gemini · Puneri Metro Hackathon

## Mission
Deliver an implementation-ready, WCAG 2.2 AA accessible, Google-first multimodal web app and civic dashboard for Pune Metro Line 3 riders.

## Design Foundations (Mandatory Tokens)
- **Font:** `Google Sans Flex-f0be83ebfcdb2c3b, Arial, system-ui, sans-serif` (`base: 16px`, `lineHeight: 25.6px`)
- **Text Colors:** `primary: #1f1f1f`, `secondary: #646464`, `tertiary: #1e1e1e`, `inverse: #3c4043`
- **Surfaces:** `base: #000000`, `muted: #f3f6fb`, `raised: #ffffff`, `strong: #ffd427`
- **Spacing:** `4px, 6px, 8px, 10px, 12px, 13px, 14px, 16px`
- **Radius & Shadow:** `20px, 22px, 24px, 28px, 50px, 999px` | `rgba(30, 30, 30, 0.08) 0px 1px 2px 0px`

## Engineering & Domain Skills
1. **Grounded Gemini Orchestration:** Always pair Gemini 2.5 Flash / Gemini Live with `line3_stations.json` tool calls so schedules and fares are never hallucinated.
2. **Spatial Fusion (`GUIDE`):** Combine blurred camera frames + GPS + active 30-minute Firestore alerts into a single spoken Marathi/Hindi/English direction.
3. **Ephemeral Civic Data:** Stamp all Firestore `/reports` with `expiresAt = now + 30m` and enforce zero-login Anonymous Auth + App Check.
4. **WCAG 2.2 AA Enforcement:** Every component must define `default`, `hover`, `focus-visible`, `active`, `disabled`, `loading`, and `error` states, with keyboard/touch parity and `Extra Help` scaling.