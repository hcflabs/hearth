---
name: Hearth
description: A warm, calm, self-hosted household operations hub — cream, clay, sage, espresso ink.
colors:
  canvas: "oklch(0.985 0.012 85)"
  ink: "oklch(0.26 0.025 55)"
  surface: "oklch(0.995 0.005 85)"
  muted-ink: "oklch(0.50 0.02 60)"
  clay: "oklch(0.52 0.13 42)"
  honey: "oklch(0.92 0.06 85)"
  honey-ink: "oklch(0.36 0.07 50)"
  sage: "oklch(0.48 0.09 125)"
  brick: "oklch(0.52 0.18 28)"
  teal: "oklch(0.42 0.07 200)"
  rose: "oklch(0.60 0.09 15)"
  warm-border: "oklch(0.89 0.02 80)"
  ember-ring: "oklch(0.62 0.13 45)"
  dark-canvas: "oklch(0.20 0.018 55)"
  dark-ink: "oklch(0.93 0.02 85)"
  dark-surface: "oklch(0.24 0.02 55)"
  dark-muted-ink: "oklch(0.75 0.02 65)"
  dark-clay: "oklch(0.72 0.12 55)"
  dark-border: "oklch(1 0 0 / 14%)"
typography:
  display:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Fraunces, Georgia, serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "0.65rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.18em"
rounded:
  base: "0.75rem"
  button: "0.625rem"
  card: "1rem"
  badge: "9999px"
spacing:
  gutter: "2rem"
  card: "1.5rem"
  stack: "1rem"
components:
  button-primary:
    backgroundColor: "{colors.clay}"
    textColor: "{colors.canvas}"
    rounded: "{rounded.button}"
    height: "2rem"
    padding: "0 0.625rem"
  button-outline:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    height: "2rem"
    padding: "0 0.625rem"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "1.5rem"
  badge:
    backgroundColor: "{colors.honey}"
    textColor: "{colors.honey-ink}"
    rounded: "{rounded.badge}"
    padding: "0 0.5rem"
  input:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    height: "2rem"
    padding: "0 0.625rem"
---

# Design System: Hearth

> If this file conflicts with `docs/superpowers/specs/2026-12-30-hearth-design.md`, the spec wins.

## Overview
**Creative North Star: "The Well-Kept Home"**

Hearth is stylish but simplistic, warm, and inviting — like a calm, well-kept home. Confidence comes from typography, spacing, and proportion rather than ornament: one clay accent on a warm cream canvas, an editorial serif for headings, a friendly sans for UI, thin warm borders, and flat calm surfaces. Nothing shouts; every element earns its place. Authenticated views stay flat and quiet (no glass, gradients, glowing neon, mascots, or decorative illustration); a whisper of ember gradient is reserved for auth pages. Severity is stated in words and colour, and destructive red is reserved for genuinely overdue or destructive states. Dark mode mirrors the same warm relationships with espresso-brown surfaces and lighter clay.

**Key Characteristics:**
- Warm cream/oat surfaces with espresso text (never pure black or white)
- One clay/terracotta primary accent; honey highlight; sage/teal/brick semantics
- Fraunces display headings + DM Sans body/UI, tabular figures
- Soft radii: 0.625rem buttons/inputs, 1rem cards, pill badges
- Flat tonal layering with thin warm borders; no glass or heavy shadows

## Colors
A warm earthy palette anchored on cream canvas and espresso ink, with clay as the single call-to-action accent.

### Primary
- **Clay** (`oklch(0.52 0.13 42)`): primary buttons, links, active focus ring, chart-1. Foreground is warm cream `oklch(0.985 0.01 85)`. Dark variant lightens to `oklch(0.72 0.12 55)` with espresso foreground.

### Secondary
- **Honey** (`oklch(0.92 0.06 85)`): active sidebar tint, soft accent icon circles, secondary badge fill with deep honey ink `oklch(0.36 0.07 50)`. Dark variant `oklch(0.32 0.04 60)`.

### Tertiary
- **Sage** (`oklch(0.48 0.09 125)`) for success/active states, **Brick** (`oklch(0.52 0.18 28)`) for destructive/overdue, **Teal** (`oklch(0.42 0.07 200)`) for info, **Rose** (`oklch(0.60 0.09 15)`) as chart-5. Each has a dark-mode counterpart that raises lightness by ~0.12–0.24 while keeping hue.

### Neutral
- **Canvas** (`oklch(0.985 0.012 85)`): page background; **Surface** (`oklch(0.995 0.005 85)`): cards/popovers; **Ink** (`oklch(0.26 0.025 55)`): primary text; **Muted ink** (`oklch(0.50 0.02 60)`): secondary text; **Warm border** (`oklch(0.89 0.02 80)`): borders/inputs; **Sidebar** (`oklch(0.965 0.018 85)`). Dark: canvas `oklch(0.20 0.018 55)`, surface `oklch(0.24 0.02 55)`, ink `oklch(0.93 0.02 85)`, muted ink `oklch(0.75 0.02 65)`, border `oklch(1 0 0 / 14%)`.

### Named Rules
**The One Clay Accent Rule.** Clay/terracotta is the only primary accent; do not introduce a second competing call-to-action colour.

**The Never Pure Black Rule.** Text is espresso ink, never `#000`; light surfaces are cream, never `#fff`. Lighten text or darken surfaces to fix contrast, never shift hue.

**The Warm Border Rule.** Borders stay thin (`1px`) and low-contrast, tinted warm; cards use `ring-1 ring-foreground/10` instead of cold gray strokes.

## Typography
**Display Fonts:** Fraunces (`--font-display`), Georgia fallback — headings, wordmark, page titles, large numbers. **Body Fonts:** DM Sans (`--font-body`), system fallback — body, labels, tables, controls. Never more than two families; no decorative or script faces.

### Hierarchy
- **Display / Page title** (Fraunces 600, 28–32px, line-height 1.15, tracking -0.01em): page titles (`h1`).
- **Headline / Section title** (Fraunces 600, 18–20px, line-height 1.3): card and section headings (`h2`–`h3`).
- **Body** (DM Sans 400, 15–16px, line-height 1.6): copy and table cells; measure capped around 65–75ch.
- **Label** (DM Sans 500, 10.4–12px, uppercase 0.18em): metadata labels such as sidebar section labels and form helper captions. Sentence case for headings.

## Layout
- Centered content container max-width 1200px (settings 1000px) with 24px gutters on small screens and 32px at `sm` (640px) and up; card padding 20–24px.
- Authenticated shell: persistent 256px left sidebar at `lg` (1024px) and up, 56px sticky top bar, content scrolls in the remaining column. Sidebar collapses to an off-canvas sheet below `lg`. Page-level Place/Room narrowing sits under list headers, not in the sidebar.
- Breakpoints follow Tailwind defaults: `sm` 640px, `md` 768px, `lg` 1024px, `xl` 1280px.
- Vertical rhythm uses 4px increments; page header sits 24–32px above its first section; cards sit 16–20px apart.

## Elevation & Depth
Surfaces are flat and calm, layered tonally (canvas → surface → muted) with thin warm rings rather than drop shadows. No glassmorphism, neon glows, gradient buttons, or background imagery in authenticated views. A single soft warm shadow is allowed on the auth card.

**Shadow Vocabulary**
- `auth-card`: `0 24px 60px -32px oklch(0.52 0.13 42 / 0.35)` — used only on the centered auth card.
- `dialog`: Base UI dialog/sheet overlay and content elevation; still soft and warm, never heavy black.

## Shapes
- Radius base `--radius: 0.75rem` (0.9rem hearthside, 0.5rem frost/midnight/ultraviolet, 0.25rem clarity).
- Buttons and inputs `0.625rem` (or `min(var(--radius-md), 10px)` for xs); cards `1rem`; badges pill `9999px`; icon avatar circles full.
- Thin `1px` warm borders; no one-sided accent bars on rounded boxes except the spec-mandated clay left indicator on the active sidebar item.
- Icons are Lucide outline at 1.5px stroke, 16–20px. No emoji in chrome.

## Components
- **Buttons** — one primary clay button per screen (`h-8`, pill-free 0.625rem radius, 14px medium). Secondary actions use outline/ghost; destructive uses tinted brick. Hover darkens primary to 80%, focus shows a 3px ember ring, disabled drops to 50% opacity.
- **Inputs & Selects** — 32px tall (40px on auth forms), warm border, transparent fill, 0.625rem radius; placeholder uses muted ink; focus shows terracotta border + 3px ring; invalid shows brick border and 3px brick-tinted ring.
- **Cards** — warm surface, 1rem radius, `ring-1 ring-foreground/10`, 20–24px padding; flat, no shadow.
- **Badges** — pill, 20px tall, 12px medium text, soft tinted background from clay/sage/honey/brick/teal tokens; status/priority/condition text always accompanies colour.
- **Navigation** — 256px sidebar; active item uses honey tint with a 0.5px clay left indicator; inactive items use muted ink with honey/50 hover; focus ring matches buttons. Sidebar groups use uppercase 0.65rem labels: **EVERYTHING** (Overview, Inventory, Projects, Rooms, Pets, Sitting instructions, Metrics, Datasets, Booklets), **PLACES** (Places), and **ADMIN** (admins only, separated by border), with Settings pinned in the footer. There is no property dropdown or switcher; destinations are stable global routes.
- **List narrowing bar** — on Inventory and Projects, an optional page-level bar directly under the header: outline `Place` and `Room` popover triggers, the module's existing filters, a right-aligned tabular count (`14 items across 3 places` or `2 of 14 items`), and removable honey-tinted chips with a `Clear all` action. On small screens a single Filters button opens a bottom sheet with the same controls. Filtering never changes what sidebar items point to.
- **Tables** — comfortable 44–48px rows, sticky-feeling warm header (`bg-muted/40`), thin dividers, warm row hover (`bg-accent/50`), selection state honey tint; horizontal scroll contained within the card when columns exceed width.
- **Dialogs & Sheets** — Base UI dialogs/sheets, dark scrim, 1rem radius, label + description, focus trapped, Esc closes; destructive confirmations use brick buttons and plain recovery copy.
- **Auth shell** — centered 384px warm card on cream canvas with radial honey glow and Fraunces "Welcome home." heading.

## Do's and Don'ts
### Do:
- **Do** use `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary`, and the `--chart-*` ramp for all UI colour.
- **Do** keep one primary clay action per screen and put secondary actions in overflow menus.
- **Do** use Fraunces for headings and DM Sans for body/UI at the sizes above.
- **Do** keep light/dark parity and verify AA contrast (4.5:1 body, 3:1 large/graphics) in both themes.
- **Do** provide complete loading, empty, error, disabled, and focus states for every surface.
- **Do** write calm, plain household microcopy with sentence case headings and literal status labels.

### Don't:
- **Don't** use pure black `#000` or pure white `#fff` in the default theme; use the espresso/cream tokens.
- **Don't** add gradients, glassmorphism, backdrop blur, neon glows, mascots, emoji chrome, or decorative illustration to authenticated views.
- **Don't** add a second design system or new runtime UI dependencies; extend `src/components/ui/*` primitives.
- **Don't** use cold shadcn neutral grays or enterprise blue accents.
- **Don't** put dense bento dashboards, spreadsheet defaults, or alarm-red everywhere in the default landing view.
