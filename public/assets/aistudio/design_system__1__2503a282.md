# GharTak — Design System (Build with Gemini · Puneri Metro Hackathon)

## 1. Context & Goals
**Design Intent:** Deliver a token-driven, WCAG 2.2 AA accessible, trilingual (Marathi/Hindi/English) web app and operator dashboard that guides any Pune Metro Line 3 rider home in under 20 seconds using three clear actions (`PLAN`, `GUIDE`, `REPORT`).

- **Product / Brand:** GharTak · Build with Gemini · Puneri Metro Hackathon
- **Surfaces:** Mobile-first Rider PWA + Civic Operator Dashboard
- **Accessibility Target:** WCAG 2.2 AA (Keyboard-first, strict focus-visible, high contrast)

---

## 2. Design Tokens & Foundations
Components **must** reference these semantic tokens, never raw hex values.

### Typography
- `font.family.primary`: `'Google Sans Flex-f0be83ebfcdb2c3b'`
- `font.family.stack`: `'Google Sans Flex-f0be83ebfcdb2c3b', Arial, system-ui, sans-serif`
- `font.size.base`: `16px` | `font.weight.base`: `400` | `font.lineHeight.base`: `25.6px`
- Scale: `xs: 12px`, `sm: 12.16px`, `md: 14px`, `lg: 14.08px`, `xl: 14.88px`, `2xl: 15.2px`, `3xl: 15.52px`, `4xl: 15.68px`
- **Extra Help Mode Multiplier:** When `extraHelp=true`, base font scales to `20px` with `line-height: 1.6`.

### Color Palette (Semantic Tokens)
- `color.text.primary`: `#1f1f1f`
- `color.text.secondary`: `#646464`
- `color.text.tertiary`: `#1e1e1e`
- `color.text.inverse`: `#3c4043`
- `color.surface.base`: `#000000` (Dark canvas / Night Mode / Camera viewfinder backdrop)
- `color.surface.muted`: `#f3f6fb` (App background & secondary cards)
- `color.surface.raised`: `#ffffff` (Primary cards, modals, TODAY feed)
- `color.surface.strong`: `#ffd427` (High-visibility accent: Fair Fare badge, Extra Help highlight, Warning banners)

### Spacing, Radius & Elevation
- **Spacing:** `space.1: 4px`, `space.2: 6px`, `space.3: 8px`, `space.4: 10px`, `space.5: 12px`, `space.6: 13px`, `space.7: 14px`, `space.8: 16px`
- **Radius:** `radius.xs: 20px`, `radius.sm: 22px`, `radius.md: 24px`, `radius.lg: 28px`, `radius.xl: 50px`, `radius.2xl: 999px` (Pill buttons & chips)
- **Shadow:** `shadow.1: rgba(30, 30, 30, 0.08) 0px 1px 2px 0px`

---

## 3. Component-Level Rules

Every interactive component **must** define all 7 states: `default`, `hover`, `focus-visible`, `active`, `disabled`, `loading`, and `error`.

### A. Primary Action Pill Buttons (`PLAN`, `GUIDE`, `REPORT`)
- **Anatomy:** Full-width pill (`radius.2xl`), leading icon (`24px`), clear action label (`font.size.base` bold), optional sub-label.
- **Touch/Keyboard:** Min height `56px` (`68px` in Extra Help). `Enter`/`Space` activates. `focus-visible` shows a `3px` high-contrast ring (`color.surface.strong` on dark, `color.surface.base` on light).
- **Loading/Error:** Replaces icon with spinner and announces status via `aria-live="polite"`.

### B. TODAY Live Alert Card
- **Anatomy:** `color.surface.raised` container, `radius.md`, `shadow.1`, left status bar, station/exit title, timestamp (*"8 min ago"*), and verification count (*"2 riders"*).
- **Empty State:** Never show a blank box. Display *"All exits near you look clear right now"* + baseline peak-hour tip.
- **Overflow:** Long Marathi/Hindi station names wrap cleanly (`word-break: break-word`); never truncate critical exit numbers.

### C. Fair Fare Proof Card
- **Anatomy:** High-contrast `color.surface.strong` header (`₹60 Fair Meter Fare`), distance breakdown, RTA rule note, and a 1-tap **Speak in Marathi** button.
- **Responsive:** Full-width on mobile; sticky side-panel on desktop operator view.

### D. Extra Help & Language Switcher Bar
- **Anatomy:** Persistent bottom/top bar with `मराठी | हिंदी | English` pills + `Extra Help: ON/OFF` toggle.
- **Behavior:** Toggling updates `document.documentElement.lang` and `data-extra-help="true"` immediately without losing form state.

---

## 4. Accessibility Acceptance Criteria (Testable)
- [ ] **Contrast:** All text meets `>= 4.5:1` contrast (large text `>= 3:1`).
- [ ] **Focus Visible:** Tabbing through the entire app shows a visible focus ring on every button, link, and toggle.
- [ ] **Keyboard Parity:** `PLAN`, `GUIDE` (file/camera trigger), and `REPORT` are 100% operable without a mouse.
- [ ] **Screen Readers:** Live Firestore alerts use `aria-live="polite"`; emergency `112` uses `role="alert"`.

---

## 5. Anti-Patterns (Prohibited)
- Do **not** use raw hex codes inside JSX/TSX components.
- Do **not** hide focus outlines (`outline: none` without replacement).
- Do **not** use ambiguous labels like *"Submit"* or *"Click Here"*—use *"Report No Autos"* or *"Read Sign Aloud"*.
- Do **not** ship any component missing `loading` or `error` states.

---

## 6. QA Checklist
- [ ] Verified in Marathi, Hindi, and English with zero layout overflow.
- [ ] Tested at `360px` mobile width and `1280px` desktop dashboard width.
- [ ] Extra Help mode enlarges text/targets and triggers Gemini voice playback.
- [ ] All 7 component states verified via keyboard and touch.