# GharTak & TheyDo Unified UI/UX Design System Specification

## 1. Executive Summary & Design Vision
GharTak is a zero-login multimodal civic transit assistant and rider companion for Pune Metro Line 3 (Pink Line). The design system combines **TheyDo editorial warmth** (warm blush paper canvas, editorial serif headlines, precise magenta accents) with **Google Material 3 accessibility** and **high-contrast transit ergonomics** designed for senior citizens, non-English speakers, and commuters navigating station exits in under 20 seconds.

---

## 2. Color Palette & Semantic Tokens

### 2.1 Surfaces & Canvas
| Name | Hex Value | CSS Variable | Purpose |
| :--- | :--- | :--- | :--- |
| **Blush Paper / Chai Cream** | `#fce7f3` / `#fffbf0` | `--color-blush-paper` / `--color-chai-cream` | Primary page canvas, hero washes, and background blocks. |
| **Pure White** | `#ffffff` | `--color-pure-white` | Card surfaces, modals, elevated containers, button text on dark fills. |
| **Night Ink / Charcoal** | `#131110` / `#1f1f1f` | `--color-night-ink` | Primary body text, filled primary-action buttons. |

### 2.2 Brand Accents & Transit Lines
| Name | Hex Value | CSS Variable | Purpose |
| :--- | :--- | :--- | :--- |
| **Pink Line Magenta Pop** | `#e82183` | `--color-magenta-pop` / `--color-pink-line` | Brand accent: italic headline words, decorative diamond strokes, icon outlines, active tab indicators, primary action fills. |
| **Auto Orange** | `#f97316` | `--color-auto-orange` | Fair Fare badges, auto-rickshaw leg indicators, warning banners. |
| **Go Green** | `#16a34a` | `--color-go-green` | Success indicators, verified stations, confirmation badges. |
| **Sun Yellow** | `#ffd427` | `--color-sun-yellow` | High-visibility accents, Extra Help highlights, focus ring outlines (`outline: 3px solid var(--color-sun-yellow)`). |
| **Sky Blue** | `#0284c7` | `--color-sky-blue` | PMPML bus feeder routes, informational badges, link underlines. |

### 2.3 Borders & Hairlines
| Name | Hex Value | CSS Variable | Purpose |
| :--- | :--- | :--- | :--- |
| **Hairline** | `#c6c3c3` | `--color-hairline` | 1px structural dividers, card borders, list separators. |
| **Rose Whisper / Glow** | `#fad6e9` / `#f9b4db` | `--color-pink-border` | Brand-tinted card borders. |

---

## 3. Typography

### 3.1 Font Families
- **Primary / Body Sans:** `'Google Sans Flex'`, `'DM Sans'`, `Arial`, `system-ui`, `sans-serif`.
- **Indic / Devanagari:** `'Noto Sans Devanagari'` (full Marathi & Hindi glyph support).
- **Display / Editorial Serif:** Wulkan / GT Super substitute for editorial hero callouts.

### 3.2 Type Scale & Spacing
- **Base font size:** `16px` (`1rem`) with scaling up to `20px+` when Extra Help mode is active.
- **Line height base:** `1.6` (`25.6px`).
- **Heading tracking:** Tightened negative letter spacing for editorial weight in display headers (`-0.035em`).

---

## 4. Spacing, Radius & Motion

- **Base Spacing Unit:** `4px` scale (`space.1 = 4px`, `space.2 = 6px`, `space.3 = 8px`, `space.4 = 10px`, `space.5 = 12px`, `space.8 = 16px`).
- **Border Radius:**
  - `radius.xs`: `20px`
  - `radius.sm`: `22px`
  - `radius.md`: `24px`
  - `radius.lg`: `28px`
  - `radius.xl`: `50px`
  - `radius.2xl`: `999px` (fully rounded pill buttons and chips)
- **Shadows:** Hard offset editorial shadows (`shadow-c4`: `0 4px 0 var(--color-night-ink)`), delivering tactile click feedback without blur gradients.

---

## 5. Component Inventory & States

### 5.1 Primary Action Pills (`PLAN`, `GUIDE`, `REPORT`)
- **Anatomy:** Full-width pill (`radius.2xl`), leading icon (`24px`), bold action label, tactile hard shadow.
- **7 Mandatory States:**
  1. `default`: Filled background + icon + label.
  2. `hover`: Elevation lift & brightness shift.
  3. `focus-visible`: 3px sun-yellow high-contrast ring (`outline: 3px solid var(--color-sun-yellow)`).
  4. `active`: Pressed scale-down (`transform: scale(0.98)`).
  5. `disabled`: 40% opacity, `cursor: not-allowed`.
  6. `loading`: Spinner replacing icon, `aria-live="polite"` status announcement.
  7. `error`: Warning tint + retry affordance.

### 5.2 Cards & Modals
- **TODAY Live Alert Card:** `surface.raised` container with left status indicator, relative timestamp, and multi-rider verification count.
- **Fair Fare Proof Card:** High-contrast `surface.strong` header, distance breakdown, RTA fare formula note, and 1-tap Marathi voice prompt.
- **Civic Report Modal & Complaint Drafter:** Accessible dialogs with focus trap (`useModalFocusTrap`), aria roles, and Esc key dismissal.

### 5.3 Taku AI Mascot
- Playful animated SVG companion providing contextual speech bubbles, mood colors (magenta, green, orange, white), and audio speech synthesis triggers.

---

## 6. Accessibility (WCAG 2.2 AA)

- **Contrast Ratios:** All text meets `>= 4.5:1` (large text `>= 3:1`).
- **Focus Indicators:** Never remove focus outlines; custom visible focus rings applied to every button, link, and interactive element.
- **Touch Targets:** Minimum `48px × 48px` (`56px × 56px` in Extra Help mode).
- **Screen Reader Support:** Dynamic `aria-live="polite"` regions for live Firestore alerts and report confirmations; `role="alert"` for night-time emergency actions.
- **Trilingual Parity:** All strings fully localized across Marathi (`mr`), Hindi (`hi`), and English (`en`).

---

## 7. Anti-Patterns & Prohibited Design Practices
- **No raw hex codes** inside component JSX/TSX — semantic tokens only.
- **No hidden focus outlines** (`outline: none` without a high-contrast replacement).
- **No login walls** — GharTak must always open instantly into the 3-button hub.
- **No static unformatted text** — all transit times and fares must reflect real deterministic or verified server payloads.
