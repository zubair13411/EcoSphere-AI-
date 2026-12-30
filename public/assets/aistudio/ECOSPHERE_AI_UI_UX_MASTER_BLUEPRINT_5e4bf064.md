# EcoSphere AI — UI/UX Master Blueprint

**An Integrated Environmental Intelligence, Monitoring and Community Action Platform**

File: `ECOSPHERE_AI_UI_UX_MASTER_BLUEPRINT.md` · Version 1.0 · 10 December 2026 · Status: design specification (no product code, integrations or data exist yet)

---

## Contents

1. Document purpose, scope, assumptions and version
2. Product vision, users and design principles
3. Brand identity and art direction
4. Colour palette and design tokens
5. Typography, grid, spacing and layout rules
6. 3D, imagery, motion and interaction principles
7. Sitemap and route inventory
8. Global application shell and navigation
9. Public website page specifications
10. Authentication and account settings
11. Role-based dashboard specifications
12. Sixteen feature-module specifications
13. Shared user journeys and workflows
14. Component library and component behaviour
15. Data visualisation and provenance rules
16. Responsive specifications by breakpoint
17. Accessibility and usability requirements
18. Content and microcopy guidelines
19. Empty, loading, error, success and offline states
20. Google AI Studio implementation handoff
21. QA and acceptance checklist
22. Glossary and unresolved assumptions

---

## 1. Document purpose, scope, assumptions and version

### 1.1 Purpose

This document is the single UI/UX source of truth for EcoSphere AI. It is written for product designers and for AI coding agents. Where an implementation question arises, follow this document. Where this document is silent, choose the option that is most consistent with the principles in §2.4 and record the decision.

### 1.2 Normative language

- **MUST / MUST NOT** — required for acceptance.
- **SHOULD** — expected unless there is a documented reason.
- **MAY** — optional.

### 1.3 Three layers of behaviour

Every screen specification belongs to one of three layers. Coding agents MUST NOT blur them.

| Layer | Meaning | How the UI signals it |
|---|---|---|
| **Designed UI** | Layout, components, states and rules defined here | No special signal |
| **Prototype / demo behaviour** | Works locally on example data; nothing is measured, transmitted or computed by a real model | `DemoBanner`, plus `DEMO` or `SIMULATED` labels on values and records |
| **Future integration** | Requires a real service, device, model or data source not yet connected | `UNAVAILABLE` state or "Not connected" with an explanation |

### 1.4 Scope

In scope: public website, authentication, authenticated application, all 16 feature modules, design system, states, accessibility, and implementation handoff. Out of scope: production code, backend design, database schemas, scientific methodology, legal policy text, and model development.

### 1.5 Assumptions

Marked **[A#]** where used. They can be changed without redesigning the system.

| ID | Assumption |
|---|---|
| A1 | The first release is a prototype running mainly on demo data. |
| A2 | No pilot location or priority environmental problem is chosen. Location and category are configuration, never hard-coded. |
| A3 | Interface language is English. All strings are externalised so other languages (for example Bangla) can be added. |
| A4 | Units are metric/SI. Timestamps are stored in UTC and shown in the viewer's local time with the zone stated. |
| A5 | An account may hold more than one role. Every signed-in account is at least a community member. |
| A6 | Researcher and reviewer roles are granted by an administrator, not self-selected. |
| A7 | The application is light-themed by default; dark surfaces are used for the public hero, map chrome and imagery viewers. A full dark theme is optional and token-ready. |
| A8 | No payment, subscription or donation features. |
| A9 | Sensor "delayed" and "offline" thresholds are configurable; defaults are 2× and 6× the expected reporting interval. |
| A10 | Environmental reference ranges and alert thresholds are configured by an administrator with a named source. The UI ships with none. |

---

## 2. Product vision, users and design principles

### 2.1 Vision

EcoSphere AI connects environmental **observation** to **understanding**, **decision**, **action** and **verified outcome**, and keeps the evidence visible at every step.

The product loop, used throughout navigation and storytelling:

```
Observe → Validate → Understand → Assess risk → Act → Verify impact → (Observe again)
```

### 2.2 What the product is not

- Not a certification body or a regulatory authority.
- Not an emergency-response service.
- Not a drinking-water, food or health safety test.
- Not a source of live global monitoring unless integrations are actually connected.

### 2.3 Users

| Role key | Label in UI | Primary needs | Typical devices |
|---|---|---|---|
| `visitor` | Public visitor | Understand the platform, explore public map and research | Phone, laptop |
| `member` | Community member | Report observations, track status, join action | Phone first |
| `researcher` | Environmental researcher | Query, compare, cite and export data with metadata | Laptop, desktop |
| `reviewer` | Data reviewer | Assess evidence efficiently and consistently | Laptop, tablet |
| `admin` | Platform administrator | Manage people, stations, devices, configuration, audit | Desktop |

### 2.4 Design principles (non-negotiable)

1. **Evidence before claims.** Show source, timestamp, unit, quality and verification status wherever a value or claim appears.
2. **Clarity before decoration.** 3D and motion explain; they never block a task.
3. **Trust through transparency.** Measured, imported, community-reported, calculated, inferred, unavailable and simulated information always look different and are always named in text.
4. **Action-oriented, not overconfident.** Insights lead to proportionate next steps with stated limitations.
5. **Inclusive participation.** A first-time reporter on a low-end phone can finish a report without scientific vocabulary.
6. **Progressive disclosure.** Summary first; method, metadata and raw values one interaction away.
7. **Absence is information.** Missing data is shown as missing, never as zero, never silently interpolated, never as "all clear".

---

## 3. Brand identity and art direction

### 3.1 Concept: "The Field Atlas"

A living environmental atlas: the calm authority of a well-printed scientific book, joined to precise modern instrumentation. Three ingredients:

- **Editorial** — large serif headlines, generous margins, numbered figures, captions and footnotes.
- **Cartographic** — contour lines, coordinates, scale bars, thin rules, layered terrain.
- **Instrumental** — crisp tabular figures, aligned units, small uppercase metadata labels.

### 3.2 Brand elements

| Element | Rule |
|---|---|
| Wordmark | "EcoSphere" in Cormorant Garamond SemiBold, "AI" in Inter Medium small caps with 0.08em tracking. Minimum height 20px. |
| Mark | A circle with three offset contour lines. Single colour (ink or pearl). No leaf, no recycling arrows, no globe clip-art. |
| Figure captions | Public pages label visuals "Fig. 1", "Fig. 2" with a caption stating what is shown and whether it is illustrative. |
| Coordinates motif | Decorative coordinates MUST NOT be used. Coordinates appear only when they describe something real or labelled demo. |

### 3.3 Art direction

- **Surfaces:** pearl and mist backgrounds for work; near-black editorial bands for storytelling moments; parchment for methodology notes, citations and limitations.
- **Imagery:** documentary, natural light, real texture (water, soil, bark, cloud, terrain). Human images show activity, with consent. Every image carries attribution and, if generated or illustrative, says so.
- **Composition:** asymmetric editorial grids on public pages; dense but orderly grids in the application.
- **Avoid:** neon or fluorescent green, rainbow gradients, glass blur as a default surface, pill buttons everywhere, rows of identical icon cards, cartoon illustrations, stock handshakes, glowing "AI brain" imagery.

### 3.4 Colour proportion (art-direction target)

| Family | Share | Where it dominates |
|---|---|---|
| Neutral grey / off-white | 40% | Page canvas, panels, tables |
| Black / charcoal | 30% | Hero, footer, sidebar, headings, text, imagery viewers |
| Muted green | 20% | Primary actions, active navigation, topography, key data series |
| Vintage earth | 10% | Methodology notes, citations, eyebrows, comparison series, accents |

This is judged across the product, not per screen. A data table screen is mostly neutral; the homepage carries more charcoal.

---

## 4. Colour palette and design tokens

Components MUST use semantic tokens, never raw HEX.

### 4.1 Primitive palette

| Family | Token | HEX |
|---|---|---|
| Neutral | `pearl-0` | `#FCFCFA` |
| Neutral | `mist-50` | `#F5F5F1` |
| Neutral | `stone-100` | `#EBEBE6` |
| Neutral | `silver-200` | `#DADBD5` |
| Neutral | `silver-300` | `#C3C5BE` |
| Neutral | `grey-500` | `#767971` |
| Neutral | `grey-600` | `#62655F` |
| Neutral | `grey-700` | `#4A4D49` |
| Charcoal | `slate-800` | `#222624` |
| Charcoal | `graphite-900` | `#171A19` |
| Charcoal | `ink-950` | `#0E100F` |
| Charcoal | `ink-text` | `#121413` |
| Green | `mint-100` | `#E4EDE6` |
| Green | `sage-300` | `#9DB5A2` |
| Green | `eucalyptus-600` | `#46644F` |
| Green | `moss-700` | `#35503F` |
| Green | `olive-500` | `#7C8461` |
| Earth | `parchment-100` | `#F1E9D8` |
| Earth | `ivory-200` | `#E6DAC0` |
| Earth | `bronze-300` | `#C9A978` |
| Earth | `bronze-700` | `#6F5531` |
| Earth | `umber-800` | `#5A3A28` |

### 4.2 Semantic tokens — surfaces, text, lines, actions

| Semantic token | Light | On dark surface | Use |
|---|---|---|---|
| `--color-bg-canvas` | `#F5F5F1` | `#0E100F` | Page background |
| `--color-bg-surface` | `#FCFCFA` | `#171A19` | Panels, cards, inputs |
| `--color-bg-raised` | `#FCFCFA` | `#222624` | Menus, dialogs |
| `--color-bg-sunken` | `#EBEBE6` | `#0E100F` | Wells, table headers |
| `--color-bg-editorial` | `#F1E9D8` | `#222624` | Method notes, citations, limitations |
| `--color-bg-selected` | `#E4EDE6` | `#222624` | Selected rows, active nav |
| `--color-text-primary` | `#121413` | `#F2F1EC` | Headings, body |
| `--color-text-secondary` | `#4A4D49` | `#C2C4BD` | Supporting text |
| `--color-text-muted` | `#62655F` | `#A0A39B` | Metadata, hints |
| `--color-text-accent` | `#6F5531` | `#C9A978` | Eyebrows, citation markers |
| `--color-border-subtle` | `#DADBD5` | `#2E332F` | Dividers (decorative only) |
| `--color-border-strong` | `#C3C5BE` | `#454B46` | Panel edges (decorative only) |
| `--color-border-control` | `#767971` | `#7C817A` | Input, checkbox, toggle boundaries |
| `--color-action-primary` | `#35503F` | `#9DB5A2` | Primary button fill |
| `--color-action-primary-hover` | `#2A4033` | `#B4C8B8` | Hover |
| `--color-action-primary-text` | `#FCFCFA` | `#0E100F` | Label on primary |
| `--color-link` | `#46644F` | `#9DB5A2` | Links (always underlined in body text) |
| `--color-focus` | `#1F6A8C` | `#7CC4E4` | Focus ring |
| `--color-overlay` | `rgba(14,16,15,0.56)` | `rgba(0,0,0,0.64)` | Modal scrim |

### 4.3 Status, risk and provenance tokens

Each status colour is always paired with an icon or shape **and** a text label.

| Token | Light | Dark | Meaning | Shape / icon |
|---|---|---|---|---|
| `--color-risk-low` | `#3F6650` | `#8FBF9F` | Low risk indicator | Circle, 1 of 4 bars |
| `--color-risk-moderate` | `#7A5A0F` | `#D9B45C` | Moderate | Diamond, 2 of 4 |
| `--color-risk-high` | `#9A4519` | `#E39565` | High | Triangle, 3 of 4 |
| `--color-risk-very-high` | `#7E2431` | `#E58A95` | Very high | Octagon, 4 of 4 |
| `--color-risk-unknown` | `#62655F` | `#A0A39B` | Insufficient data | Dashed circle, hatched bars |
| `--color-info` | `#35586E` | `#8FB6CF` | Information, imported | Info circle |
| `--color-success` | `#3F6650` | `#8FBF9F` | Completed | Check |
| `--color-warning` | `#7A5A0F` | `#D9B45C` | Caution | Triangle with mark |
| `--color-error` | `#982C2C` | `#EE9090` | Failure, destructive | Cross circle |
| `--color-inferred` | `#5B4B7A` | `#B6A6D8` | Model or analysis output | Hollow diamond, dashed edge |
| `--color-simulated` | `#5A3A28` | `#C9A978` | Demo or simulated | Flask icon, diagonal hatch |

### 4.4 Data series tokens

Order is fixed so the same series order produces the same appearance.

| Token | Light | Dark | Line style | Marker |
|---|---|---|---|---|
| `--series-1` | `#35503F` | `#9DB5A2` | Solid | Circle |
| `--series-2` | `#6F5531` | `#C9A978` | Long dash | Square |
| `--series-3` | `#35586E` | `#8FB6CF` | Short dash | Triangle |
| `--series-4` | `#5B4B7A` | `#B6A6D8` | Dash-dot | Diamond |
| `--series-5` | `#7E2431` | `#E58A95` | Dotted | Cross |
| `--series-6` | `#4A4D49` | `#C2C4BD` | Solid thin | Plus |

Sequential ramp (heatmaps, light to dark): `#E4EDE6` → `#BCD0C1` → `#8FAE98` → `#628670` → `#35503F` → `#1F3328`.
Diverging ramp (change, loss to gain): `#5A3A28` → `#9C7A55` → `#D9CBAF` → `#EBEBE6` → `#B7CDBC` → `#6E9079` → `#35503F`. Diverging legends MUST state which direction is which; "green" does not automatically mean "good".

### 4.5 Contrast guidance

Calculated against the surfaces above:

| Pair | Ratio |
|---|---|
| Primary text on canvas | 16.9:1 |
| Secondary text on canvas | 7.9:1 |
| Muted text on canvas / sunken / parchment | 5.4 / 5.0 / 4.9:1 |
| Primary button label on `moss-700` | 8.6:1 |
| Dark-surface text on `ink-950` | 16.9:1 |
| Dark muted text on `slate-800` | 6.0:1 |
| All risk and status colours as text on light surfaces | at least 5.2:1 |
| Control border on light surfaces | at least 3.6:1 |

Rules: body text at least 4.5:1; large text and UI boundaries at least 3:1. `sage-300`, `olive-500` and `bronze-300` MUST NOT be used as text on light surfaces. Text over imagery or 3D requires a solid or gradient scrim that guarantees 4.5:1.

---

## 5. Typography, grid, spacing and layout rules

### 5.1 Families

| Role | Stack |
|---|---|
| Display (editorial) | `"Cormorant Garamond", "Playfair Display", "Iowan Old Style", Georgia, serif` |
| Interface | `"Inter", "DM Sans", system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif` |
| Identifiers | `"IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace` |

If Bangla is added later, append `"Noto Serif Bengali"` to display and `"Noto Sans Bengali"` to interface, and raise line height by 0.1.

Numeric data uses `font-variant-numeric: tabular-nums lining-nums`. Load only needed weights with `font-display: swap`.

### 5.2 Type scale

| Token | Family | Desktop | Mobile | Line height | Weight | Use |
|---|---|---|---|---|---|---|
| `display-xl` | Display | 80px | 44px | 1.02 | 500 | Home hero only |
| `display-l` | Display | 56px | 36px | 1.08 | 500 | Public page titles |
| `display-m` | Display | 40px | 30px | 1.15 | 600 | Section headlines |
| `display-s` | Display | 30px | 26px | 1.2 | 600 | App page titles |
| `heading-m` | Interface | 20px | 18px | 1.35 | 600 | Panel titles |
| `heading-s` | Interface | 16px | 16px | 1.4 | 600 | Sub-panels |
| `body-l` | Interface | 18px | 17px | 1.6 | 400 | Public body |
| `body-m` | Interface | 15px | 16px | 1.55 | 400 | Application body |
| `body-s` | Interface | 13px | 14px | 1.5 | 400 | Table meta, hints |
| `label` | Interface | 13px | 14px | 1.3 | 500 | Controls, form labels |
| `eyebrow` | Interface | 12px | 12px | 1.3 | 600 | Uppercase, 0.1em tracking |
| `metric-l` | Interface | 36px | 30px | 1.1 | 500 | Key values (tabular) |
| `metric-m` | Interface | 24px | 22px | 1.2 | 500 | Panel values |
| `mono-s` | Mono | 12px | 13px | 1.4 | 400 | IDs, coordinates, versions |

Italic display is allowed for one emphasised phrase per headline. Never use display type below 24px, or for controls, tables, charts or navigation. Reading measure: 60–75 characters. Minimum text size 12px; form inputs 16px on mobile to avoid zoom.

### 5.3 Spacing scale (4px base)

| Token | px | Token | px |
|---|---|---|---|
| `space-1` | 4 | `space-7` | 32 |
| `space-2` | 8 | `space-8` | 40 |
| `space-3` | 12 | `space-9` | 48 |
| `space-4` | 16 | `space-10` | 64 |
| `space-5` | 20 | `space-11` | 96 |
| `space-6` | 24 | `space-12` | 128 |

### 5.4 Breakpoints, grid and gutters

| Name | Width | Columns | Gutter (page edge) | Column gap |
|---|---|---|---|---|
| `xs` small phone | 320–389 | 4 | 16 | 12 |
| `sm` large phone | 390–767 | 4 | 20 | 16 |
| `md` tablet | 768–1023 | 8 | 32 | 20 |
| `lg` laptop | 1024–1439 | 12 | 40 (app 24) | 24 |
| `xl` desktop | 1440+ | 12 | 64 (app 32) | 24 |

Container widths: `reading` 720px; `content` 1200px; `wide` 1440px; `app` fluid to 1600px; `full` for maps and imagery viewers.

### 5.5 Section rhythm

Public sections: 128px vertical at `xl`, 96px at `lg`, 64px below. Application: 24px between panels, 32px between page regions, 20–24px panel padding (16px on phones).

### 5.6 Borders, radius, shadow, elevation

| Token | Value | Use |
|---|---|---|
| `border-hairline` | 1px | Panels, dividers |
| `border-emphasis` | 2px | Selected state, active tab |
| `radius-xs` | 2px | Badges, chart bars |
| `radius-s` | 4px | Inputs, buttons |
| `radius-m` | 8px | Panels, cards |
| `radius-l` | 12px | Dialogs, drawers, hero media |
| `radius-full` | 999px | Avatars, toggles, status dots only |
| `shadow-0` | none | Default panels (use border) |
| `shadow-1` | `0 1px 2px rgba(14,16,15,.08)` | Hovered interactive cards |
| `shadow-2` | `0 8px 24px rgba(14,16,15,.12)` | Menus, popovers, map panels |
| `shadow-3` | `0 24px 64px rgba(14,16,15,.22)` | Dialogs |

Z-order: base 0, sticky 100, map controls 200, drawer 300, dialog 400, toast 500, tooltip 600.

### 5.7 Icons and images

- One outline icon set (Lucide recommended), 1.5px stroke, sizes 16/20/24.
- Icons beside text are decorative (`aria-hidden`). Icon-only buttons require an accessible name and a tooltip.
- Image ratios: hero 16:9 or full-bleed; editorial 4:5 or 3:2; thumbnails 1:1 or 4:3. Always reserve space to prevent layout shift.

### 5.8 Layout composition rules

- Use a mix of: full-bleed band, 7/5 editorial split, indexed list, data table, figure with caption, timeline, and card grid.
- Never place more than one row of identical cards consecutively on a public page.
- In the application, prefer one bordered panel with internal rules over many floating cards.

---

## 6. 3D, imagery, motion and interaction principles

### 6.1 3D system

| Scene key | Where | Content | Interaction | Static fallback |
|---|---|---|---|---|
| `earth-hero` | Home hero | Matte globe, thin atmosphere rim, contour overlay, a few labelled illustrative points | Slow rotation (1 revolution per 120s), drag to rotate on pointer devices | Pre-rendered still image with same composition |
| `terrain-relief` | How It Works, risk page header (`lg`+) | Low-poly topographic relief with contour lines | Scroll-linked camera shift (public only) | Contour line SVG |
| `water-surface` | Water module header | Calm wave surface, desaturated | None; **not** driven by readings unless labelled so | Gradient with ripple lines |
| `air-particles` | Air module header | Sparse drifting particles; decorative, with caption "Illustrative" | None | Static dot field |
| `orbit-view` | Satellite module empty state | Globe with an orbit arc | None | Line illustration |

Rules:

- 3D appears only in these places. Not on forms, tables, review queues, admin or auth screens.
- A scene MUST NOT encode data unless it has a legend, source and text alternative.
- Lazy-load after text and primary actions are interactive. Show the static fallback first, then cross-fade.
- Use the fallback when: no WebGL, `prefers-reduced-motion`, data-saver on, viewport below 768px (except a lightweight hero MAY render), low device memory, or frame rate stays below 30fps for 3 seconds.
- Pause rendering when off-screen or tab hidden. Budget: hero assets under 1.5 MB compressed.
- Canvas is `aria-hidden` when decorative. A visible "Pause motion" control accompanies any motion lasting over 5 seconds.

### 6.2 Motion tokens

| Token | Duration | Easing | Use |
|---|---|---|---|
| `motion-instant` | 80ms | linear | Press feedback |
| `motion-fast` | 140ms | `cubic-bezier(.2,0,0,1)` | Hover, focus, tooltip |
| `motion-base` | 220ms | `cubic-bezier(.2,0,0,1)` | Menus, tabs, toasts |
| `motion-slow` | 360ms | `cubic-bezier(.2,.8,.2,1)` | Drawers, dialogs |
| `motion-reveal` | 600ms | `cubic-bezier(.16,1,.3,1)` | Public scroll reveals |
| `motion-exit` | 160ms | `cubic-bezier(.4,0,1,1)` | All exits |

### 6.3 Motion behaviour and reduced-motion alternative

| Pattern | Standard | With `prefers-reduced-motion: reduce` |
|---|---|---|
| Route transition | Content fades in, rises 8px (220ms). Shell stays still | Instant swap |
| Navigation dropdown | Fade and 4px translate (140ms) | Instant |
| Hover / focus | Colour and border change; focus ring never animated | Same, instant |
| Scroll reveal | Fade and 16px rise, once, 60ms stagger, max 4 items | All content visible immediately |
| Parallax | Max 24px offset, public pages only | None |
| Headline reveal | Line-by-line mask on hero only | Static |
| Counters | 600ms count to final value, only for real or labelled demo values | Final value shown |
| Chart changes | 220ms interpolation between states | Instant redraw |
| Map layer change | 220ms cross-fade; camera ease max 800ms | Instant jump |
| Modal / drawer | Scrim fade; panel slides or scales from 98% | Opacity only, 80ms |
| Toast | Slide from bottom or top-right | Appear without movement |
| Loading | Skeleton shimmer 1.4s; progress bar | Static skeleton; progress bar updates in steps |
| 3D | Slow rotation and drift | Static fallback image |

Essential actions are never disabled while an animation runs. Nothing flashes more than three times per second.

---

## 7. Sitemap and route inventory

### 7.1 Sitemap

```
/  (public)
├── /about
├── /how-it-works
├── /impact
├── /explore                      public map
├── /research                     Research Hub (module 15)
│   ├── /research/articles/:articleId
│   ├── /research/datasets/:datasetId
│   ├── /research/projects/:projectId
│   └── /research/researchers/:researcherId
├── /community
│   └── /community/guidelines
├── /contact
├── /privacy   /terms   /accessibility
├── /sign-in  /sign-up  /verify-email  /forgot-password  /reset-password
└── /app  (signed in)
    ├── /app                      Dashboard
    ├── /app/map                                      [04]
    ├── Monitor
    │   ├── /app/monitoring/water                     [03]
    │   ├── /app/monitoring/air                       [08]
    │   ├── /app/monitoring/soil                      [09]
    │   ├── /app/monitoring/satellite                 [11]
    │   └── /app/monitoring/sensors                   [10]
    ├── Understand
    │   ├── /app/intelligence/risk                    [01]
    │   ├── /app/intelligence/forecasts               [02]
    │   └── /app/intelligence/recommendations         [13]
    ├── Participate
    │   ├── /app/reports                              [05]
    │   ├── /app/verification                         [07]
    │   ├── /app/waste                                [14]
    │   └── /app/trees                                [12]
    ├── Act
    │   ├── /app/interventions                        [16]
    │   └── /app/impact                               [06]
    ├── /app/research                                 [15]
    ├── /app/notifications
    ├── /app/profile
    ├── /app/settings/{account,notifications,privacy,data}
    └── /app/admin/{users,stations,configuration,content,audit}
```

Numbers in brackets are the feature numbers in §12.

### 7.2 Public routes

Access `All` means visitors and signed-in users.

| Route | Page | Access | User purpose | Primary action | Navigation location |
|---|---|---|---|---|---|
| `/` | Home | All | Understand the platform | Explore the map | Logo |
| `/about` | About | All | Learn mission and approach | See how it works | Header, footer |
| `/how-it-works` | How It Works | All | Understand the workflow | Create account | Header, footer |
| `/impact` | Environmental Impact | All | Inspect indicators and method | Read methodology | Header, footer |
| `/explore` | Explore Map | All | View public environmental layers | Select a location | Header |
| `/research` | Research Hub | All | Find research and data | Search | Header, footer |
| `/research/articles/:articleId` | Article | All | Read and cite | Copy citation | Research list |
| `/research/datasets/:datasetId` | Dataset | All | Inspect metadata | Download, if available | Research list |
| `/research/projects/:projectId` | Project | All | Follow a project | View outputs | Research list |
| `/research/researchers/:researcherId` | Researcher profile | All | See a researcher's work | Open an item | Item byline |
| `/community` | Community | All | Learn how to participate | Report an observation | Header, footer |
| `/community/guidelines` | Community Guidelines | All | Understand rules | Back to community | Community, footer, report flow |
| `/contact` | Contact & Support | All | Ask or collaborate | Send message | Header "Contact", footer |
| `/privacy` | Privacy | All | Read data handling | — | Footer |
| `/terms` | Terms | All | Read terms | — | Footer |
| `/accessibility` | Accessibility Statement | All | Learn support and report barriers | Report a barrier | Footer |

### 7.3 Authentication routes

| Route | Page | Access | User purpose | Primary action | Navigation location |
|---|---|---|---|---|---|
| `/sign-in` | Sign in | Signed out | Access account | Sign in | Header |
| `/sign-up` | Create account | Signed out | Register | Create account | Header |
| `/verify-email` | Verify email | Pending account | Confirm address | Resend email | After sign-up |
| `/forgot-password` | Forgot password | Signed out | Request reset | Send reset link | Sign-in |
| `/reset-password` | Reset password | Token holder | Set new password | Save password | Email link |

Signed-in users visiting a "Signed out" route are redirected to `/app`.

### 7.4 Application routes

`M` member, `R` researcher, `V` reviewer, `A` admin. "All" = M R V A.

| Route | Page | Access | User purpose | Primary action | Navigation location |
|---|---|---|---|---|---|
| `/app` | Dashboard | All | See status and tasks | Report observation | Sidebar › Dashboard |
| `/app/map` | Live Environmental Map | All | Explore layers | Select location | Sidebar › Map |
| `/app/monitoring/water` | Smart Water Monitoring | All | Inspect water readings | Open station | Sidebar › Monitor |
| `/app/monitoring/water/:stationId` | Water station | All | Inspect one station | Export readings | Water list, map |
| `/app/monitoring/air` | Smart Air Quality Monitoring | All | Inspect air readings | Open station | Sidebar › Monitor |
| `/app/monitoring/air/:stationId` | Air station | All | Inspect one station | Export readings | Air list, map |
| `/app/monitoring/soil` | Soil Health Monitoring | All | Inspect soil data | Open location | Sidebar › Monitor |
| `/app/monitoring/soil/:siteId` | Soil site | All | Inspect one site | Export readings | Soil list, map |
| `/app/monitoring/satellite` | Satellite-Based Analysis | All | View and compare imagery | Compare dates | Sidebar › Monitor |
| `/app/monitoring/sensors` | IoT Multi-Sensor Integration | R, A | View device registry | Open device | Sidebar › Monitor |
| `/app/monitoring/sensors/new` | Register device | A | Add a device | Register | Sensors page |
| `/app/monitoring/sensors/:deviceId` | Device profile | R (read), A | Check health, configure | Edit configuration | Sensors list |
| `/app/intelligence/risk` | AI Environmental Risk Analyzer | All | Review risk indications | Run analysis | Sidebar › Understand |
| `/app/intelligence/risk/:analysisId` | Risk analysis | All | Inspect evidence | Create intervention | Analyzer, dashboard |
| `/app/intelligence/forecasts` | Predictive Environmental Analytics | All | View forecasts | Change horizon | Sidebar › Understand |
| `/app/intelligence/recommendations` | AI Green Recommendation Engine | All | Get suggested actions | Inspect "Why this" | Sidebar › Understand |
| `/app/intelligence/recommendations/:recommendationId` | Recommendation | All | Evaluate one | Start intervention | List |
| `/app/reports` | Citizen Environmental Reporting | All | See own reports | New report | Sidebar › Participate |
| `/app/reports/new` | New report | All | Submit observation | Submit | Quick action, FAB |
| `/app/reports/:reportId` | Report detail | Owner, V, A; others see public fields | Track status | Add information | Lists, map |
| `/app/verification` | Community-Verified Data System | All | Browse observations, give feedback | Add feedback | Sidebar › Participate |
| `/app/verification/queue` | Review queue | V, A | Work through reviews | Claim item | Verification tab |
| `/app/verification/:observationId` | Observation review | All (read), V, A (decide) | Examine evidence | Record decision | Queue, list |
| `/app/waste` | Smart Waste Management Assistant | All | Sort or report waste | Identify waste | Sidebar › Participate |
| `/app/trees` | Smart Tree Tracking | All | Browse registry | Register tree | Sidebar › Participate |
| `/app/trees/new` | Register tree | All | Add tree | Save | Trees page |
| `/app/trees/:treeId` | Tree record | All | See history | Add observation | Registry, map |
| `/app/interventions` | Environmental Intervention Tracker | All | Browse and manage | New intervention | Sidebar › Act |
| `/app/interventions/new` | New intervention | All | Propose action | Submit proposal | Tracker, risk, recommendation, report |
| `/app/interventions/:interventionId` | Intervention | All; edit by lead and A | Track progress | Update milestone | Lists |
| `/app/impact` | Environmental Impact Tracker | All | Compare outcomes | Export | Sidebar › Act |
| `/app/impact/:recordId` | Impact record | All | Inspect evidence | Open intervention | Impact list |
| `/app/research` | My Research | All | Saved items, submissions | Submit resource (R) | Sidebar › Research Hub |
| `/app/notifications` | Notifications | All | Review alerts | Mark read | Top bar bell |
| `/app/profile` | Profile | All | View and edit identity | Save | Profile menu |
| `/app/settings/account` | Account | All | Email, password, deletion | Save | Profile menu |
| `/app/settings/notifications` | Notification preferences | All | Choose alerts | Save | Settings tabs |
| `/app/settings/privacy` | Privacy controls | All | Visibility, location sharing | Save | Settings tabs |
| `/app/settings/data` | Data preferences | All | Units, time zone, motion, export | Save | Settings tabs |
| `/app/admin/users` | Users & roles | A | Manage accounts | Change role | Sidebar › Administration |
| `/app/admin/stations` | Monitoring stations | A | Manage stations | Add station | Sidebar › Administration |
| `/app/admin/configuration` | Configuration | A | Categories, regions, reference ranges, TrustScore weights, integrations | Save | Sidebar › Administration |
| `/app/admin/content` | Content moderation | A | Publish research and initiatives | Publish | Sidebar › Administration |
| `/app/admin/audit` | Audit log | A | Trace changes | Filter | Sidebar › Administration |

### 7.5 System pages

| Route | Page | Shown when | Access | Purpose | Primary action | Navigation location |
|---|---|---|---|---|---|---|
| `*` | 404 Not found | Unknown route or record | All | Recover | Go to Dashboard or Home; search | None |
| `/access-denied` | Access denied | Signed in without permission | Signed in | Explain required role | Go back; contact administrator | None |
| `/session-expired` | Session expired | Auth lapsed | All | Re-authenticate and return | Sign in | None |
| `/error` | Something went wrong | Unhandled error | All | Recover | Retry; report problem | None |
| `/offline` | Offline | No connection and no cached view | All | Explain | Retry | None |
| `/maintenance` | Maintenance | Planned downtime | All | Inform | Check again | None |

---

## 8. Global application shell and navigation

Component: `AppShell` (signed in), `PublicShell` (public), `AuthShell` (authentication).

### 8.1 Desktop layout (`lg` and `xl`)

```
┌──────────────┬──────────────────────────────────────────────────────┐
│ EcoSphere AI │ TopBar: [Search ⌘K]          [+ Report] [🔔] [Avatar]│ 64px
│              ├──────────────────────────────────────────────────────┤
│ Dashboard    │ DemoBanner (when demo mode)                          │
│ Map          │ Breadcrumbs                                          │
│ MONITOR      │ PageHeader: Title · description      [Page actions]  │
│ UNDERSTAND   │ ContextBar: location · time range · filters          │
│ PARTICIPATE  │ ┌──────────────────────────────────────────────────┐ │
│ ACT          │ │ Content (max 1600px)                             │ │
│ Research Hub │ └──────────────────────────────────────────────────┘ │
│ ADMIN (A)    │                                                      │
│ ‹ Collapse   │                                                      │
└──────────────┴──────────────────────────────────────────────────────┘
  264px / 72px
```

### 8.2 `PrimaryNavigation` (sidebar)

| Group | Items |
|---|---|
| (top) | Dashboard, Map |
| Monitor | Water, Air Quality, Soil Health, Satellite, Sensors (R, A) |
| Understand | Risk Analyzer, Forecasts, Recommendations |
| Participate | Reports, Verification, Waste Assistant, Tree Tracking |
| Act | Interventions, Impact Tracker |
| (single) | Research Hub |
| Administration (A only) | Users & Roles, Stations, Configuration, Content, Audit Log |

- Charcoal surface (`graphite-900`), 264px expanded, 72px collapsed.
- Expanded: group eyebrows, icon and label. Groups are collapsible; the group containing the active route is always open.
- Collapsed: icons only; hovering or focusing an icon shows a tooltip; groups become icon buttons that open a flyout menu.
- Collapse state persists per user. Default: expanded at `xl`, collapsed at `lg`. Toggle button and `[` shortcut (ignored while typing).

| State | Treatment |
|---|---|
| Default | Muted light text |
| Hover | `slate-800` fill |
| Focus | 2px `--color-focus` ring inset |
| Active | `slate-800` fill, 2px sage bar at left, primary text, `aria-current="page"` |
| Disabled (not connected) | Muted, small "Not connected" tag; still navigable to an explanatory empty state |
| Permission-restricted | Hidden if the user could never see it (Administration). If obtainable (Sensors, Review queue), hidden from members in the sidebar; direct URL shows `/access-denied` with the required role |

### 8.3 `TopBar`

| Element | Behaviour |
|---|---|
| Brand | Shown in the top bar below `lg`; in the sidebar at `lg`+ |
| `GlobalSearch` | `⌘K` / `Ctrl+K`. Searches pages, stations, locations, reports the user may see, interventions, trees, research. Results grouped by type with provenance chips. Recent searches stored locally |
| Quick action "Report" | Opens `/app/reports/new` |
| `NotificationBell` | Unread count (text for screen readers). Popover with last 8 and "View all" |
| `ProfileMenu` | Name, role chips, Profile, Settings, Help, Sign out |
| Contextual actions | Never in the top bar; they live in `PageHeader` |

### 8.4 Breadcrumbs, titles and page actions

- Breadcrumbs: `Group / Module / Record`, for example `Monitor / Water / DEMO Station A`. Hidden on the dashboard. Below `md` show only a "‹ Parent" link.
- `PageHeader`: title (`display-s`), one-sentence purpose, at most one primary button and two secondary; further actions in an overflow menu.
- `ContextBar`: sticky row for location, time range and module filters. Selections persist across Monitor and Understand modules in the same session and are written to the URL query so views can be shared.
- `HelpDrawer`: a "?" button in `PageHeader` opens contextual help (what this shows, how to read it, limitations, glossary).

### 8.5 Mobile navigation (below `lg`)

Pattern: **bottom navigation plus full drawer**. Reason: the four most frequent field tasks stay within thumb reach, while all 16 modules remain in one grouped list.

| Bottom item (`BottomNavigation`, below `md`) | Destination |
|---|---|
| Home | `/app` |
| Map | `/app/map` |
| Report (raised centre button) | `/app/reports/new` |
| Reviews (V) or Activity (others) | `/app/verification/queue` or `/app/reports` |
| Menu | Opens `NavigationDrawer` |

- `NavigationDrawer`: left drawer, 86% width (max 360px), same groups as the sidebar, focus trapped, closes on route change, Escape or scrim tap.
- Tablet (`md`): no bottom bar; top bar with menu button and drawer.
- Bottom bar hides during the report wizard and full-screen map sheets. It respects safe-area insets.
- A skip link "Skip to content" is the first focusable element in every shell.

### 8.6 `PublicShell`

- Header (72px, transparent over hero then solid on scroll): wordmark; About, How It Works, Explore Map, Research, Community, Impact; right side "Contact", "Sign in", primary "Create account" (signed in: "Open app").
- Below `lg`: wordmark and menu button opening a full-height drawer.
- Footer (`SiteFooter`, charcoal): wordmark and one-line description; columns Platform, Research, Community, Support, Legal; responsible-data statement; no invented partner logos or certifications.

---

## 9. Public website page specifications

All public pages use `PublicShell`. Each has one `h1`, a unique document title, and ends with `SiteFooter`.

### 9.1 Home — `/`

**Goal:** explain the promise in ten seconds and lead to exploration.

| # | Section | Layout (desktop) | Content and behaviour | Mobile |
|---|---|---|---|---|
| 1 | Hero | Full-bleed `ink-950`, 92vh max 900px. Text columns 1–6, `earth-hero` 6–12 | Eyebrow "Environmental intelligence platform". H1: "Understand your environment. *Act on evidence.*" Support: "EcoSphere AI brings observations, monitoring data, analysis and community action into one transparent workspace." Buttons: "Explore the map" (primary), "How it works" (secondary). Caption: "Fig. 1 — Illustrative globe. Not live data." | Text first, still image below, buttons full width |
| 2 | Core promise | Reading column, large serif statement | "Every value shows where it came from, when it was recorded, and how far it can be trusted." Followed by an annotated `ProvenanceExample` card with `DEMO` | Annotations stack beneath |
| 3 | Platform overview | Horizontal six-step loop with contour connector | Observe, Validate, Understand, Assess risk, Act, Verify impact; each links to `/how-it-works#step` | Vertical timeline |
| 4 | Featured modules | Indexed editorial list in four groups (Monitor, Understand, Participate, Act) plus Research; hover reveals a preview image at right | All 16 module names listed with one line each. Not 16 identical cards | Accordion by group |
| 5 | Map preview | 12-column dark panel with static map and 3 layer toggles | `MapPreview` with `DEMO` markers. Button "Open full map" → `/explore` | Static image and button; no scroll-trapping map |
| 6 | Intelligence preview | 7/5 split: chart with uncertainty band; explanation | `SIMULATED` forecast; caption separates observed, inferred and unavailable | Chart then text |
| 7 | Impact story | Parchment band; three-stage "Observation → Intervention → Outcome" | Clearly titled "Illustrative example". No real-sounding organisation or place names | Vertical |
| 8 | Community | 5/7 split image and text | How to report and how review works. Button "Report an observation" (→ sign-in then `/app/reports/new`) | Stacked |
| 9 | Research | Two-column list of latest items | If none published: "The research library is being prepared." | Single column |
| 10 | Responsible data | Parchment panel, footnote style | "What we show, what we do not claim": provenance vocabulary, AI limitation, community review is not certification, not an emergency service | Same |
| 11 | Closing action | Dark band | "Start observing." Create account / Explore map | Stacked |

States: if 3D fails, still image without error message. If research or map preview cannot load, show section-level `ErrorState` with retry; the rest of the page remains usable.

### 9.2 About — `/about`

Layout: `display-l` title over reading column; sticky section index at left on `lg`+, horizontal chip index on mobile.

| Section | Content |
|---|---|
| Mission | "To connect environmental observation with informed, accountable action." |
| Vision | "Communities, researchers and decision-makers working from shared, traceable evidence." |
| Philosophy | The seven principles of §2.4 in plain language |
| Environmental intelligence approach | Figure: observation → quality check → context → analysis → uncertainty → action |
| Scientific transparency | Provenance vocabulary table, quality flags, what AI output is and is not, how corrections are made |
| Community-centred approach | Roles, review process, consent and privacy |
| Technology overview | Interface, data services, optional analysis models, sensor and satellite integration points, each marked "Planned" or "Prototype". No claim of operational capability |

Primary action: "See how it works". No team members, partners or awards unless supplied.

### 9.3 How It Works — `/how-it-works`

Six numbered stages. Desktop: sticky left visual (`terrain-relief` with highlighted layer) and scrolling right column. Mobile: vertical stepper with inline static figures.

| Stage | What happens | What the user sees | Limitation stated | Link |
|---|---|---|---|---|
| 1 Data Collection | Sensors, imports, community reports, imagery | Source types with provenance labels | "Sources must be connected; the prototype uses demo data." | `/explore` |
| 2 Data Validation | Format, range and completeness checks; community review | Quality flags, TrustScore explanation | "Checks reduce errors; they do not guarantee truth." | `/community` |
| 3 Environmental Intelligence | Context, trends, comparison | Sample chart | "Trends depend on coverage." | `/research` |
| 4 Risk Analysis | Indicators combined into a risk indication | Risk level with confidence | "An estimate, not a certified conclusion." | `/sign-up` |
| 5 Community Action | Reports become interventions | Milestone timeline | "Participation is voluntary; follow local safety rules." | `/community` |
| 6 Impact Verification | Before/after evidence and review | Impact record example | "Change observed is not always change caused." | `/impact` |

### 9.4 Environmental Impact — `/impact`

Public, aggregated view of module 06.

Hierarchy: title and `DemoBanner` → filters (region, category, period) → indicator summary strip → monitoring coverage map → verified observations over time → community contributions → intervention outcomes list → historical trends → methodology notes (parchment, with version and date).

| Element | Rule |
|---|---|
| Indicator summary | 4 `MetricCard`s: stations reporting, community-verified observations, contributions, interventions completed. In prototype all marked `DEMO` |
| Empty production state | "No verified records yet." Never show zero-filled charts as achievements |
| Outcomes | Each links to evidence and states measured, calculated or inferred |
| Small numbers | When a group has fewer than 5 contributors, hide contributor detail to protect privacy |

Mobile: metrics in a 2×2 grid; map becomes region list with coverage counts; filters in a bottom sheet.

### 9.5 Research Hub — `/research` and detail routes

Public face of module 15; the full layout and templates are in §12.15.

| Page element | Content |
|---|---|
| Hierarchy | Title → search → type tabs → category facets → results → "For researchers" |
| For researchers | How to submit a resource, request researcher access, citation guidance, licence guide, data variable and provenance conventions |
| Primary actions | Search, open item, copy citation |
| Mobile | Sticky search, facet sheet, single column; "For researchers" as an accordion |
| States | Empty library, no results, unavailable file (§12.15) |

### 9.6 Community — `/community`

Hierarchy: title and participation overview → "Four ways to contribute" (report, give feedback on observations, track trees, join an intervention) as an indexed list → recent community reports (public fields only, with status) → verified observations → initiatives → contribution explanation → guidelines summary with link.

- Contributor identity shown only according to the contributor's privacy setting; default is "Community member".
- No leaderboards in version 1, to avoid incentivising low-quality reports.
- Visitor actions requiring an account open sign-in with a `returnTo` parameter.
- Mobile: single column; sticky "Report an observation" button after the hero.

`/community/guidelines` covers: report what you observed; stay safe and do not trespass or touch hazardous material; do not photograph people or private property without consent; no accusations against named individuals; urgent danger goes to local emergency services; how moderation and appeals work.

### 9.7 Contact & Support — `/contact`

Layout: 5/7 split; left: guidance and expected next steps; right: tabbed form. Below: FAQ accordion with search.

| Tab | Fields (required *) |
|---|---|
| General | Name*, email*, subject*, message*, consent* |
| Partnership | Name*, email*, organisation*, area of interest*, message*, consent* |
| Research collaboration | Name*, email*, institution, research topic*, data needs, message*, consent* |
| Support | Email*, problem type*, page affected, description*, screenshot, consent* |

- Prototype behaviour: on submit show "Demo mode: your message was validated but not sent." Never show "Message sent" unless a delivery service confirms.
- A real contact address appears only when configured.
- FAQ topics: what data is real, who can see my report, how verification works, what AI does, how to delete my account, emergencies.

### 9.8 Explore Map — `/explore`

Read-only variant of module 04 (§12.4) in `PublicShell` without footer. Visitors see public layers with approximate locations for community reports. "Report here" and "Save view" prompt sign-in.

---

## 10. Authentication and account settings

### 10.1 `AuthShell`

Desktop: split 5/7; left charcoal panel with contour art and one principle; right form (max 420px). Mobile: form only with wordmark. No 3D, no marketing carousel.

### 10.2 Screens

| Screen | Fields and controls | Validation | Success | Failure |
|---|---|---|---|---|
| Sign in | Email, password with show/hide, "Keep me signed in", Forgot link, optional "Continue with Google" (only if configured) | Required; email format | Redirect to `returnTo` or `/app` | "Email or password is incorrect." Keep email. Rate-limit message with wait time |
| Create account | Display name, email, password, terms and privacy consent; optional "I am interested in researcher access" | Password 10+ characters, strength text; consent required; no composition puzzles | `/verify-email` | Do not reveal whether an email is registered; show neutral message and send guidance by email |
| Verify email | Address shown, Resend (60s cooldown), Change email | — | `/app` with onboarding | Expired link: resend |
| Forgot password | Email | Format | "If an account exists for this address, a reset link has been sent." | Network error with retry |
| Reset password | New password, confirm | Match and length | Sign-in with success notice | Expired token: request new link |

Allow paste and password managers (`autocomplete="email"`, `current-password`, `new-password`).

In the prototype without a configured auth service, offer a **Demo role switcher** (`DemoRoleSwitcher`) labelled "DEMO sign-in — no real account". It MUST be removed or disabled when real authentication is enabled.

### 10.3 First-run onboarding (skippable, 3 steps)

1. Choose an area of interest (search or "Use my location", with explanation before the browser permission prompt).
2. Choose topics (water, air, soil, waste, trees, land).
3. Choose notifications (all off by default except updates on your own reports).

### 10.4 Profile and settings

| Page | Contents |
|---|---|
| `/app/profile` | Avatar, display name, bio, roles (read-only), area of interest, contribution history. Researchers: affiliation, expertise, public profile toggle. "Affiliation is self-declared" unless verified by an administrator |
| Account | Change email (re-authenticate), change password, active sessions (when supported), request researcher or reviewer access, delete account |
| Notifications | Matrix of event × channel (in-app, email): report status, review requests (V), intervention milestones, station alerts for followed stations, research updates. Unavailable channels disabled with reason |
| Privacy | Name shown publicly (display name / "Community member"); location precision for public view (approximate by default); show profile; remove photo location metadata (on by default, locked on for public copies) |
| Data | Units, time zone, date format, default map layers, reduced motion override, data-saver (disables 3D), "Export my data" request |

Settings save per section with explicit "Save changes"; unsaved changes warn before leaving. Account deletion uses `ConfirmDialog` requiring typed confirmation and explaining what is deleted and what is anonymised (reviewed observations may be retained without identity, subject to the published privacy policy).

### 10.5 Role and permission matrix

`●` allowed · `◐` own records only · `—` not allowed

| Capability | visitor | member | researcher | reviewer | admin |
|---|---|---|---|---|---|
| View public pages, public map, research | ● | ● | ● | ● | ● |
| Submit reports, trees, feedback | — | ● | ● | ● | ● |
| Edit or withdraw reports | — | ◐ | ◐ | ◐ | ● |
| View precise report locations | — | ◐ | ◐ | ● | ● |
| Record review decisions | — | — | — | ● (not own) | ● (not own) |
| Run risk analyses | — | ● | ● | ● | ● |
| Bulk export with metadata | — | ◐ | ● | ● | ● |
| Submit research resources | — | — | ● | — | ● |
| Publish research and initiatives | — | — | — | — | ● |
| View device registry | — | — | ● | — | ● |
| Configure devices and stations | — | — | — | — | ● |
| Create intervention proposals | — | ● | ● | ● | ● |
| Approve intervention proposals | — | — | — | ● | ● |
| Verify intervention outcomes | — | — | — | ● (not participant) | ● (not participant) |
| Manage users, configuration, audit | — | — | — | — | ● |

UI hiding is not security. Every permission MUST also be enforced by the data service rules.

### 10.6 Restricted states

| Situation | UI |
|---|---|
| Visitor tries a member action | Dialog "Sign in to continue", with return to the same place |
| Signed in, wrong role, direct URL | `/access-denied`: "This page requires reviewer access." Back and Request access |
| Action visible but conditionally blocked | Disabled button with visible reason text, e.g. "You cannot review your own submission." |
| Role removed during session | Next action shows toast "Your access has changed" and refreshes navigation |
| Admin-only controls | Not rendered at all for other roles |

---

## 11. Role-based dashboard specifications

Route `/app`. One dashboard framework; panels vary by role.

### 11.1 Desktop layout (12 columns)

```
PageHeader: "Good morning, {name}" · area selector · time range · [Report observation]
┌ Environmental intelligence summary (8) ────────┐┌ Quick actions (4) ┐
│ plain-language summary + 4 MetricCards         ││                   │
└────────────────────────────────────────────────┘└───────────────────┘
┌ Environmental map preview (8) ─────────────────┐┌ Risk overview (4) ┐
└────────────────────────────────────────────────┘└───────────────────┘
┌ Recent observations (7) ───────────┐┌ Pending tasks by role (5) ────┐
└────────────────────────────────────┘└───────────────────────────────┘
┌ Monitoring coverage (4) ┐┌ Data-quality overview (4) ┐┌ Community (4)┐
└─────────────────────────┘└───────────────────────────┘└──────────────┘
┌ Recent interventions (8) ──────────────────────┐┌ Notifications (4) ┐
└────────────────────────────────────────────────┘└───────────────────┘
```

### 11.2 Panels

| Panel (component) | Shows | Interaction | Empty state |
|---|---|---|---|
| Intelligence summary (`IntelligenceSummaryPanel`) | Templated sentences from available records only, each with a source link; 4 metrics: observations in period, stations reporting, open reports, active interventions | Sentence opens its evidence | "Not enough data for a summary in this area yet." |
| Monitoring coverage (`CoveragePanel`) | Stations by domain and status; domains with none say `UNAVAILABLE` | Opens module | "No stations are configured here." |
| Recent observations (`ObservationList`) | 6 latest with provenance, time, location, status | Row opens detail | "No observations yet. Be the first to report." |
| Risk overview (`RiskSummaryPanel`, compact) | Latest indication per category with level, confidence, date | Opens analysis | "No analysis has been run for this area." |
| Map preview (`MapPreview`) | Selected area with latest markers | "Open map" keeps area and filters | Basemap with "No data layers for this area." |
| Community activity (`ActivityFeed`) | Reports, feedback, tree records, initiative updates | Opens item | "No recent activity." |
| Pending tasks (`TaskInbox`) | Role-specific (below) | Primary action per row | "Nothing needs your attention." |
| Recent interventions (`InterventionList`) | Title, stage, next milestone, progress | Opens intervention | "No interventions yet." |
| Data quality (`DataQualityPanel`) | Share of readings by quality flag, stale sources, incomplete reports; always with counts | Opens filtered list | "No readings to assess." |
| Notifications (`NotificationList`) | Latest 5 | Mark read, open | "You're up to date." |
| Quick actions (`QuickActions`) | Role-specific | Direct links | — |

### 11.3 Role differences

| Role | Pending tasks | Quick actions | Extra panels / order changes |
|---|---|---|---|
| visitor | No dashboard; `/app` redirects to sign-in | Public pages provide "Explore map" | — |
| member | Own reports needing information; own tree check-ins; intervention tasks | Report, Identify waste, Register tree, Open map | "My contributions" replaces data-quality panel; plain-language mode |
| researcher | Saved searches with new items; export jobs; submissions awaiting publication | Compare data, Run forecast, Search research, Export | Data-quality panel moves to row 2; "Saved views" panel |
| reviewer | Review queue count, oldest age, items assigned to me, interventions awaiting verification | Open queue, Resume review | Pending tasks moves to row 1, 8 columns |
| admin | Stale or offline devices, access requests, content awaiting publication, flagged items | Add station, Manage users, Configuration, Audit | "System integrations" panel: each service shows Connected, Not connected or Simulated |

Multi-role users see the union of tasks, grouped by role. No role switcher in production.

### 11.4 Mobile and tablet

- Phone order: Quick actions (horizontal 4-up) → Pending tasks → Intelligence summary → Risk overview → Recent observations → Map preview (static) → Interventions → Coverage → Data quality → Community.
- Metrics 2×2. Panels below the fifth are collapsed accordions with a one-line summary.
- Tablet: two columns; summary and map span both.

### 11.5 States

Panels load independently with skeletons matching their shape. One failed panel shows its own `ErrorState`; the page never blocks. New users see `OnboardingChecklist` (choose area, submit a first report, explore the map, read how verification works) in place of empty panels.

---

## 12. Sixteen feature-module specifications

### 12.0 Rules shared by all modules

Each module inherits these; they are not repeated.

- Shell: `AppShell` with `PageHeader`, `ContextBar`, `HelpDrawer` and, in demo mode, `DemoBanner`.
- Every value renders through `MeasurementValue` or sits beside a `DataProvenanceLabel` (§15).
- Loading: shape-matched `Skeleton`. Network failure: `ErrorState` with "Retry", filters preserved. Offline: `OfflineBanner` with last-loaded time. Permission: §10.6.
- Every chart has a "View as table" toggle. Every map has a list alternative.
- Exports include units, timestamps (UTC), source, provenance, quality, location precision and any demo marker.
- Filters live in the URL query. "Clear all" is always available when any filter is active.

### 12.1 Feature 01 — AI Environmental Risk Analyzer

**Purpose:** summarise available evidence into a risk indication that shows how it was formed. **Users:** members (plain summary), researchers (inputs and method), reviewers, admins.
**Routes:** `/app/intelligence/risk`, `/app/intelligence/risk/:analysisId`.

**Desktop layout**

```
ContextBar: [Location] [Category: water | air | soil | waste | land | trees] [Period] [Run analysis]
┌ RiskSummaryPanel (8): level · confidence · data quality ┐┌ Data availability (4) ┐
└─────────────────────────────────────────────────────────┘└───────────────────────┘
┌ Risk indicators (12): table of indicators and contribution ─────────────────────┐
┌ EvidenceLedger (12): MEASURED / REPORTED | INFERRED | UNAVAILABLE ──────────────┐
┌ Historical comparison (7) ───────────────┐┌ Suggested follow-up actions (5) ────┐
┌ Sources and references (7) ──────────────┐┌ Method, version, limitations (5) ───┐
```

**Mobile:** summary card → three-segment control (Evidence / Trend / Actions) → sources and limitations accordions. Context selectors collapse into one "Area · Category · Period" button opening a sheet.

**Hierarchy and components**

1. `RiskSummaryPanel`: `RiskLevelIndicator` (Low, Moderate, High, Very high, Insufficient data), `ConfidenceIndicator` (Low, Medium, High, Not assessed), quality summary, generated time, label `INFERRED`, and the fixed line "An analytical estimate, not a certified scientific conclusion."
2. `DataAvailabilityPanel`: each expected input marked available, stale or `UNAVAILABLE`, with count and newest timestamp.
3. Indicator table: indicator, latest value and unit, provenance, quality, reference range (or "No reference range configured"), direction of contribution (raises, lowers, neutral, unknown).
4. `EvidenceLedger`: three visibly separate columns. Measured evidence (including imported and community-reported, each labelled); model inference (dashed edge, `--color-inferred`); unavailable information.
5. Historical comparison chart of selected indicator against a chosen earlier period.
6. `ActionSuggestionList`: proportionate steps ("Collect another sample", "Request review", "Create intervention", "Contact a qualified professional").

**Controls:** location search or map pick, category, period, indicator toggle, compare period, "Run analysis", "Save", "Export", "Create intervention", "See recommendations".

**Flows**

- Select location and category → availability preview appears **before** running → Run → progress steps (Gathering evidence, Checking quality, Analysing) → result saved with ID and version.
- Open an indicator → drawer with raw records and their provenance.

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "Choose a location and category to begin." |
| Insufficient data | Level shows "Insufficient data" (never Low). "There is not enough recent evidence to indicate a risk level." Lists what is missing |
| Loading | Step progress with Cancel |
| Error | "The analysis could not be completed. Your selections are saved." Retry |
| Service not connected | "No analysis model is connected. You can view a DEMO result." |
| Success | Result with toast "Analysis saved to history" |
| Outdated | Banner when newer evidence exists: "New observations since this analysis." Re-run |

**Permissions:** visitors see only a `DEMO` preview on public pages; members run and view own and shared analyses; admins configure reference ranges.
**Provenance:** result `INFERRED` (plus `DEMO` when applicable); each input keeps its own label.
**Help:** "What does confidence mean?", "Why can a level be Insufficient data?", "Risk is not the same as proof of harm."
**Connections:** inputs from 03, 05, 07, 08, 09, 11; links to 02, 13, 16; shown on dashboard and map.

### 12.2 Feature 02 — Predictive Environmental Analytics

**Purpose:** show how an indicator has behaved and how it might behave, with uncertainty. **Users:** researchers first; members with plain summary.
**Route:** `/app/intelligence/forecasts`.

**Desktop layout**

```
ContextBar: [Location] [Indicator] [History window] [Horizon: 24h | 7d | 30d | custom]
┌ ForecastChart (9): observed | forecast | uncertainty ┐┌ ModelInfoCard (3) ┐
│                                                      ││ + availability    │
└──────────────────────────────────────────────────────┘└───────────────────┘
┌ Historical vs predicted (7) ──────────┐┌ Limitations (5, parchment) ─────┐
┌ Forecast values table (12) ─────────────────────────────────────────────┐
```

Horizon options shown depend on data cadence; unsupported horizons are disabled with a reason.

**Mobile:** indicator and horizon chips → chart (fixed 280px height, pinch zoom off, brush by two handles) → summary sentence → model info, limitations, table as accordions. Landscape offers a full-screen chart.

**Components**

- `ForecastChart`: observed solid `--series-1`; forecast dashed `--color-inferred`; 80% and 95% bands when the model provides them, otherwise "No uncertainty estimate provided"; vertical "Forecast starts" rule; gaps left as gaps.
- `ModelInfoCard`: model name, version, training period, last run, input features, evaluation metric if genuinely available, else "Not evaluated".
- `DataAvailabilityPanel`: percentage of expected points present in the history window, gaps listed.
- Back-test comparison: past predictions against later observations, only if stored.

**Controls:** indicator, location or station, window, horizon, second series for comparison, toggle bands, export, save view.

**Flows:** choose indicator → availability check → view forecast → hover or focus points for values and interval → open "Historical vs predicted" → export or save.

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "Select an indicator and location." |
| Not enough history | "A forecast needs more historical data. {n} points available." Shows history only |
| No real data | Full chart watermarked "SIMULATED FORECAST"; every tooltip repeats it |
| Loading | Chart skeleton; previous result dimmed while updating |
| Error | "Forecast unavailable. Historical data is still shown." |
| Success | Updated chart and polite live announcement of horizon and indicator |

**Permissions:** members view; researchers and admins export full values and parameters.
**Provenance:** history keeps its labels; forecast `INFERRED`; simulated adds `SIMULATED`.
**Help:** reading uncertainty bands; why wider means less certain; forecasts are not warnings.
**Connections:** series from 03, 08, 09, 10; forecasts referenced by 01 (marked inferred); can set a baseline note in 16 but never counts as measured outcome.

### 12.3 Feature 03 — Smart Water Monitoring

**Purpose:** inspect water measurements by location with quality and history. **Users:** all signed-in roles.
**Routes:** `/app/monitoring/water`, `/app/monitoring/water/:stationId`.

**Desktop layout (overview)**

```
Header band: water-surface visual (decorative) + station count by status
ContextBar: [Location] [Status] [Parameter] [Period] [Quality]
┌ StationList (4): name, status, last reading ┐┌ EnvironmentalMap (8) ───────┐
└─────────────────────────────────────────────┘└─────────────────────────────┘
┌ ParameterGrid (12): pH · Turbidity · Dissolved O₂ · Temperature · Conductivity ┐
┌ Time-series (8) ─────────────────────────┐┌ Quality flags summary (4) ───┐
┌ Observation history table (12) ──────────────────────────────────────────┐
```

The station page shows the same without the list, adding station metadata (source type, instrument, calibration date if recorded, expected interval, location precision).

| Parameter | Unit | Notes |
|---|---|---|
| pH | pH (unitless) | Show temperature at measurement if recorded |
| Turbidity | NTU | Show method |
| Dissolved oxygen | mg/L | Percent saturation only if supplied |
| Temperature | °C | |
| Electrical conductivity | µS/cm | State if temperature-compensated |

**Mobile:** status chips → station list or map switch → on station: parameter cards in a 2-column grid (unsupported parameters read "Not measured") → one chart with parameter selector → history as stacked rows.

**Components and controls:** `StationStatusBadge` (Online, Delayed, Offline, Manual sampling, Simulated), `ParameterCard` (value, unit, timestamp, flag, sparkline), `TimeSeriesChart` with reference range only if configured, `MeasurementDrawer` (method, instrument, collector, flags, raw value, edits), compare two stations, export.

**Flows:** filter → select station → read latest values → select parameter → inspect point → open measurement details → export or send to risk analysis.

**Mandatory safety statement** (persistent under the parameter grid): "These readings describe selected physical and chemical properties. They do not show whether water is safe to drink or use." No "Safe", "Clean" or "Potable" badge exists anywhere.

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "No water monitoring locations in this area." Admin: Add station; member: Report a water concern |
| No readings in period | "No readings between {from} and {to}." Last available date offered |
| Stale | Values shown muted with "Last reading {age} ago" and Delayed badge |
| Suspect value | Flag icon, excluded from summary statistics by default, toggle to include |
| Error / Loading | §12.0 |
| Success | Export ready toast with file name |

**Permissions:** read for all roles; manual reading entry by researcher and admin (labelled `MEASURED`, method required); station configuration admin only.
**Provenance:** `MEASURED`, `IMPORTED`, `COMMUNITY-REPORTED` or `SIMULATED` per reading.
**Help:** what each parameter indicates; what a quality flag means.
**Connections:** devices from 10; map 04; risk 01; forecasts 02; baselines for 16 and 06.

### 12.4 Feature 04 — Live Environmental Map

**Purpose:** one geographic view of observations, stations and reports. **Users:** everyone.
**Routes:** `/app/map`, public `/explore`.

"Live" is the module name. A "Live" status indicator appears **only** when a connected feed is currently delivering; otherwise show "Updated {time}" or "Demo data".

**Desktop layout**

```
┌ TopBar ─────────────────────────────────────────────────────────────┐
│┌ MapFilterPanel 320px ┐                     ┌ LocationDetailDrawer ┐│
││ search               │   EnvironmentalMap  │ 400px (on selection) ││
││ layers, filters      │   (fills viewport)  │                      ││
│└──────────────────────┘          [+ − ⌖ ⧉]  └──────────────────────┘│
│ MapLegend (bottom-left) · SourceAttributionBar (bottom, always)     │
└─────────────────────────────────────────────────────────────────────┘
```

**Mobile:** `SegmentedControl` **Map | List** fixed under the top bar. Map is full height with floating search and a "Filters (n)" button. Selecting a marker opens a bottom sheet (peek 25%, half 55%, full). List view shows the same filtered results sorted by distance or recency.

**Layers and markers**

| Layer | Marker shape | Verified | Unverified |
|---|---|---|---|
| Water | Drop | Solid fill + check notch | Outline, dashed |
| Air | Circle with lines | same rule | same rule |
| Soil | Square | same rule | same rule |
| Reports | Flag pin | same rule | same rule |
| Stations | Hexagon | Status icon (online, delayed, offline) | Simulated: hatched with "S" |

Optional overlays: heatmap (only with stated metric and enough points), trees, interventions, satellite layer.

**Controls:** location search, layer toggles, category, date range, verification status, source type, quality, zoom in/out, locate me (asks permission with reason), reset view, basemap light/dark, share link, "Report here".

**`LocationDetailDrawer`:** title, location precision, layer, latest values with units and times, provenance and verification badges, source, attached evidence thumbnails, actions (Open record, Analyse risk, Report here).

**Flows:** search place → toggle layers → filter → click marker or cluster → read drawer → open record. Keyboard: list view and a "Results" panel allow selecting any item without pointer use; map supports arrow pan and +/− zoom.

**States**

| State | Behaviour and copy |
|---|---|
| Empty area | Basemap stays; card "No data for these layers here." Buttons: Clear filters, Zoom out |
| Layer unavailable | Toggle disabled: "Satellite layer — Not connected" |
| Basemap fails | List view opens automatically with explanation |
| Loading | Thin progress bar; existing markers remain |
| Location denied | "Location access is off. Search for a place instead." |
| Success | Result count announced: "{n} results shown" |

**Permissions:** public sees approximate community-report positions (area circle, no exact pin); precise positions only for owner, reviewer, admin.
**Provenance:** `SourceAttributionBar` lists basemap attribution, active layer sources and newest and oldest timestamps in view.
**Help:** legend explanation; why some locations are approximate; a blank area means no data, not no problem.
**Connections:** every spatial module deep-links with `?layers=&focus=`.

### 12.5 Feature 05 — Citizen Environmental Reporting

**Purpose:** let anyone submit a clear, safe, trackable observation. **Users:** members and above.
**Routes:** `/app/reports`, `/app/reports/new`, `/app/reports/:reportId`.

**Categories:** Water pollution, Air pollution, Waste disposal, Soil contamination, Deforestation, Other environmental concern.

**Desktop layout (wizard):** left `Stepper` (3 columns), form (6), guidance panel (3). Footer: Back, Save draft, Continue.
**Mobile:** one question group per screen, progress "Step 2 of 6", sticky Continue; camera and "Use my location" prominent.

| Step | Fields (required *) | Validation and behaviour |
|---|---|---|
| 1 Category | Category* (large radio tiles with examples) | Urgent-danger note with advice to contact local emergency services |
| 2 Describe | Title*, what you observed* (20–2000 characters), category-specific optional prompts (colour, smell, extent) | Advise "Describe what you saw, not who you think is responsible." Do not instruct touching or smelling hazardous material; smell prompt says "only if noticed from a safe distance" |
| 3 Location | Map pin or search or device location*, accuracy shown, landmark note, public precision choice | Warn if accuracy worse than 100 m; manual adjust allowed |
| 4 When and evidence | Date and time observed* (not in future), ongoing?; photos or documents (optional, `EvidenceUploader`) | Up to 5 files, JPG/PNG/WebP/PDF, 10 MB each (configurable). Privacy guidance: avoid faces, licence plates, private interiors |
| 5 Review | Summary with Edit per section, duplicate check, consent* | `DuplicateWarning` lists nearby similar recent reports: "Add your evidence to an existing report" or "Submit as new" |
| 6 Confirmation | Report ID, status, what happens next | Buttons: Track this report, Report another |

Draft autosaves locally every change; photo location metadata is stripped from public copies.

**Controls:** Back, Continue, Save draft, discard, location search and "Use my location", add or remove evidence, per-section Edit; on My reports: search, status tabs, category and date filters, sort.

**Main flows:** new report → six steps → confirmation → tracking; resume draft; respond to "Needs information"; add evidence to an existing report from the duplicate warning; withdraw.

**My reports (`/app/reports`):** tabs All, Drafts, In review, Needs information, Closed; `DataTable` (ID, title, category, status, submitted, last update) becoming cards on mobile.

**Report detail:** header with `VerificationBadge` → `StatusTimeline` (who by role, when, note) → observation, map, evidence → reviewer messages → actions (Add information, Withdraw, View linked intervention).

**Status values:** Draft → Submitted → Under review → Needs information → Community-verified / Not verified / Duplicate / Withdrawn. "Not verified" copy: "The available evidence was not sufficient. This does not mean your observation was false."

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "You haven't submitted a report yet." Start a report |
| Upload progress | Per file percentage, Cancel, Retry |
| Upload failure | "Photo 2 didn't upload. Your report text is saved." |
| Offline | "You're offline. The report is saved as a draft on this device." No automatic claim of submission |
| Validation | Error summary at top, inline messages, focus moves to first error |
| Success | Confirmation screen; in demo: "DEMO submission — stored on this device only." |

**Permissions:** owner edits until review starts, then may only add information; withdraw with confirmation.
**Provenance:** `COMMUNITY-REPORTED` + review status.
**Help:** good evidence tips, privacy, safety, how review works.
**Connections:** feeds 07, 04, 14 (waste reports), 01; can start 16.

### 12.6 Feature 06 — Environmental Impact Tracker

**Purpose:** show what changed, how that is known, and which actions relate. **Users:** all; public summary at `/impact`.
**Routes:** `/app/impact`, `/app/impact/:recordId`.

**Desktop layout**

```
ContextBar: [Region] [Category] [Period] [Evidence type] [Export]
┌ Indicator strip (12): selected indicators with trend ─────────────┐
┌ Historical performance (8) ───────────┐┌ Map of impact records (4) ┐
┌ BeforeAfterComparison (12) ───────────────────────────────────────┐
┌ Intervention outcomes (7) ────────────┐┌ Verified records (5) ─────┐
┌ Reports and methodology (12) ─────────────────────────────────────┐
```

**Mobile:** indicators carousel with visible page count → trend chart → before/after stacked (Before above After) → records list; filters in sheet.

**Evidence types, always visually separate:** **Directly measured** (solid, `MEASURED`), **Calculated** (`CALCULATED`, formula shown), **Estimated** (`INFERRED`, hatched, assumptions shown). They are never summed into one total.

**Components:** `MetricCard` with `TrendIndicator` (arrow, signed change, plain word; direction of "improvement" defined per indicator), `BeforeAfterComparison` (same unit, method and station required, otherwise "Not directly comparable" banner), `ImpactRecordTable`, `ExportDialog` (CSV, PDF summary; PDF is future unless implemented).

**Flows:** choose region and period → view trend with intervention markers → open an outcome → compare before and after → open evidence → export.

**Caution text on every comparison:** "Change after an action does not by itself show the action caused it."

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "No impact records yet. Records appear after interventions report outcomes." |
| Baseline missing | "No baseline recorded. A before/after comparison is not possible." |
| Pending verification | Record shown with Under review badge, excluded from verified totals |
| Export | Progress, then "Export ready"; failure keeps options |
| Error / Loading | §12.0 |

**Permissions:** all view; researchers export full detail; verification per §10.5.
**Provenance:** per value; verified records show reviewer role and date.
**Help:** measured vs calculated vs estimated.
**Connections:** records created by 16; indicators from 03, 08, 09, 12, 14; surfaces on `/impact`.

### 12.7 Feature 07 — Community-Verified Data System

**Purpose:** transparent review of submitted observations. **Users:** members (browse, feedback), reviewers and admins (decide).
**Routes:** `/app/verification`, `/app/verification/queue`, `/app/verification/:observationId`.

**Desktop layout (review workspace)**

```
┌ Queue list (3) ┐┌ EvidenceViewer + details (6) ─────┐┌ Review panel (3) ──┐
│ filters, age,  ││ photos, map, description, time,   ││ TrustScoreCard     │
│ category       ││ metadata, nearby records          ││ ReviewChecklist    │
│                ││ community feedback, history       ││ Decision + reason  │
└────────────────┘└───────────────────────────────────┘└────────────────────┘
```

Browse view: filterable table or cards with status and TrustScore.
**Mobile:** queue → detail with tabs Evidence, Location, History, Feedback → sticky "Review" button opening full-screen decision sheet.

**TrustScore (`TrustScoreCard`, rubric version TS-1)** — a 0–100 **evidence completeness** score. Weights are a design default, configurable by an administrator, and not scientifically validated.

| Factor | Max | Rubric |
|---|---|---|
| Source | 25 | Anonymous or unknown 0; registered member 10; member with previously verified submissions 15; documented instrument or institutional source 25 |
| Timestamp | 15 | Missing 0; user-entered 8; consistent with file metadata or device record 15 |
| Location precision | 20 | Area only 5; within 1 km 10; within 100 m 15; within 20 m 20 |
| Evidence completeness | 25 | Description only 5; one photo or reading 15; two or more independent items 25 |
| Review status | 15 | Not reviewed 0; one reviewer 10; reviewer plus independent corroboration 15 |

Bands: 0–39 Limited, 40–69 Partial, 70–100 Strong. The card always shows the breakdown, what would raise it, rubric version, and: "This score describes how complete the supporting evidence is. It does not prove the observation is true, and community review is not scientific certification." Never show the number without the band word. Community votes do not change the score.

"Source reliability" is shown as factual history ("3 earlier submissions verified, 0 not verified"), visible to reviewers only, never as a public personal rating.

**Reviewer workflow:** Claim (locks 30 minutes) → check list (location plausible, time plausible, evidence relevant, privacy safe, duplicate checked) → decision: Community-verify, Request information, Mark duplicate (select original), Not verify, Escalate to admin → reason required for all except verify → confirm → next item.

**Community feedback:** structured choices "I observed this too" (with date), "Information seems incorrect" (explain), "Possible duplicate"; moderated comments; no downvote counts.

**States**

| State | Behaviour and copy |
|---|---|
| Empty queue | "No observations are waiting for review." |
| Claimed by another | Read-only with "Being reviewed. Try another item." |
| Conflict | "This record changed while you were reviewing. Reload to see updates." Notes preserved |
| Own submission | Decision disabled with reason |
| Decision saved | Toast with "Open next". Correction requires a new decision entry; history is append-only |
| Missing evidence file | "Evidence could not be loaded." Retry; verify button disabled until reviewed or noted |

**Permissions:** see §10.5. Reviewer identity public as "Reviewer"; admins see account.
**Provenance:** origin label unchanged by review; review badge added.
**Help:** review standard, bias reminders, appeals.
**Connections:** intake from 05, 12, 14, 16 evidence; verified status flows to 04, 01, 06.

### 12.8 Feature 08 — Smart Air Quality Monitoring

**Purpose:** inspect air measurements, station health and trends. **Users:** all signed-in roles.
**Routes:** `/app/monitoring/air`, `/app/monitoring/air/:stationId`.

**Desktop layout**

```
Header band: air-particles (illustrative) + station health summary
ContextBar: [Location] [Pollutant] [Period] [Source type] [Quality]
┌ Geographic distribution map (8) ───────────┐┌ Alerts (4) ──────────────┐
┌ Pollutant cards (12): PM2.5 · PM10 · gases only if available ─────────┐
┌ Trend chart with averaging control (8) ────┐┌ Station health (4) ──────┐
┌ Station table (12) ───────────────────────────────────────────────────┐
```

| Measurement | Unit | Display rule |
|---|---|---|
| PM2.5, PM10 | µg/m³ | State averaging period (raw, 1 h, 24 h) |
| NO₂, O₃, SO₂ | µg/m³ or ppb as supplied | Card rendered only if the station reports it; never converted without stated assumptions |
| CO | mg/m³ or ppm | Same |

No air-quality index is shown by default. An index MAY be enabled only with a named standard, its version, correct averaging periods and sufficient data; then its name appears beside every value.

**Mobile:** nearest or followed station first → pollutant cards 2-up → trend → health → map via Map/List switch.

**Components:** `StationHealthPanel` (status, last communication, completeness, calibration note), `ParameterCard`, `TimeSeriesChart`, `EnvironmentalAlert` (threshold, source of threshold, measured value, time, averaging period; "Based on configured reference range"), distribution map using points; interpolated surfaces are not shown unless method and uncertainty are provided.

**Source distinction:** physical stations (`MEASURED`, solid hexagon), external feeds (`IMPORTED`, with provider), simulated (`SIMULATED`, hatched). Source filter defaults to all, with labels on each.

**Flows:** pick location → read latest → change averaging → inspect exceedance → follow station for alerts → export.

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "No air quality stations here." |
| Offline station | "Station offline since {time}." Last values muted |
| No threshold configured | Alerts panel: "Alerts are off because no reference range is configured." Never "No risk" |
| Low completeness | "Only {x}% of expected readings. Averages may be misleading." |
| Success | "You'll be notified about this station." (only if notification delivery exists; else "Followed") |

**Permissions:** follow by members; thresholds and stations admin only.
**Provenance:** per reading and per averaged value (`CALCULATED`).
**Help:** averaging periods; not medical advice.
**Connections:** 10, 04, 01, 02, notifications.

### 12.9 Feature 09 — Soil Health Monitoring

**Purpose:** track soil conditions by site with methods and quality. **Users:** researchers, members, admins.
**Routes:** `/app/monitoring/soil`, `/app/monitoring/soil/:siteId`.

**Desktop layout**

```
ContextBar: [Region] [Site] [Depth] [Period] [Method]
┌ Site map (7) ────────────────────┐┌ Condition overview (5) ────────┐
┌ Parameter cards (12): Moisture · pH · Temperature · EC · Nutrients* ┐
┌ Trend chart with sampling points (8) ─────┐┌ Methods and quality (4)┐
┌ Sample records table (12) ───────────────────────────────────────┐
```

| Parameter | Unit | Rule |
|---|---|---|
| Moisture | % volumetric (or % gravimetric, stated) | Never mix the two in one series |
| pH | pH | State suspension method |
| Temperature | °C | State depth |
| Electrical conductivity | dS/m | State extract method |
| Nutrients (N, P, K, organic carbon) | mg/kg or % | **Only rendered if records exist**; otherwise a single line "Nutrient data not collected at this site" |

**Condition overview:** per parameter, "Within configured range", "Outside configured range", "No range configured" or "No data". No single composite "soil health score" in version 1.

**Mobile:** site list → site page with depth selector → parameter cards → chart (points not joined across long gaps) → method accordion → "Add sample" for permitted roles.

**Components and controls:** `ParameterCard`, `TimeSeriesChart` (discrete sampling style), `MethodNote`, `SampleForm` (date, depth*, parameters with units, method*, instrument or lab, note, attachment), depth and method filters, export.

**Flows:** select site → choose depth → compare dates → inspect sample → add sample (researcher/admin) → validation → saved as `MEASURED`, quality "Not assessed".

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "No soil monitoring sites yet." |
| One sample only | Value shown without trend: "At least two samples are needed to show change." |
| Mixed methods | Warning and separate series |
| Validation | "pH must be between 0 and 14." Values preserved |
| Success | "Sample added to {site}." |

**Permissions:** read all; add samples researcher and admin; members report soil concerns through 05.
**Provenance:** per sample; lab imports `IMPORTED` with provider.
**Help:** sampling depth, why methods matter.
**Connections:** 10 (probes), 04, 01, 12 (site conditions), 16.

### 12.10 Feature 10 — IoT Multi-Sensor Integration

**Purpose:** register, observe and configure devices honestly. **Users:** researchers (read), administrators (manage).
**Routes:** `/app/monitoring/sensors`, `/app/monitoring/sensors/new`, `/app/monitoring/sensors/:deviceId`; stations are grouped locations managed at `/app/admin/stations`.

**Desktop layout (registry):** summary strip (Physical connected, Physical not connected, Simulated — **counted separately**) → filters → `DataTable`: Name, ID, Type, Mode (Physical/Simulated), Station, Connection, Health, Last communication, Ingestion.
**Device profile:** header (name, mode chip, status) with tabs **Overview · Measurements · Ingestion · Configuration · Integration · History**.
**Mobile:** device cards with status and last seen; profile tabs become a select; configuration is allowed but long JSON is read-only.

| Tab | Contents |
|---|---|
| Overview | Type, model, measured parameters and units, station, install date, firmware, battery and signal if reported |
| Measurements | Time-series and raw table with flags |
| Ingestion | Last received, accepted, rejected with reason, delay; payload sample with secrets removed |
| Configuration | Reporting interval, parameter mapping, unit mapping, delayed/offline thresholds |
| Integration | Protocol, MQTT topic pattern, QoS, broker host label (no password), payload format, setup steps |
| History | Calibrations, maintenance, configuration changes |

**Status:** Never connected, Online, Delayed, Offline, Disabled; plus mode Simulated. A simulated device can never display "Online"; it shows "Simulating".

**Credentials:** never displayed, stored in client code or exported. UI shows "Credential configured on server" with "Rotate" (future, server action). A one-time secret, if a future server issues one, is shown once with clear warning.

**`SensorSimulator` (demo mode):** choose parameter profile, interval, noise, dropout; Start/Stop; banner "SIMULATOR — values are generated, not measured." Runs in the browser only and writes only `SIMULATED` records.

**Flows (register):** identity → type and parameters → station and location → protocol → review → create → "Waiting for first message" (not "Connected"). Disable or delete uses `ConfirmDialog`; deletion keeps historical records marked with retired device.

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "No devices registered." Register device · Try the simulator |
| Never connected | "No message received yet." Setup checklist |
| Offline | "No message for {duration}. Expected every {interval}." |
| Rejected payloads | Count with reasons ("Unknown unit", "Timestamp missing") |
| Ingestion service absent | "Live ingestion is not connected in this prototype." |
| Success | "Configuration saved. Applies from the next message." only if a server confirms; otherwise "Saved in demo." |

**Permissions:** §10.5.
**Provenance:** physical readings `MEASURED`; simulated `SIMULATED`.
**Help:** MQTT basics, topic naming, why secrets are hidden.
**Connections:** supplies 03, 08, 09; health to dashboard and audit log.

### 12.11 Feature 11 — Satellite-Based Analysis

**Purpose:** view and compare imagery and derived layers with metadata. **Users:** researchers, members (guided view).
**Route:** `/app/monitoring/satellite`.

**Desktop layout**

```
┌ AOI & dates (3) ┐┌ ImageryViewer (6) ──────────────┐┌ Layers & metadata (3) ┐
│ area selector   ││ swipe | side-by-side | single   ││ layer, opacity        │
│ date timeline   ││ scale bar, north, attribution   ││ MetadataPanel         │
└─────────────────┘└─────────────────────────────────┘└───────────────────────┘
┌ Change summary (7) ──────────────┐┌ Analysis history (5) ────────────────┐
```

**Mobile:** viewer first (4:3), date chips, compare via a before/after toggle (swipe handle optional with buttons as alternative), layers and metadata in bottom sheet, area chosen by search or saved area (polygon drawing is tablet+).

**Layers:** True colour, Vegetation index (named, e.g. NDVI, with formula and scale), Land cover (categorical legend with patterns), Change between two dates. Each states whether it is imagery (`IMPORTED`) or derived (`CALCULATED` or `INFERRED`).

**Metadata (always one tap away):** provider, sensor/mission, acquisition date and time, processing level, resolution, cloud cover, licence and attribution, processing method and version.

**Controls:** area (search, draw rectangle/polygon, saved), date A and B, layer, opacity, comparison mode, cloud-cover filter, save analysis, export image with attribution burned in.

**Flows:** choose area → available acquisitions listed → pick dates → choose layer → compare → read change summary with limitations → save → link as evidence in 16.

**States**

| State | Behaviour and copy |
|---|---|
| No area | `orbit-view` fallback: "Select an area to see available imagery." |
| No imagery | "No imagery is available for this area and period." Widen dates |
| Cloudy | "Cloud cover {x}%. Results may be unreliable." |
| Not integrated | Sample tiles watermarked "SAMPLE IMAGERY — not of the selected area" if that is the case |
| Processing | Progress with ability to leave; notify only if supported |
| Comparison mismatch | "These images differ in season or resolution. Compare with care." |

**Permissions:** view all; save members+; export full layers researcher and admin.
**Provenance:** imagery `IMPORTED`; derived layers labelled; samples `DEMO`.
**Help:** what a vegetation index is and is not; seasonal effects.
**Connections:** overlay in 04; evidence for 01, 12, 16.

### 12.12 Feature 12 — Smart Tree Tracking

**Purpose:** keep honest records of individual trees and their care. **Users:** members, researchers, admins.
**Routes:** `/app/trees`, `/app/trees/new`, `/app/trees/:treeId`.

**Desktop layout (registry):** summary (records registered, due for check, last observed alive / not found — computed only from records, with counts and as-of date) → filters (species, planting campaign, condition, planter, area) → split `DataTable` (7) and map (5).
**Tree record:** header (tree ID, common and scientific name or "Unidentified", condition) → photo timeline → growth chart (height m, stem diameter cm) → planting record → health observations → maintenance log → contributions.
**Mobile:** map/list switch; large "Check a tree" button; record as single column; scan tag by camera is future, manual ID entry now.

**Identification:** system ID (`TR-` format, configurable), optional physical tag, species as self-reported with "Identification confidence: Certain / Probable / Unknown". No AI species identification is offered unless a model is connected.

**Forms**

| Form | Fields (required *) |
|---|---|
| Register tree | Location*, planting date or "Existing tree"*, species or Unknown*, planter display, site note, photo |
| Observation | Date*, condition* (Healthy-looking, Stressed, Damaged, Dead, Not found), height, diameter, notes, photo |
| Maintenance | Date*, activity* (watering, mulching, protection, pruning, other), notes |

**Survival monitoring:** shows "{alive} of {checked} trees checked since {date} were recorded alive. {n} not checked." Never extrapolate to unchecked trees; hide percentage when fewer than 10 checked.

**Flows:** register → duplicate warning if another record within a few metres → saved → later check-in from map or ID → condition update → timeline.

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "No trees registered yet." |
| Overdue check | "Not observed for {duration}." |
| Growth value drop | "Height is lower than last record. Confirm or correct." |
| Offline | Check-in saved as draft |
| Success | "Observation added to {treeId}." |

**Permissions:** members add; edit own entries; admin merge or archive duplicates (with confirmation).
**Provenance:** `COMMUNITY-REPORTED` (or `MEASURED` for researcher method records); verification via 07.
**Help:** how to measure height and diameter safely.
**Connections:** 04 tree overlay; 16 planting interventions; 06 indicators; 09 site context.

### 12.13 Feature 13 — AI Green Recommendation Engine

**Purpose:** suggest practical actions for a place and issue, and explain why. **Users:** members, researchers, community organisers.
**Routes:** `/app/intelligence/recommendations`, `/app/intelligence/recommendations/:recommendationId`.

**Desktop layout:** left (3) location, issue, constraints (budget level, people available, timeframe); centre (9) ordered list of `RecommendationCard`s, each expandable; right drawer "Why this recommendation".
**Mobile:** constraints as a 3-question sheet → single-column cards → detail as full page.

**`RecommendationCard` anatomy:** title; **evidence class** badge — "Evidence-supported guidance" (cites at least one reference reviewed by a person) or "Experimental AI suggestion" (dashed edge, `INFERRED`); priority (Do first, Plan, Consider) with reason; estimated resources as ranges labelled estimates (people, time, cost level, materials); expected outcomes in conditional language; limitations and risks; "Why this?"; actions Start intervention, Save, Not relevant.

**"Why this?" panel (`ExplanationDrawer`):** inputs used with timestamps, matching rule or model and version, references, assumptions, missing information, what would change the suggestion.

**Safety rule:** never recommend that members handle hazardous waste, enter water, alter protected land or confront people. Such cases show "Contact the responsible authority or a qualified professional."

**Controls:** location, issue, constraints, filter by evidence class, sort by priority or effort, history tab, feedback (helpful / not helpful with reason).

**Flows:** select → generate → inspect why → compare two → start intervention (prefills category, location, problem, action, resources) or dismiss with reason.

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "Choose a location and issue to see suggestions." |
| No suitable guidance | "We don't have enough evidence to recommend an action for this yet." Offer report or research search |
| Model not connected | Rule-based or sample cards marked `DEMO` |
| Loading | Card skeletons |
| Error | Selections retained, Retry |
| Success | History entry saved with version of inputs |

**Permissions:** members generate; admins curate references and may withdraw a recommendation (history shows "Withdrawn" and reason).
**Provenance:** cards state basis; resources and outcomes are estimates.
**Help:** difference between guidance and experimental suggestions.
**Connections:** from 01 and 05; to 16; references from 15.

### 12.14 Feature 14 — Smart Waste Management Assistant

**Purpose:** help identify, dispose of and report waste. **Users:** members; admins configure local guidance.
**Route:** `/app/waste` with tabs **Identify · Guidance · Report · Collection · Insights** (`?tab=`).

**Desktop layout:** tabs under header; Identify uses a 6/6 split: category picker or photo area on left, result and guidance on right.
**Mobile:** camera-first card with equal-weight "Choose category" button; result below; tabs scroll horizontally.

**Categories (configurable):** Organic, Paper and cardboard, Plastic, Glass, Metal, E-waste, Hazardous, Medical or sharps, Construction, Mixed or unknown.

| Tab | Behaviour |
|---|---|
| Identify | Manual selection is primary. Photo classification shows `ClassificationResult` **DEMO** state — "Image classification is not connected. This is a sample result, not an analysis of your photo." — unless a real model is configured. With a real model: top suggestion, confidence, alternatives, "Correct this" |
| Guidance | Recycling and disposal steps; local rules only if configured with source and date, else "General guidance. Check local rules." Hazardous, medical and sharps: do-not-touch warning first |
| Report | Opens the 05 wizard preset to Waste disposal, adding waste type and estimated size |
| Collection | Status of waste reports: Reported, Acknowledged, Scheduled, Collected, Closed. States beyond Reported appear only when set by an authorised person or integration; otherwise "No collection service connected" |
| Insights | Reports by type and area over time; waste-reduction logs from users or interventions, labelled self-reported; participation counts |

**Controls:** category, photo, location, period, area, join clean-up (links to 16).

**Flows:** identify → read guidance → report if dumped → track collection → join clean-up.

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "Select a waste type to see how to handle it." |
| Unknown item | "Not sure? Choose Mixed or unknown and do not handle anything hazardous." |
| Photo error | "Couldn't read that image. Choose a category instead." |
| No local rules | General guidance notice |
| No insights | "Insights appear after waste reports are submitted." |
| Success | Report confirmation from 05 |

**Permissions:** collection status editable by admin (and authorised coordinators in future).
**Provenance:** classification `INFERRED` or `DEMO`; reports `COMMUNITY-REPORTED`; analytics `CALCULATED`.
**Help:** sorting basics; safety.
**Connections:** 05, 04, 16, 06.

### 12.15 Feature 15 — Open Environmental Research Hub

**Purpose:** find, understand, cite and reuse research and data. **Users:** public, researchers.
**Routes:** `/research` and detail routes (public); `/app/research` (saved items, saved searches, my submissions).

**Desktop layout:** large search → type tabs (All, Articles, Reports, Datasets, Projects, Publications, References, Researchers) → facet sidebar (3): category, region, year, licence, availability, peer-review status → results list (9) as editorial rows, not tiles.
**Mobile:** search sticky; facets in full-screen sheet with "Show {n} results"; results single column.

**Article / report / publication template:** breadcrumb → type eyebrow and title → authors and affiliations → dates and version → peer-review status ("Peer-reviewed", "Preprint", "Platform article — not peer-reviewed") → abstract → body (reading width) with sticky contents → figures with captions → references → source and DOI/link if genuine → licence → `CitationBlock` (APA, BibTeX; copy) → related datasets.

**Dataset template:** title and description → `ProvenanceSummary` (publisher, collection method, spatial and temporal coverage, update frequency, last updated, licence) → variable dictionary table (name, description, unit, type, missing-value code) → quality and limitations → preview table (first 50 rows when available) → map of coverage → files with format and size, **Download only when a real file exists** → citation → versions.

**Project template:** aim, status, team, timeline, outputs, related interventions. **Researcher profile:** name, self-declared affiliation, expertise, outputs; no fabricated metrics.

**Controls:** query, facets, sort (relevance, newest), save, cite, download, "Submit resource" (researcher → admin publishes).

**Flows:** search → filter → open item → inspect source → cite or download → save.

**Submission form:** type, title, authors, abstract, licence*, source link or file, coverage, rights confirmation*.

**States**

| State | Behaviour and copy |
|---|---|
| Empty library | "No research items have been published yet." |
| No results | "No items match '{query}'." Suggestions: remove a filter, broaden dates |
| No file | "File not available. See the source link." |
| Broken external link | Report link problem action |
| Submitted | "Submitted for publication review." |
| Error / Loading | §12.0 |

**Permissions:** read public items without account; download follows licence; submit researcher; publish admin.
**Provenance:** platform samples carry `DEMO` in the title area and citations are disabled for demo items. **No invented DOIs, authors or journals.**
**Help:** how to cite, licences, peer-review labels.
**Connections:** references cited by 01, 13; datasets overlay 04; projects link 16.

### 12.16 Feature 16 — Environmental Intervention Tracker

**Purpose:** turn evidence into planned action and verified outcomes. **Users:** members, organisers (intervention leads), researchers, reviewers, admins.
**Routes:** `/app/interventions`, `/app/interventions/new`, `/app/interventions/:interventionId`.

"Intervention lead" is a per-record permission held by the creator or an appointed person, not a platform role.

**Desktop layout (list):** view switch Table | Board (by stage) | Map; filters stage, category, area, verification, "I'm involved".
**Detail:** header with `LoopTracker` showing **Evidence → Plan → Action → Outcome → Verification** → tabs Overview, Plan & milestones, Participants & resources, Progress, Indicators, Evidence, Report.
**Mobile:** card list → detail with progress summary first, milestones as vertical timeline, sticky "Add update"; board view not offered.

**Create workflow**

| Step | Fields (required *) |
|---|---|
| 1 Problem | Category*, title*, problem description*, linked evidence (reports, analyses, readings) — at least one recommended; if none: "No linked evidence" shown on the record |
| 2 Location | Target point or area* |
| 3 Action | Proposed action*, expected outcome, safety and permissions needed*, linked recommendation |
| 4 People and resources | Lead*, participants or invitations, resources (item, quantity, estimated/confirmed) |
| 5 Timeline | Start*, end*, milestones (title, due date, owner) with at least one |
| 6 Baseline and indicators | Indicator*, unit*, method*, baseline value or "Not yet collected" |
| 7 Review | Submit proposal |

**Lifecycle:** Draft → Proposed → Approved → In progress → (Paused) → Completed, or Cancelled. **Verification** is separate: Not submitted, Under review, Needs information, Community-verified, Not verified. "Completed" never implies "Verified".

**Components:** `MilestoneTimeline`, `ProgressBar` (milestones completed / total, text count; not a measure of environmental effect), update composer, `EvidenceUploader`, `BeforeAfterComparison`, `ImpactReport`.

**Final impact report:** summary; problem and linked evidence; actions performed; participants (privacy-respecting); resources planned vs used; indicators before and after with method and provenance; what could not be measured; limitations and other possible causes; lessons; verification history. Export available; "Publish to Impact Tracker" after review.

**Flows:** create from risk, report or recommendation → approve (reviewer/admin) → add updates and evidence → complete milestones → enter after values → submit outcome → reviewer verifies → impact record created in 06.

**States**

| State | Behaviour and copy |
|---|---|
| Empty | "No interventions yet. Start from a report or analysis, or create one." |
| Overdue | Milestone marked "Overdue by {n} days" with icon and text |
| Missing baseline | Warning before starting: "Without a baseline, change cannot be measured." |
| Complete without after data | Outcome "Not measured"; report states so |
| Cancel | `ConfirmDialog` with reason; record retained |
| Success | "Proposal submitted." / "Outcome submitted for verification." |

**Permissions:** create members+; edit lead and admin; approve and verify per §10.5, never by a participant.
**Provenance:** each indicator labelled; self-reported progress `COMMUNITY-REPORTED`.
**Help:** choosing indicators; collecting a baseline; safety and permission.
**Connections:** inputs 01, 05, 11, 13, 14; outputs 06, `/impact`, dashboard, 04.

---

## 13. Shared user journeys and workflows

Common rules: recoverable errors keep entered values; destructive actions use `ConfirmDialog`; every flow has a visible way out.

### 13.1 Visitor discovers the platform and explores the map

**Entry:** `/` from a link or search.

| Step | Screen | User action | Validation / system response |
|---|---|---|---|
| 1 | Home hero | Selects "Explore the map" | Navigate to `/explore` |
| 2 | Explore map | Reads demo notice, searches a place | No match: "No place found. Try a broader name." |
| 3 | Map | Toggles layers, filters dates | Result count announced; end date must not precede start |
| 4 | Detail drawer | Selects a marker or list row | Shows provenance, time, approximate location |
| 5 | Drawer | Selects "Report here" | Sign-in dialog with `returnTo` |

**Success:** visitor understands what a marker is and where it came from. **Failure:** basemap error opens list view. **Exit/recovery:** close drawer, clear filters, return Home.

### 13.2 Create an account and sign in

**Entry:** header "Create account" or a gated action.

| Step | Screen | User action | Validation / system response |
|---|---|---|---|
| 1 | `/sign-up` | Enters name, email, password, consent | Inline checks on blur; summary on submit |
| 2 | `/verify-email` | Opens link | Resend with cooldown; expired link offers a new one |
| 3 | Onboarding | Chooses area, topics, notifications, or skips | Location permission explained first |
| 4 | `/app` or `returnTo` | Continues the original task | Toast "Account ready" |
| 5 | Later: `/sign-in` | Enters credentials | Wrong: neutral error, email kept. Forgot: §10.2 |

**Failure:** network error keeps fields except password. **Exit:** "Back to site".

### 13.3 Submit and track a report

**Entry:** bottom-nav Report, top bar, dashboard, or map "Report here" (location prefilled).

| Step | Screen | User action | Validation / system response |
|---|---|---|---|
| 1–4 | Wizard | Category, description, location, time, evidence | Per-step validation; autosave draft |
| 5 | Review | Edits if needed, handles duplicate warning, consents | Cannot submit during an active upload |
| 6 | Confirmation | Notes report ID | Only shown after the save is confirmed (or labelled demo save) |
| 7 | `/app/reports/:reportId` | Follows `StatusTimeline` | Notification on change |
| 8 | Needs information | Adds text or evidence | Returns to Under review |

**Failure:** upload retry per file; submit failure keeps the draft and offers Retry. **Exit:** "Save draft and close"; discard requires confirmation.

### 13.4 Reviewer examines evidence and updates status

**Entry:** dashboard task or `/app/verification/queue`.

| Step | Screen | User action | Validation / system response |
|---|---|---|---|
| 1 | Queue | Filters, claims item | Lock with countdown; conflict shows read-only |
| 2 | Workspace | Views evidence, location, history, duplicates | Failed evidence load blocks verify until noted |
| 3 | Review panel | Completes `ReviewChecklist`, reads TrustScore breakdown | All items answered Yes, No or Not applicable |
| 4 | Decision | Chooses outcome, writes reason | Reason required (10+ characters) except verify |
| 5 | Confirm | Confirms | History appended; reporter notified; "Open next" |

**Failure:** save error keeps checklist and reason. **Exit:** "Release item".

### 13.5 Researcher searches and opens a dataset

**Entry:** `/research` or `GlobalSearch`.

| Step | Screen | User action | Validation / system response |
|---|---|---|---|
| 1 | Research Hub | Types query, selects Datasets | Query reflected in URL |
| 2 | Results | Applies facets | Zero results: suggestions, "Clear filters" |
| 3 | Dataset page | Reads coverage, variables, limitations, licence | Missing metadata shows "Not provided" |
| 4 | Files | Downloads or follows source | No file: button absent, explanation shown |
| 5 | Citation | Copies citation, saves item | Toast "Citation copied"; demo items cannot be cited |

**Failure:** download error with retry and source link. **Exit:** breadcrumb returns to results with filters intact.

### 13.6 Open a risk analysis and inspect sources and limitations

**Entry:** dashboard `RiskSummaryPanel`, map drawer, or `/app/intelligence/risk`.

| Step | Screen | User action | Validation / system response |
|---|---|---|---|
| 1 | Analyzer | Selects location, category, period | Run disabled until all set, with reason |
| 2 | Availability preview | Reviews missing inputs, runs | Warns when evidence is thin |
| 3 | Result | Reads level, confidence, quality | "Insufficient data" when criteria unmet |
| 4 | Evidence ledger | Opens an indicator | Drawer with records and provenance |
| 5 | Method panel | Reads version and limitations | Always visible in export |
| 6 | Actions | Opens recommendation or creates intervention | Context prefilled |

**Failure:** analysis error keeps selections. **Exit:** history list.

### 13.7 Create and track an intervention

**Entry:** `/app/interventions`, or "Create intervention" from risk, report or recommendation.

| Step | Screen | User action | Validation / system response |
|---|---|---|---|
| 1 | Wizard 1–6 | Completes problem, location, action, people, timeline, baseline | End after start; milestone dates within range; units required |
| 2 | Review | Submits proposal | Status Proposed |
| 3 | Approval | Reviewer or admin approves or returns with comments | Lead notified |
| 4 | Detail | Adds updates, evidence, completes milestones | Completion asks for date and optional evidence |
| 5 | Indicators | Enters after values with method | Mismatched unit blocked; mismatched method warned |
| 6 | Report | Submits outcome | Verification Under review |
| 7 | Verified | Publishes to Impact Tracker | Record appears in `/app/impact` |

**Failure:** updates saved as drafts when offline. **Exit:** pause or cancel with reason.

### 13.8 Administrator manages a sensor or station

**Entry:** `/app/admin/stations` or `/app/monitoring/sensors`.

| Step | Screen | User action | Validation / system response |
|---|---|---|---|
| 1 | Stations | Adds or opens a station | Name unique; location and domain required |
| 2 | Register device | Type, parameters, units, mode | Device ID unique; mode cannot silently change from Simulated to Physical |
| 3 | Integration | Reads setup steps | No secrets displayed |
| 4 | Profile | Waits for first message | Status "Never connected" until real receipt |
| 5 | Configuration | Edits interval and thresholds | Positive values; offline greater than delayed |
| 6 | Disable or delete | Confirms | `ConfirmDialog` states effect; delete requires typing the device name; history kept; audit entry |

**Failure:** save error keeps edits. **Exit:** cancel with unsaved-change warning.

### 13.9 Confirmation requirements

| Action | Confirmation | Reversible? |
|---|---|---|
| Withdraw report | Dialog with consequence | No |
| Discard draft | Dialog | No |
| Review decision | Dialog summarising decision | By new decision only |
| Cancel intervention | Reason required | Admin can reopen |
| Delete device or station | Type name | No; history retained |
| Change user role | Dialog listing permissions gained and lost | Yes |
| Delete account | Re-authenticate and type "DELETE" | No |

---

## 14. Component library and component behaviour

### 14.1 Naming conventions

- Components: `PascalCase` nouns (`EvidenceUploader`). Suffixes: `Panel` (bordered region), `Card` (repeatable unit), `Drawer`, `Dialog`, `Badge` (state), `Label` (provenance or metadata), `Form`.
- Props: `camelCase`; booleans start `is`, `has` or `can`; handlers start `on`.
- Variants use a `variant` prop; sizes `size="sm|md|lg"`; do not create `PrimaryButtonLarge`.
- Folders: `components/ui` (primitives), `components/data` (values, charts, provenance), `components/map`, `components/layout`, `features/<module>` for module-only parts.
- CSS tokens exactly as named in §4–§6.

### 14.2 Buttons — `Button`, `IconButton`

| Variant | Appearance | Use |
|---|---|---|
| `primary` | Moss fill | One per view region |
| `secondary` | Control border, transparent | Alternative actions |
| `tertiary` | Text with underline on hover | Low emphasis |
| `danger` | `--color-error` fill (confirm) or outline (entry) | Destructive |
| `onDark` | Sage fill or light outline | Dark surfaces |

Anatomy: optional leading icon, label, optional trailing icon or spinner. Heights 32 (`sm`, desktop dense only), 40, 48; touch targets at least 44×44 below `lg`. Radius `radius-s`; no pills. States: default, hover, active, focus-visible (2px ring, 2px offset), loading (width held, label stays, `aria-busy`), disabled (with adjacent reason when not obvious). Mobile form footers use full-width primary.

### 14.3 Form controls

| Component | Anatomy and behaviour |
|---|---|
| `TextField` | Visible label, "(optional)" marker, hint, input, error with icon. 40px desktop, 48px touch |
| `TextArea` | Auto-grow to 10 lines, character count |
| `Select` | Native on phones; custom listbox with typeahead on desktop |
| `Combobox` | For long lists and places; arrow keys, Escape, announced result count |
| `SearchField` | Search icon, clear button, 300ms debounce |
| `DateRangeField` | Presets (24h, 7d, 30d, 1y, All) plus typed dates; typing always allowed |
| `DateTimeField` | Local time with zone shown |
| `LocationPicker` | Search, map pin, device location, typed coordinates; shows accuracy |
| `Checkbox`, `RadioGroup`, `Toggle` | Toggle only for immediate settings; forms use checkbox |
| `ChoiceTiles` | Radio group presented as tiles with icon and example |
| `Stepper` | Numbered steps; completed steps clickable |

Errors: validate on blur and on submit; never on first keystroke. Message states what is wrong and how to fix. Link with `aria-describedby`; set `aria-invalid`.

### 14.4 Navigation and disclosure

| Component | Rules |
|---|---|
| `Tabs` | For sibling views; reflected in URL; scrollable on phones with edge fade |
| `SegmentedControl` | 2–4 mutually exclusive view modes |
| `DropdownMenu` | Actions only; arrow-key navigation |
| `Popover` | Interactive content; focus managed |
| `Tooltip` | Short, non-interactive; hover and focus; Escape dismisses; essential information never only in a tooltip |
| `Accordion` | Headings are buttons with `aria-expanded` |
| `Breadcrumbs` | `nav` with label; current item not a link |

### 14.5 Panels, cards, metrics, badges, alerts

- `Panel`: header (title, provenance summary, actions), body, footer (source, updated time). Variants `default`, `editorial` (parchment), `dark`, `inferred` (dashed edge).
- `MetricCard`: eyebrow label, value, unit, `TrendIndicator`, timestamp, `DataProvenanceLabel`. Variants `default`, `compact`. States: loading, unavailable (shows "—" with "Unavailable", never 0), stale, demo.
- `Badge`: icon plus text; `sm` 20px, `md` 24px; never colour alone.
- `Alert`: `info`, `success`, `warning`, `error`; title, message, action; `role="alert"` only for urgent new errors, otherwise `status`.

### 14.6 Tables — `DataTable`

Anatomy: toolbar (search, `FilterBar`, column chooser, export), header with sort buttons (`aria-sort`), rows, `Pagination` (25 default; 50, 100), `BulkActionBar` on selection (count, actions, clear). Numeric columns right-aligned with unit in header. Row click opens detail and there is also a real link in the first cell. Density `comfortable` or `compact`. Below `md`: cards with primary field, status and two metadata fields; sorting via a select; research tables MAY scroll horizontally with a sticky first column. Bulk actions only for admin and reviewer, and never bulk-verify.

### 14.7 Charts and maps

| Component | Responsibility |
|---|---|
| `ChartFrame` | Title, unit, range, legend, source, updated, table toggle, export, text summary |
| `TimeSeriesChart`, `BarComparisonChart`, `ForecastChart`, `IndicatorGauge` | Plot types per §15 |
| `ChartLegend` | Toggle series with buttons; shows line style and marker |
| `EnvironmentalMap` | Provider-agnostic map with layers, clusters, keyboard support |
| `MapMarker` | Shape by type, fill by verification, hatch for simulated |
| `MapControls` | Zoom, locate, reset, layers; 44px targets |
| `MapLegend` | Only active layers |
| `LocationDetailDrawer` | Side drawer on desktop, bottom sheet on mobile |

### 14.8 Overlays and feedback

| Component | Rules |
|---|---|
| `Dialog` | Max 560px; title, body, actions; focus trap; returns focus; full-screen below `sm` if it holds a form |
| `ConfirmDialog` | States consequence; safe option focused; verb labels ("Withdraw report", not "OK") |
| `Drawer` | 400–480px right side; bottom sheet on phones |
| `Toast` | Max 3; 6s for success; errors persist; action optional; announced politely |
| `NotificationList` | Grouped by day; unread marker plus text; type icon |

### 14.9 Upload — `EvidenceUploader`

Anatomy: drop zone with "Choose files" and "Take photo", rules line, privacy hint, file list (thumbnail, name, size, `ProgressBar`, remove, retry, alt-text field). States: idle, drag-over, validating, uploading, processing, complete, failed, rejected (reason), demo (stored locally, not uploaded). Drag-and-drop is never the only method.

### 14.10 Component inventory

| Component | Responsibility | Key props / data | Variants | States |
|---|---|---|---|---|
| `AppShell` | Signed-in layout | user, roles, isDemo | expanded, collapsed | loading |
| `PublicShell` | Public layout | user | overHero, solid | — |
| `AuthShell` | Auth layout | title | — | — |
| `SiteFooter` | Public footer | links | — | — |
| `PrimaryNavigation` | Sidebar | items, roles, activePath | expanded, collapsed | active, restricted, disabled |
| `NavigationDrawer` | Mobile menu | items, isOpen | — | open, closed |
| `BottomNavigation` | Phone nav | roles, activePath | — | active, hidden |
| `TopBar` | Global tools | user, unreadCount | — | offline |
| `GlobalSearch` | Cross-entity search | query, results | dialog | empty, loading, error |
| `NotificationBell` | Unread access | unreadCount | — | none, unread |
| `ProfileMenu` | Account menu | user, roles | — | open |
| `Breadcrumbs` | Location trail | items | full, back-only | — |
| `PageHeader` | Title and actions | title, description, actions | default, band | — |
| `ContextBar` | Shared filters | filters, onChange | sticky, sheet | dirty |
| `FilterBar` | List filters | fields, values | inline, sheet | active |
| `HelpDrawer` | Contextual help | topic | — | open |
| `DemoBanner` | Demo disclosure | mode | persistent | — |
| `OfflineBanner` | Connectivity notice | lastSyncedAt | — | offline, restored |
| `Panel` | Region container | title, footer | default, editorial, dark, inferred | loading, error |
| `Button` | Action | label, variant, size | §14.2 | §14.2 |
| `IconButton` | Icon action | icon, label | same | same |
| `TextField` | Text input | label, value, error | text, email, password, number | invalid, disabled |
| `TextArea` | Long text | label, maxLength | — | invalid |
| `Select` | Choose one | options, value | native, listbox | disabled |
| `Combobox` | Search and choose | options, onQuery | place, entity | loading, empty |
| `SearchField` | Search | value | sm, lg | busy |
| `DateRangeField` | Period | from, to, presets | — | invalid |
| `DateTimeField` | Moment | value, timeZone | — | invalid |
| `LocationPicker` | Location input | value, accuracy | point, area | denied, imprecise |
| `Checkbox` | Boolean or multi | checked | — | mixed |
| `RadioGroup` | Single choice | options | list, inline | invalid |
| `Toggle` | Immediate setting | isOn | — | saving |
| `ChoiceTiles` | Visual single choice | options | 2-up, 3-up | selected |
| `Stepper` | Wizard progress | steps, current | side, compact | complete, error |
| `Tabs` | Sibling views | items, active | line | — |
| `SegmentedControl` | View mode | options, value | — | disabled |
| `DropdownMenu` | Action menu | items | — | open |
| `Popover` | Anchored content | trigger | — | open |
| `Tooltip` | Short hint | content | — | visible |
| `Accordion` | Disclosure | items | — | expanded |
| `Badge` | Compact state | text, icon, tone | sm, md | — |
| `Alert` | Inline message | tone, title, action | four tones | dismissible |
| `DataTable` | Records | columns, rows, sort, page | comfortable, compact, cards | loading, empty, error |
| `Pagination` | Paging | page, total | full, compact | — |
| `BulkActionBar` | Selected actions | count, actions | — | busy |
| `Dialog` | Modal | title, isOpen | sm, md, full | busy |
| `ConfirmDialog` | Confirm risk | consequence, confirmText | simple, typed | busy |
| `Drawer` | Side or bottom panel | isOpen, snap | side, bottom | peek, half, full |
| `Toast` | Transient feedback | tone, message, action | — | — |
| `ProgressBar` | Progress | value, max, label | determinate, indeterminate | error |
| `Skeleton` | Loading shape | shape | text, panel, chart, table | — |
| `EmptyState` | No content | title, reason, action | page, panel | — |
| `ErrorState` | Failure | message, onRetry | page, panel | retrying |
| `DataProvenanceLabel` | Origin | origin, isSimulated, isDemo | chip, inline, icon+text | — |
| `ProvenanceExample` | Public annotated sample | sample | — | demo |
| `ProvenanceSummary` | Dataset or panel metadata | source, coverage, updatedAt | compact, full | missing |
| `VerificationBadge` | Review state | reviewStatus | sm, md | — |
| `QualityFlag` | Reading quality | quality | icon+text | — |
| `StationStatusBadge` | Station or device state | status, lastSeenAt | — | six states |
| `MeasurementValue` | Value with context | record | inline, block | unavailable, stale |
| `MetricCard` | Summary metric | label, record, trend | default, compact | §14.5 |
| `ParameterCard` | Environmental parameter | parameter, record, series | — | not measured, stale |
| `TrendIndicator` | Direction | delta, unit, isImprovement | — | unknown |
| `ChartFrame` | Chart wrapper | title, unit, range, source | light, dark | §15 |
| `TimeSeriesChart` | Time series | series, gaps, range | line, area, discrete | no data |
| `BarComparisonChart` | Comparisons | categories, series | grouped, stacked | no data |
| `ForecastChart` | Observed and forecast | observed, forecast, bands | — | simulated |
| `IndicatorGauge` | Value against range | value, range | linear | no range |
| `ChartLegend` | Series key | series | — | hidden series |
| `EnvironmentalMap` | Map | layers, viewport | full, embedded | loading, fallback |
| `MapPreview` | Small map | center, markers | static, interactive | empty |
| `MapFilterPanel` | Map filters | layers, filters | panel, sheet | — |
| `MapMarker` | Point symbol | type, status | single, cluster | selected |
| `MapControls` | Map tools | zoom | — | — |
| `MapLegend` | Symbols | activeLayers | collapsed | — |
| `SourceAttributionBar` | Attribution | sources, timeRange | — | — |
| `LocationDetailDrawer` | Selected place | location, records | drawer, sheet | loading |
| `IntelligenceSummaryPanel` | Dashboard summary | statements, metrics | — | insufficient |
| `CoveragePanel` | Coverage | countsByDomain | — | none |
| `DataQualityPanel` | Quality overview | countsByFlag | — | none |
| `ObservationList` | Observations | items | compact | empty |
| `ActivityFeed` | Activity | events | — | empty |
| `TaskInbox` | Role tasks | tasks | — | clear |
| `InterventionList` | Interventions | items | compact, full | empty |
| `QuickActions` | Shortcuts | actions | row, grid | — |
| `NotificationList` | Notifications | items | popover, page | empty |
| `OnboardingChecklist` | New user steps | steps | — | complete |
| `DemoRoleSwitcher` | Prototype sign-in | role | — | demo only |
| `RiskSummaryPanel` | Risk result | level, confidence, generatedAt | full, compact | insufficient, outdated |
| `RiskLevelIndicator` | Level symbol | level | bar, chip | unknown |
| `ConfidenceIndicator` | Confidence | confidence, reason | — | not assessed |
| `DataAvailabilityPanel` | Inputs present | inputs | — | gaps |
| `EvidenceLedger` | Evidence separation | measured, inferred, unavailable | columns, tabs | empty column |
| `ActionSuggestionList` | Next steps | actions | — | none |
| `ModelInfoCard` | Model facts | name, version, lastRunAt | — | not connected |
| `StationList` | Stations | stations | list, cards | empty |
| `ParameterGrid` | Parameter layout | parameters | — | — |
| `StationHealthPanel` | Station health | status, completeness | — | offline |
| `MeasurementDrawer` | Record detail | record, history | — | — |
| `EnvironmentalAlert` | Threshold alert | value, threshold, source | — | active, past |
| `MethodNote` | Method text | method, version | — | not provided |
| `SampleForm` | Manual sample | site, parameters | — | invalid |
| `SensorSimulator` | Generate demo values | profile, interval | — | running, stopped |
| `ImageryViewer` | Imagery | scenes, mode | single, swipe, side | unavailable |
| `MetadataPanel` | Imagery metadata | metadata | — | missing |
| `RecommendationCard` | Suggested action | title, evidenceClass, priority | guidance, experimental | saved, dismissed |
| `ExplanationDrawer` | Why shown | inputs, rules, references | — | — |
| `ClassificationResult` | Waste class | category, confidence | manual, model, demo | unknown |
| `StatusTimeline` | Status history | events | — | — |
| `EvidenceUploader` | Files | files, limits | §14.9 | §14.9 |
| `DuplicateWarning` | Similar records | matches | — | — |
| `EvidenceViewer` | Inspect files | items | — | failed |
| `TrustScoreCard` | Score and breakdown | score, factors, rubricVersion | full, compact | not scored |
| `ReviewChecklist` | Review criteria | items | — | incomplete |
| `ImpactRecordTable` | Impact records | records | — | empty |
| `BeforeAfterComparison` | Two periods | before, after, method | values, chart, image | not comparable |
| `ExportDialog` | Export options | formats, scope | — | preparing, ready, failed |
| `LoopTracker` | Product loop stage | stage | — | — |
| `MilestoneTimeline` | Milestones | milestones | — | overdue |
| `ImpactReport` | Final report | intervention | screen, print | draft, verified |
| `CitationBlock` | Citation | formats | — | disabled for demo |

---

## 15. Data visualisation and provenance rules

### 15.1 Required chart anatomy (`ChartFrame`)

Title (what and where) · metric · unit on axis · time range with zone · legend · source and provenance · last updated · text summary for assistive technology · "View as table".

Text summary template: "{Metric} at {location}, {from} to {to}. {n} readings, ranging {min} to {max} {unit}. {gaps} gaps. Source: {source}." Do not generate interpretive claims such as "improving" unless computed by a stated rule.

### 15.2 Visual grammar

| Type | Use | Rules |
|---|---|---|
| Line | Change over time | Gaps break the line; no smoothing that invents values; markers when fewer than 30 points |
| Area | Magnitude from zero or a range | Zero baseline for magnitude; max 20% fill opacity; do not overlap more than 2 |
| Bar / comparison | Categories, periods | Baseline at zero; direct labels when 8 bars or fewer; stacked only for parts of a whole |
| Time series | Monitoring | Quality flags as point shapes; reference range as labelled band with source |
| Geographic heatmap | Density or value surface | State metric and method; never imply coverage where no data; legend with units |
| Gauge | Value against configured range | Linear bar, not a speedometer; absent range shows value only |
| Trend indicator | Quick direction | Arrow, signed value, period and word; no colour judgement unless improvement direction is defined |
| Uncertainty band | Forecast intervals | Lighter fill for wider interval; named in legend ("80% interval") |
| Historical vs forecast | Prediction | Solid observed, dashed forecast, labelled boundary |
| Intervention progress | Milestones | Counts ("3 of 5 milestones"), timeline; separate from environmental indicators |

Axes: never truncate without a visible break note. No dual y-axes; use small multiples. Maximum 6 series. Tooltips: timestamp, value, unit, provenance, quality; reachable by keyboard.

### 15.3 Provenance model

Four independent facts. A record can carry several, shown in this order: **demo marker → origin → review state → quality**.

**Origin** (exactly one per value)

| Label | Meaning | Icon | Tooltip text |
|---|---|---|---|
| `MEASURED` | Collected by a stated instrument or method | Gauge | "Measured by {instrument/method}" |
| `IMPORTED` | Supplied by an external source | Arrow into tray | "Imported from {source}" |
| `COMMUNITY-REPORTED` | Submitted by a user | Person | "Reported by a community member" |
| `CALCULATED` | Derived from stated values by a stated formula | Function | "Calculated from {inputs}" |
| `INFERRED` | Produced by analysis or a model | Hollow diamond | "Estimated by {model/version}" |
| `UNAVAILABLE` | Not currently available | Dashed circle | "{reason}" |

`CALCULATED` is added to the brief's vocabulary so that arithmetic is not confused with model inference.

**Review state** (for reviewable records)

| Label | Meaning |
|---|---|
| `NOT REVIEWED` | No review requested or started |
| `UNDER REVIEW` | Awaiting or in review |
| `NEEDS INFORMATION` | Reporter asked for more |
| `COMMUNITY-VERIFIED` | Passed the platform's community review; not scientific certification |
| `NOT VERIFIED` | Evidence insufficient |
| `DUPLICATE` | Linked to another record |
| `WITHDRAWN` | Withdrawn by owner |

**Demo markers:** `SIMULATED` = values generated by software. `DEMO` = hand-made example record or content. Either one is hatched, brown, non-dismissible and survives into exports.

**Quality:** `GOOD`, `SUSPECT`, `POOR`, `MISSING`, `NOT ASSESSED`.
**Confidence** (inference only): `LOW`, `MEDIUM`, `HIGH`, `NOT ASSESSED`, always with a reason.

### 15.4 Appearance by surface

| Surface | Presentation |
|---|---|
| Card | Chip beside value; timestamp and source on the line below |
| Chart | Legend entry includes origin; inferred dashed; simulated adds a "SIMULATED" watermark |
| Map | Marker fill or outline for review state, hatch for simulated; legend explains; drawer shows all chips |
| Detail page | `ProvenanceSummary` block: source, method, collected at, imported at, location precision, quality, confidence, history |
| Table | Origin and quality columns, not hidden by default |
| Export | Columns `origin`, `review_state`, `quality`, `is_demo`, `is_simulated`, `source`, `timestamp_utc`, `unit`, `location_precision_m`; PDF footer legend; file name prefixed `DEMO_` when applicable |
| Tooltip | Full label wording plus time and unit |
| Screen reader | "7.1 pH, measured, quality good, 3 March 14:00" in that order, with "Demo" first when applicable |

The sample value above is a format example only.

### 15.5 Aggregates

An aggregate lists its input origins ("12 measured, 3 imported"). If any input is simulated, the aggregate is `SIMULATED`. Do not mix simulated and real data in one aggregate by default. Show count and completeness with every average.

---

## 16. Responsive specifications by breakpoint

| Area | `xs` 320–389 | `sm` 390–767 | `md` 768–1023 | `lg` 1024–1439 | `xl` 1440+ |
|---|---|---|---|---|---|
| Navigation | Bottom bar (labels 12px) + drawer | Same | Top bar + drawer | Sidebar collapsed by default | Sidebar expanded |
| Public header | Menu drawer | Menu drawer | Menu drawer | Full links | Full links |
| Dashboard | 1 column, metrics 2×2 (1×4 if text enlarged) | 1 column | 2 columns | 12-column | 12-column, wider map |
| Module side panels | Bottom sheets | Bottom sheets | Drawers | One persistent side panel | Up to two |
| Filters | "Filters (n)" full-screen sheet | Same | Sheet or inline row | Inline | Inline |
| Tables | Cards | Cards | Priority columns + expand | Full | Full with extra columns |
| Charts | 240px high, legend below, 4 x-ticks | 280px | 320px | 360px, legend top | 400px |
| Maps | Map/List switch, bottom sheet | Same | Map with overlay drawer | Three-region | Three-region |
| Forms | 1 column, sticky actions | 1 column | 1 column, 640px | Form + guidance | Form + guidance |
| Uploads | Camera and picker buttons | Same | Adds drop zone | Drop zone | Drop zone |
| Hero / 3D | Still image under text | Still or light 3D | 3D below text | 3D beside text | 3D beside text |
| Dialogs | Full screen for forms | Same | Centred | Centred | Centred |
| Drawers | Bottom sheet | Bottom sheet | Right 400px | Right 400px | Right 480px |

Rules: no horizontal page scrolling at 320px; wide content scrolls inside its own labelled region. Support portrait and landscape. Content reflows at 400% browser zoom. Use `dvh` for full-height mobile views and respect safe areas. Hover-only behaviour has a tap equivalent. Component-level layout SHOULD use container queries so panels adapt to available width.

---

## 17. Accessibility and usability requirements

**Target: WCAG 2.2 level AA.** Conformance may only be claimed after testing.

| Area | Requirement |
|---|---|
| Contrast | §4.5; non-text indicators at least 3:1 |
| Keyboard | Every function operable; logical order; no traps outside modals; documented shortcuts can be turned off |
| Focus | 2px `--color-focus` ring with 2px offset; never removed; not hidden behind sticky bars |
| Structure | One `h1`; ordered headings; landmarks `header`, `nav`, `main`, `aside`, `footer`; skip link |
| Names | Every control has a programmatic label that includes its visible text |
| Status messages | `aria-live="polite"` for results, saves, uploads; assertive only for blocking errors |
| Charts | Text summary and data table |
| Maps | List alternative with the same filters and actions |
| Touch | 44×44px targets; 8px spacing; dragging has a button alternative |
| Forms | Visible labels, instructions before inputs, error summary, no time limits on reporting; reviewer lock warns 2 minutes before expiry and can be extended |
| Motion | §6.3; pause control |
| Colour | Never the only signal: text plus shape or pattern |
| Images | Meaningful alt text; decorative empty; uploader asks for a short description |
| Language | Plain language; abbreviations expanded on first use; `lang` set correctly |
| Resilience | Usable with 3D, images, animations and web fonts disabled |
| Route changes | Move focus to the page `h1` and update the document title |

Usability: primary task reachable within two actions from the dashboard; never lose typed input; scientific terms have inline definitions; show units everywhere.

---

## 18. Content and microcopy guidelines

### 18.1 Voice

Calm, precise, human. Sentence case. Verbs on buttons. State limits plainly. Address the user as "you".

| Prefer | Avoid |
|---|---|
| "The data suggests" | "AI proves" |
| "Estimated risk indication" | "Certified risk score" |
| "Community-verified" | "Confirmed true" |
| "Updated 14:00, 3 March" | "Real-time" without a connected feed |
| "No data available" | "All clear" |
| "Sample imagery" | "Live satellite view" without a feed |

Never write "100% accurate", "scientifically certified", "guaranteed", or any statistic that is not backed by records.

### 18.2 Calls to action

"Explore the map" · "Report an observation" · "Run analysis" · "View evidence" · "Why this?" · "Create intervention" · "Add update" · "Submit for verification" · "Save draft" · "Export data"

### 18.3 Form instructions

- Description: "Describe what you saw, where, and how large the area seemed."
- Location: "Place the pin where the problem is, not where you are standing, if they differ."
- Evidence: "Photos help reviewers. Avoid faces, number plates and private spaces."
- Method: "Tell others how this was measured so they can compare it correctly."

### 18.4 Confirmations

- "Withdraw this report? Reviewers will stop assessing it. This can't be undone."
- "Delete {device}? Past readings are kept and marked as from a retired device."
- "Mark as community-verified? This records your decision in the history."

### 18.5 Tooltips and limitations

| Subject | Text |
|---|---|
| TrustScore | "How complete the evidence is. Not proof that the observation is true." |
| Confidence | "How much the available data supports this estimate." |
| Delayed | "The latest reading is older than expected." |
| Approximate location | "Shown as an area to protect privacy." |
| Water | "These readings do not show whether water is safe to drink." |
| Forecast | "A model estimate. Actual conditions may differ." |
| Impact | "Change after an action does not by itself show the action caused it." |
| Emergency | "EcoSphere AI is not monitored for emergencies. Contact local emergency services." |

### 18.6 Alerts

Pattern: what happened → where and when → basis → suggested step. Example (`DEMO`): "DEMO alert: PM2.5 above the configured reference range at DEMO Station A. Check the station's data quality before acting."

---

## 19. Empty, loading, error, success and offline states

| State | Component | Visual | Copy pattern | Action |
|---|---|---|---|---|
| Initial loading | `Skeleton` | Shapes matching layout; appear after 200ms | Screen reader: "Loading {thing}" | After 10s: "Still loading" with Retry |
| No data | `EmptyState` | Contour line mark, no cartoon | "No {thing} here yet." plus why | One relevant action |
| No search results | `EmptyState` | Same | "No results for '{query}'." | Clear filters |
| Permission denied | `ErrorState` / `/access-denied` | Lock icon | "This requires {role} access." | Go back, Request access |
| Network failure | `ErrorState` | Disconnected icon | "We couldn't load this. Check your connection." | Retry (keeps filters) |
| Offline app | `OfflineBanner` | Persistent strip | "You're offline. Showing data from {time}." | Auto-retry on reconnect |
| Delayed sensor | `StationStatusBadge` | Clock icon, muted value | "Last reading {age} ago." | View history |
| Offline sensor | `StationStatusBadge` | Broken link icon | "Offline since {time}." | Admin: diagnostics |
| Incomplete data | `Alert` warning | Hatched gaps | "{x}% of expected data. Interpret with care." | View gaps |
| Low quality | `QualityFlag` | Flag icon | "Marked suspect: {reason}." | View record |
| Form validation | `TextField` errors + summary | Icon and text | "Enter the date you observed this." | Focus first error |
| Upload failure | `EvidenceUploader` | Row error | "{file} didn't upload: {reason}." | Retry, Remove |
| Success | `Toast` or confirmation page | Check icon | "{Thing} saved." Only after confirmation | Open item |
| Status update | `NotificationList`, `StatusTimeline` | Badge change | "Report {id} is now Under review." | Open |
| New user dashboard | `OnboardingChecklist` | Numbered steps | "Start here." | Step actions |
| Not connected | `EmptyState` | Plug icon | "{Service} is not connected in this version." | View demo |
| Server or unknown error | `/error` or `ErrorState` | — | "Something went wrong on our side. Your input is saved where possible." | Retry, reference ID |

Priority when several apply: permission → not connected → offline → error → loading → empty → data with warnings. Optimistic updates are allowed only for low-risk actions (mark read, save item), never for submissions, review decisions or configuration.

---

## 20. Google AI Studio implementation handoff

### 20.0 How to use this file

Attach this document and give this standing instruction:

> Use ECOSPHERE_AI_UI_UX_MASTER_BLUEPRINT.md as the UI/UX source of truth. Build with React and TypeScript. Follow the route, component, token and state names exactly. Work one phase of §20.4 at a time and list what you completed and what you did not. Do not invent data, integrations or credentials; mark all example data DEMO or SIMULATED.

Then request one phase per prompt, for example: "Implement Phase 1 only. Stop when its exit criteria pass." Re-attach or re-reference the file when a session loses context, and check each phase against §21 before continuing. Asking for the whole product in one prompt is likely to produce shallow modules.

### 20.1 Design principles that must not change

1. Semantic colour tokens of §4; no neon green; no raw HEX in components.
2. Cormorant Garamond for editorial headings, Inter for functional UI.
3. Spacing, radius and elevation of §5; no pill-button styling.
4. Page hierarchy: title → context → summary → detail → evidence and method.
5. Navigation groups: Dashboard, Map, Monitor, Understand, Participate, Act, Research Hub, Administration.
6. Provenance vocabulary and display order of §15.3.
7. Breakpoints and transformations of §16.
8. Missing data is never zero; simulated data is never "live"; community-verified is never "certified".
9. All 16 features have their own route.

### 20.2 Technical direction (guidance, not a constraint on design)

- React + TypeScript single-page app (Vite is a common choice); React Router; CSS variables for tokens (Tailwind MAY map to them).
- Accessible primitives (for example Radix) for dialogs, menus, tabs and tooltips.
- Map behind `EnvironmentalMap` (MapLibre GL or Leaflet are options); charts behind `ChartFrame`; 3D behind a lazy-loaded scene component (react-three-fiber is an option).
- Data behind a repository interface so demo and real adapters are interchangeable.
- Netlify: single-page redirect (`/* /index.html 200`); preview deploys for review.
- GitHub: one branch and pull request per phase.
- Check current licences, usage limits and pricing of every service before adopting it.

If the AI Studio build environment proposes a different stack or hosting, confirm it is compatible with the GitHub and Netlify plan before accepting.

Suggested structure:

```
src/
  app/            routing, shells, guards
  components/     ui/  data/  map/  layout/
  features/       dashboard/ risk/ forecasts/ water/ air/ soil/ map/ reports/
                  impact/ verification/ sensors/ satellite/ trees/
                  recommendations/ waste/ research/ interventions/ admin/
  data/           types, repositories, demo/
  styles/         tokens.css
```

### 20.3 Route-to-screen mapping

Shells: `PublicShell`, `AuthShell`, `AppShell`. Access codes as in §7.4.

| Route | Page | Shell | Access | Main components |
|---|---|---|---|---|
| `/` | Home | `PublicShell` | All | `MapPreview`, `ForecastChart`, `ProvenanceExample`, `SiteFooter` |
| `/about` | About | `PublicShell` | All | `Panel`, `DataProvenanceLabel` |
| `/how-it-works` | How It Works | `PublicShell` | All | `LoopTracker`, `Accordion` |
| `/impact` | Environmental Impact | `PublicShell` | All | `MetricCard`, `ChartFrame`, `MapPreview` |
| `/explore` | Explore Map | `PublicShell` | All | `EnvironmentalMap`, `MapFilterPanel`, `LocationDetailDrawer` |
| `/research` | Research Hub | `PublicShell` | All | `SearchField`, `Tabs`, `FilterBar` |
| `/research/articles/:articleId` | Article | `PublicShell` | All | `CitationBlock`, `Breadcrumbs` |
| `/research/datasets/:datasetId` | Dataset | `PublicShell` | All | `ProvenanceSummary`, `DataTable`, `CitationBlock` |
| `/research/projects/:projectId` | Project | `PublicShell` | All | `MilestoneTimeline`, `Panel` |
| `/research/researchers/:researcherId` | Researcher profile | `PublicShell` | All | `Panel` |
| `/community` | Community | `PublicShell` | All | `ObservationList`, `ActivityFeed` |
| `/community/guidelines` | Guidelines | `PublicShell` | All | `Accordion` |
| `/contact` | Contact & Support | `PublicShell` | All | `Tabs`, `TextField`, `Accordion` |
| `/privacy`, `/terms`, `/accessibility` | Legal and accessibility | `PublicShell` | All | `Panel` |
| `/sign-in` | Sign in | `AuthShell` | Signed out | `TextField`, `Button`, `DemoRoleSwitcher` |
| `/sign-up` | Create account | `AuthShell` | Signed out | `TextField`, `Checkbox` |
| `/verify-email` | Verify email | `AuthShell` | Pending | `Alert`, `Button` |
| `/forgot-password`, `/reset-password` | Password recovery | `AuthShell` | Signed out | `TextField` |
| `/app` | Dashboard | `AppShell` | All | §11.2 panels |
| `/app/map` | Map | `AppShell` (full) | All | `EnvironmentalMap`, `MapLegend`, `SourceAttributionBar` |
| `/app/monitoring/water`, `/app/monitoring/water/:stationId` | Water | `AppShell` | All | `StationList`, `ParameterGrid`, `TimeSeriesChart`, `MeasurementDrawer` |
| `/app/monitoring/air`, `/app/monitoring/air/:stationId` | Air | `AppShell` | All | `ParameterCard`, `StationHealthPanel`, `EnvironmentalAlert` |
| `/app/monitoring/soil`, `/app/monitoring/soil/:siteId` | Soil | `AppShell` | All | `ParameterCard`, `SampleForm`, `MethodNote` |
| `/app/monitoring/satellite` | Satellite | `AppShell` | All | `ImageryViewer`, `MetadataPanel` |
| `/app/monitoring/sensors`, `/app/monitoring/sensors/:deviceId` | Sensors | `AppShell` | R, A | `DataTable`, `StationStatusBadge`, `SensorSimulator` |
| `/app/monitoring/sensors/new` | Register device | `AppShell` | A | `Stepper`, `TextField` |
| `/app/intelligence/risk`, `/app/intelligence/risk/:analysisId` | Risk | `AppShell` | All | `RiskSummaryPanel`, `EvidenceLedger`, `DataAvailabilityPanel` |
| `/app/intelligence/forecasts` | Forecasts | `AppShell` | All | `ForecastChart`, `ModelInfoCard` |
| `/app/intelligence/recommendations`, `/app/intelligence/recommendations/:recommendationId` | Recommendations | `AppShell` | All | `RecommendationCard`, `ExplanationDrawer` |
| `/app/reports`, `/app/reports/:reportId` | Reports | `AppShell` | Per §7.4 | `DataTable`, `StatusTimeline`, `EvidenceViewer` |
| `/app/reports/new` | New report | `AppShell` | All | `Stepper`, `ChoiceTiles`, `LocationPicker`, `EvidenceUploader`, `DuplicateWarning` |
| `/app/verification`, `/app/verification/:observationId` | Verification | `AppShell` | All (decide V, A) | `TrustScoreCard`, `EvidenceViewer`, `ReviewChecklist` |
| `/app/verification/queue` | Review queue | `AppShell` | V, A | `DataTable`, `FilterBar` |
| `/app/waste` | Waste | `AppShell` | All | `ChoiceTiles`, `ClassificationResult`, `BarComparisonChart` |
| `/app/trees`, `/app/trees/:treeId` | Trees | `AppShell` | All | `DataTable`, `EnvironmentalMap`, `TimeSeriesChart` |
| `/app/trees/new` | Register tree | `AppShell` | All | `LocationPicker`, `EvidenceUploader` |
| `/app/interventions`, `/app/interventions/:interventionId` | Interventions | `AppShell` | All | `LoopTracker`, `MilestoneTimeline`, `ImpactReport` |
| `/app/interventions/new` | New intervention | `AppShell` | All | `Stepper`, `LocationPicker` |
| `/app/impact`, `/app/impact/:recordId` | Impact | `AppShell` | All | `BeforeAfterComparison`, `ImpactRecordTable`, `ExportDialog` |
| `/app/research` | My Research | `AppShell` | All | `Tabs`, `DataTable` |
| `/app/notifications` | Notifications | `AppShell` | All | `NotificationList` |
| `/app/profile` | Profile | `AppShell` | All | `TextField`, `ActivityFeed` |
| `/app/settings/{account,notifications,privacy,data}` | Settings | `AppShell` | All | `Tabs`, `Toggle`, `ConfirmDialog` |
| `/app/admin/{users,stations,configuration,content,audit}` | Administration | `AppShell` | A | `DataTable`, `BulkActionBar`, `ConfirmDialog` |
| `*`, `/access-denied`, `/session-expired`, `/error`, `/offline`, `/maintenance` | System | Current shell or `PublicShell` | Per §7.5 | `ErrorState` |

Administration page contents: **Users** (search, roles, access requests, suspend); **Stations** (name, domain, location, public visibility, linked devices); **Configuration** (categories, regions, reference ranges with source, TrustScore weights with version, upload limits, integration status); **Content** (publish queue for research, initiatives, guidance); **Audit** (actor, action, record, before and after, time; read-only).

### 20.4 Page implementation order

| Phase | Build | Exit criteria |
|---|---|---|
| 1 | Tokens, fonts, primitives, states (`Skeleton`, `EmptyState`, `ErrorState`) | A component preview page shows all variants |
| 2 | Shells, navigation, routing, role guards, system pages, `DemoRoleSwitcher` | Every route resolves to a titled placeholder |
| 3 | UI data types, demo repository, provenance components, `ChartFrame`, `EnvironmentalMap` | Provenance renders correctly in all combinations |
| 4 | Public pages (without 3D), Research Hub (15) | §9 complete |
| 5 | Authentication, onboarding, profile, settings | §10 flows pass in demo |
| 6 | Dashboard | All five role behaviours |
| 7 | Core loop: Reports (05), Verification (07), Map (04) | Journeys 13.1, 13.3, 13.4 |
| 8 | Monitoring: Water (03), Air (08), Soil (09), Sensors (10) | Journey 13.8 |
| 9 | Intelligence: Risk (01), Forecasts (02), Recommendations (13) | Journey 13.6 |
| 10 | Action: Interventions (16), Impact (06), Trees (12), Waste (14) | Journey 13.7 |
| 11 | Satellite (11), administration pages | All routes functional |
| 12 | 3D scenes, motion polish, accessibility and performance pass | §21 passes |
| 13 | Real integrations, one at a time, with security rules | Demo labels removed only where data is truly real |

### 20.5 Shared behaviour rules

| Topic | Rule |
|---|---|
| Navigation | Back button restores filters and scroll; unsaved changes warn |
| Forms | Validate on blur and submit; disable double submit; keep values on failure; draft long forms |
| Filters | In URL; apply immediately on desktop, "Apply" in mobile sheets |
| Search | 300ms debounce; show count; keyboard selectable |
| Modals | One at a time; Escape closes unless data would be lost |
| Notifications | Toast for the current action; notification centre for events from others |
| Charts | Hover and focus equivalent; legend toggles; reset zoom |
| Maps | Do not trap page scroll in embedded maps; remember viewport per session |
| Uploads | Validate type and size before upload; server must validate again |
| Permissions | Route guard plus control-level check plus server rules |
| Time | Show relative age with absolute time on focus or tap |

### 20.6 UI-facing data requirements

These describe what the interface needs to display. They are not a database schema.

**Shared vocabulary**

```ts
type Role = 'member' | 'researcher' | 'reviewer' | 'admin';   // visitor = signed out
type Origin = 'MEASURED' | 'IMPORTED' | 'COMMUNITY_REPORTED' | 'CALCULATED' | 'INFERRED' | 'UNAVAILABLE';
type ReviewState = 'NOT_REVIEWED' | 'UNDER_REVIEW' | 'NEEDS_INFORMATION' | 'COMMUNITY_VERIFIED'
                 | 'NOT_VERIFIED' | 'DUPLICATE' | 'WITHDRAWN';
type Quality = 'GOOD' | 'SUSPECT' | 'POOR' | 'MISSING' | 'NOT_ASSESSED';
type Confidence = 'LOW' | 'MEDIUM' | 'HIGH' | 'NOT_ASSESSED';
type RiskLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'VERY_HIGH' | 'INSUFFICIENT_DATA';
type StationStatus = 'ONLINE' | 'DELAYED' | 'OFFLINE' | 'NEVER_CONNECTED' | 'DISABLED' | 'MANUAL';
type DeviceMode = 'PHYSICAL' | 'SIMULATED';
type ReportStatus = 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'NEEDS_INFORMATION'
                  | 'COMMUNITY_VERIFIED' | 'NOT_VERIFIED' | 'DUPLICATE' | 'WITHDRAWN';
type InterventionStage = 'DRAFT' | 'PROPOSED' | 'APPROVED' | 'IN_PROGRESS' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
type InterventionVerification = 'NOT_SUBMITTED' | 'UNDER_REVIEW' | 'NEEDS_INFORMATION'
                  | 'COMMUNITY_VERIFIED' | 'NOT_VERIFIED';
```

UI labels use hyphens and spaces (`COMMUNITY-REPORTED`, `UNDER REVIEW`).

A report with status `SUBMITTED` has review state `NOT_REVIEWED`. Drafts have no review state. A device with mode `SIMULATED` is shown as "Simulating" or "Simulated" whatever its `StationStatus`, and never as "Online".

**Common fields on every data record**

| Field | Label | Required | Notes |
|---|---|---|---|
| `id` | ID | Yes | |
| `origin` | Source type | Yes | `Origin` |
| `sourceName` | Source | Yes, unless unavailable | |
| `observedAt` | Observed | Yes | UTC |
| `receivedAt` | Received | Optional | |
| `location` | Location | Optional | lat, lng, `precisionM`, label |
| `isDemo`, `isSimulated` | — | Yes | Booleans |
| `reviewState` | Review | Optional | Reviewable records |
| `quality` | Quality | Yes for measurements | Default `NOT_ASSESSED` |
| `confidence`, `confidenceReason` | Confidence | Optional | Inference only |
| `method` | Method | Optional | Required for manual samples and calculations |

**Entity fields** (in addition to common fields; `?` = optional)

| Entity | Fields |
|---|---|
| Measurement | parameter, value? (null when missing), unit, stationId, instrument?, averagingPeriod?, depthCm?, flagsReason? |
| Station / site | name, domain, status, expectedIntervalS?, lastSeenAt?, parameters, isPublic |
| Device | name, type, mode, stationId?, status, firmware?, battery?, signal?, lastMessageAt?, rejectedCount, protocol, topicPattern? |
| Report | title, category, description, evidence[], status, ownerDisplay, publicPrecision, history[], duplicateOf?, interventionId? |
| Evidence item | fileName, type, size, altText?, capturedAt?, uploadState |
| Review | decision, reason?, checklist, reviewerRole, decidedAt |
| TrustScore | total, band, factors[] (name, points, max, explanation), rubricVersion |
| Risk analysis | category, level, confidence, indicators[], inputsAvailable[], inputsUnavailable[], actions[], modelName?, modelVersion?, limitations, generatedAt |
| Forecast | indicator, horizon, points[], lower80?, upper80?, lower95?, upper95?, modelName, modelVersion, trainedThrough?, evaluation? |
| Imagery scene | provider, mission?, acquiredAt, resolutionM, cloudPct?, licence, attribution, layerType |
| Tree | treeCode, speciesCommon?, speciesScientific?, idCertainty, plantedOn?, condition, heightM?, diameterCm?, maintenance[] |
| Recommendation | title, issue, evidenceClass, priority, resources?, expectedOutcome, limitations, references[], inputs[], version, state |
| Waste item / report | wasteType, classificationMethod (manual, model, demo), classificationConfidence?, guidance, collectionStatus?, sizeEstimate? |
| Research item | type, title, authors[], publishedOn?, peerReviewStatus, licence, doi?, sourceUrl?, files[], variables[]?, coverage? |
| Intervention | title, category, location, problem, action, linkedEvidence[], leadId, participants[], resources[], start, end, milestones[], stage, verificationState, indicators[] (name, unit, method, before?, after?, origin) |
| Impact record | indicator, unit, evidenceType (measured, calculated, estimated), before?, after?, period, interventionId?, verificationState |
| Notification | type, title, link, createdAt, readAt? |

### 20.7 Integration boundaries

None of these exist yet. Each sits behind an interface with a demo adapter.

| Integration | UI that depends on it | Boundary rules |
|---|---|---|
| Firebase Authentication | Auth pages, `ProfileMenu`, guards | Roles must be assigned by a trusted server or admin process, not writable by the client |
| Firestore | All records, dashboards | Security rules enforce §10.5; design for pagination and read limits |
| Firebase Storage (or alternative) | `EvidenceUploader`, research files | Rules on type, size, ownership; strip metadata for public copies. May require a paid plan: verify |
| AI / analysis service | Risk, forecasts, recommendations, waste classification | Called only through a server-side function; keys never in the browser; returns model name and version |
| Sensor ingestion (MQTT or HTTP) | Sensors, water, air, soil | Needs a server-side broker or bridge; a static site cannot ingest continuously |
| Satellite imagery source | Satellite, map overlay | Respect licence and attribution; processing is server-side |
| Map and geocoding provider | All maps, `LocationPicker` | Follow provider terms; any browser key must be domain-restricted and treated as public |
| Email or notification delivery | Auth, contact, alerts | Never show "sent" without confirmation |
| Server functions (Netlify or Firebase) | Anything needing secrets or privileged writes | Check free-tier availability before relying on them |

No API keys, credentials or project IDs belong in this document, in source control, or in client code as secrets. Use environment variables on the server side.

### 20.8 Demo mode rules

1. A single configuration flag controls demo mode; default **on** until a real source is connected.
2. `DemoBanner`: "DEMO MODE — example data. Nothing here is a real measurement." Not dismissible.
3. Every demo value or record carries `DEMO` or `SIMULATED` at the point of display, not only in the banner.
4. Names are obviously fictional ("DEMO Station A", "DEMO Area 1"). No real organisations, people, partners or research papers.
5. Demo map points use a clearly labelled sample area, not presented as real findings about a real community.
6. No "Live", "Connected" or "Sent" for simulated behaviour.
7. Submissions say where they were stored ("on this device only").
8. Mixed mode: demo status is per record, so real and demo data are never merged silently.

### 20.9 Future integration notes

| Components that stay unchanged | What changes when real services connect |
|---|---|
| `ChartFrame`, `DataTable`, `MeasurementValue`, `DataProvenanceLabel` | Real sources replace demo names; demo flags become false |
| `RiskSummaryPanel`, `EvidenceLedger`, `ForecastChart`, `ModelInfoCard` | Add running, queued, quota-exceeded and model-error states; real version and evaluation |
| `StationList`, `StationStatusBadge` | Add true heartbeat and ingestion errors; "Live" permitted only while delivering |
| `ImageryViewer`, `MetadataPanel` | Add tile loading, processing queue, licence limits |
| `EvidenceUploader` | Add server processing, scanning, quota errors |
| `ClassificationResult` | Replace demo state with confidence, alternatives, correction feedback |
| `NotificationList` | Add delivery channels and failures |
| `DemoRoleSwitcher`, `SensorSimulator` | Remove the switcher; restrict the simulator to admins and keep its labels |

---

## 21. QA and acceptance checklist

### Visual consistency
- [ ] Only semantic tokens used; no raw HEX in components.
- [ ] Display serif only for headings of 24px and above.
- [ ] No page is a stack of identical card rows; no neon green or pill-button styling.
- [ ] 3D appears only in the scenes of §6.1, each with a working fallback.

### Route completeness
- [ ] Every route in §7 renders a unique title and content.
- [ ] All seven public areas exist.
- [ ] All 16 features are reachable from navigation within two actions.
- [ ] Unknown routes show 404; restricted routes show access denied.

### Interactions
- [ ] All eight journeys of §13 complete in demo mode.
- [ ] Recoverable errors keep input; destructive actions confirm.
- [ ] Filters survive reload and Back.

### Responsiveness
- [ ] Checked at 320, 390, 768, 1024, 1440px.
- [ ] No horizontal page scroll; tables and maps transform as in §16.
- [ ] Report wizard is completable one-handed on a phone.

### Accessibility
- [ ] Keyboard-only completion of sign-in, report, review and intervention flows.
- [ ] Automated scan has no serious violations, followed by manual screen-reader checks.
- [ ] Charts have table alternatives; maps have list alternatives.
- [ ] Reduced-motion removes parallax, counters and 3D movement.
- [ ] Page usable at 200% and 400% zoom.

### Role permissions
- [ ] Each of the five roles sees only the navigation and actions of §10.5.
- [ ] Reviewers cannot decide their own submissions; participants cannot verify their intervention.
- [ ] Admin controls are not rendered for others.
- [ ] Before real data: server rules tested to reject unauthorised reads and writes.

### Data provenance and honesty
- [ ] Every value shows unit, time and origin.
- [ ] Demo and simulated labels appear in cards, charts, maps, details and exports.
- [ ] Missing data never renders as zero or as low risk.
- [ ] No "Live", "certified", "safe to drink" or accuracy claims.
- [ ] No invented statistics, partners, DOIs or tree counts.

### States
- [ ] Each module has loading, empty, error, success and offline behaviour.
- [ ] Permission-denied and not-connected states exist.
- [ ] Upload failure and retry tested.

### Performance and security hygiene
- [ ] 3D, maps and charts are code-split; main content usable before they load.
- [ ] No secrets in the repository or bundle.

---

## 22. Glossary and unresolved assumptions

### 22.1 Glossary

| Term | Meaning |
|---|---|
| Observation | Any recorded information about an environmental condition |
| Report | A community-submitted observation with a status |
| Station | A monitoring location that may hold one or more devices |
| Device / sensor | Hardware or simulator producing measurements |
| Provenance | Where information came from and how it was produced |
| Community-verified | Passed platform review; not scientific certification |
| TrustScore | Evidence completeness score, rubric TS-1 |
| Risk indication | Analytical estimate of concern level with confidence |
| Uncertainty band | Range within which a model expects values, at a stated level |
| Baseline | Measurement before an intervention |
| Intervention | A planned environmental action with milestones and indicators |
| AOI | Area of interest selected on a map |
| NDVI | Normalised Difference Vegetation Index, a satellite-derived vegetation measure |
| NTU | Nephelometric Turbidity Unit |
| EC | Electrical conductivity |
| PM2.5 / PM10 | Airborne particles up to 2.5 / 10 micrometres |
| MQTT | A lightweight publish/subscribe protocol used by many sensors |

### 22.2 Open decisions

The defaults let implementation proceed now.

| # | Decision needed | Default used | Affects |
|---|---|---|---|
| 1 | Pilot location and priority problem | None; configurable (A2) | Demo content, default map view |
| 2 | Interface languages | English (A3) | Copy, fonts |
| 3 | Who approves reviewers and researchers | Administrator (A6) | Access flow |
| 4 | Minimum age and consent policy | Needs legal review | Sign-up, photos |
| 5 | Data retention and licence for contributions | Needs legal review | Privacy, export, deletion |
| 6 | Reference ranges and standards by domain | None configured (A10) | Alerts, risk |
| 7 | TrustScore weights | TS-1 default; needs expert review and user testing | Verification |
| 8 | Evidence rules for risk levels and "Insufficient data" | Needs a documented method from a domain expert | Risk Analyzer |
| 9 | Map, imagery and AI providers | Not chosen | Integrations, cost |
| 10 | Hosting of server functions and sensor ingestion | Not chosen | Sensors, AI |
| 11 | Retention of anonymised verified records after account deletion | Subject to privacy policy | Settings copy |

Assumptions A1–A10 are listed in §1.5.

---

*End of blueprint. This document specifies a design. It does not describe a built, tested or operating system.*
