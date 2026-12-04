---
name: design-system-build-with-gemini-puneri-metro-hackathon
description: Creates implementation-ready design-system guidance with tokens, component behavior, and accessibility standards. Use when creating or updating UI rules, component specifications, or design-system documentation.
---

<!-- TYPEUI_SH_MANAGED_START -->

# Build with Gemini · Puneri Metro Hackathon

## Mission
Deliver implementation-ready design-system guidance for Build with Gemini · Puneri Metro Hackathon that can be applied consistently across dashboard web app interfaces.

## Brand
- Product/brand: Build with Gemini · Puneri Metro Hackathon
- URL: https://devfest.gdgpune.in/hackathon/
- Audience: authenticated users and operators
- Product surface: dashboard web app

## Style Foundations
- Visual style: structured, accessible, implementation-first
- Main font style: `font.family.primary=Google Sans Flex-f0be83ebfcdb2c3b`, `font.family.stack=Google Sans Flex-f0be83ebfcdb2c3b, Google Sans Flex-f0be83ebfcdb2c3b fallback: Arial, system-ui, sans-serif, system-ui, sans-serif`, `font.size.base=16px`, `font.weight.base=400`, `font.lineHeight.base=25.6px`
- Typography scale: `font.size.xs=12px`, `font.size.sm=12.16px`, `font.size.md=14px`, `font.size.lg=14.08px`, `font.size.xl=14.88px`, `font.size.2xl=15.2px`, `font.size.3xl=15.52px`, `font.size.4xl=15.68px`
- Color palette: `color.text.primary=#1f1f1f`, `color.text.secondary=#646464`, `color.text.tertiary=#1e1e1e`, `color.text.inverse=#3c4043`, `color.surface.base=#000000`, `color.surface.muted=#f3f6fb`, `color.surface.raised=#ffffff`, `color.surface.strong=#ffd427`
- Spacing scale: `space.1=4px`, `space.2=6px`, `space.3=8px`, `space.4=10px`, `space.5=12px`, `space.6=13px`, `space.7=14px`, `space.8=16px`
- Radius/shadow/motion tokens: `radius.xs=20px`, `radius.sm=22px`, `radius.md=24px`, `radius.lg=28px`, `radius.xl=50px`, `radius.2xl=999px` | `shadow.1=rgba(30, 30, 30, 0.08) 0px 1px 2px 0px`

## Accessibility
- Target: WCAG 2.2 AA
- Keyboard-first interactions required.
- Focus-visible rules required.
- Contrast constraints required.

## Writing Tone
concise, confident, implementation-focused

## Rules: Do
- Use semantic tokens, not raw hex values in component guidance.
- Every component must define required states: default, hover, focus-visible, active, disabled, loading, error.
- Responsive behavior and edge-case handling should be specified for every component family.
- Accessibility acceptance criteria must be testable in implementation.

## Rules: Don't
- Do not allow low-contrast text or hidden focus indicators.
- Do not introduce one-off spacing or typography exceptions.
- Do not use ambiguous labels or non-descriptive actions.

## Guideline Authoring Workflow
1. Restate design intent in one sentence.
2. Define foundations and tokens.
3. Define component anatomy, variants, and interactions.
4. Add accessibility acceptance criteria.
5. Add anti-patterns and migration notes.
6. End with QA checklist.

## Required Output Structure
- Context and goals
- Design tokens and foundations
- Component-level rules (anatomy, variants, states, responsive behavior)
- Accessibility requirements and testable acceptance criteria
- Content and tone standards with examples
- Anti-patterns and prohibited implementations
- QA checklist

## Component Rule Expectations
- Include keyboard, pointer, and touch behavior.
- Include spacing and typography token requirements.
- Include long-content, overflow, and empty-state handling.

## Quality Gates
- Every non-negotiable rule must use "must".
- Every recommendation should use "should".
- Every accessibility rule must be testable in implementation.
- Prefer system consistency over local visual exceptions.

<!-- TYPEUI_SH_MANAGED_END -->
