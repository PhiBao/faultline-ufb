# DESIGN.md — design direction, tokens, key screens

## Direction

**A seismograph / structural stress-lab instrument.** Faultline is a machine that shakes your code until something cracks — the interface should feel like the readout of that instrument: dark slate, precise mono data, one amber fault color, and state changes that read like instrument flips. Not a SaaS dashboard, not a chat app, not "AI purple".

References (direction, never copies): terminal density and honesty; Grafana/Ray-so instrument restraint; Bloomberg-terminal information confidence; brutalist print labs (oranges, registration marks). Emotional target: *credible lab equipment* — the user should feel the machine is doing work, not performing.

## Tokens (`src/app/globals.css`, Tailwind 4 CSS variables)

- **Color**
  - `--bg: #0B0E11` (slate-black), `--bg-raised: #12161B`, `--bg-sunken: #070A0D`
  - `--line: #1F262D` (hairline borders), `--line-strong: #2E3944`
  - `--text: #E8EDF2`, `--text-dim: #8A97A5`, `--text-faint: #55616E`
  - `--fault: #FFB224` (amber — THE accent: fault lines, active runs, findings)
  - `--fault-deep: #B36B00`; `--break: #FF5C4D` (broken/regression); `--survive: #3DD68C` (survived/pass)
  - Usage rule: amber = attention/activity; red strictly = a differential failure; green strictly = survived. No other hues. No gradients except the waveform trace opacity.
- **Type**
  - Display: Space Grotesk (wordmark, page titles, verdict numerals)
  - Data/code/machine output: IBM Plex Mono (400/500)
  - Body/UI: IBM Plex Sans (400/500)
  - Scale: 12/13 mono labels, 14 UI body, 16–20 section, 28–40 display; tabular-nums everywhere numbers stream.
- **Space**: 4px base grid; screen padding 24/32; hairline `--line` dividers, not boxes-on-boxes.
- **Radius**: 2–4px max. Sharp instrument edges. No pill buttons, no 2xl cards.
- **Motion**: state-change only — attack tiles flip (background + border color, 120ms ease-out); the seismograph trace animates only while the run is executing; finding cards slide in 150ms. `prefers-reduced-motion`: everything static except a subtle progress percentage. The product must look right with motion off (AGENTS.md §8).
- **Icons**: minimal line glyphs only where a label can't do it (close, copy, external link). No icon sets for decoration.

## Key screens

### 1. Landing `/`
- Above the fold: wordmark + seismograph mark; the identity sentence; a single mono input: `github.com/owner/repo/pull/N` + a hard-edged RUN button (amber text, hairline amber border). One example link under the input ("try a real PR →").
- Below: 3-step explanation strip (GENERATE → EXECUTE → PROVE) in mono, each with one sentence; the honest scope note (Node/TS + runnable tests). No feature grid, no screenshots carousel.

### 2. Run view `/run/[id]` (the product)
Layout: full-viewport, three bands, no page scroll until findings exist:
- **Header band** (48px): repo + PR number + status chip; right side: HUD (models with live tok/s, tokens, $ estimate, elapsed). Mono, tabular-nums, updates live.
- **Pipeline band** (36px): the phase rail — FETCH → GENERATE → SANDBOX → BASELINE → ATTACK → VERDICT — hairline-connected nodes; current node pulses amber; completed nodes dim green.
- **Main band** splits: left 2/3 = **attack wall** (grid of small tiles, one per attack: name, model badge, phase state — generating (dim amber, streaming char count), running (animated trace), survived (green tick + ms), broken (red + shake glyph), errored (hatched)); below the wall, a **console** strip (sunken bg, mono, last ~12 lines of sandbox output, auto-scroll, click to expand full log modal).
- Right 1/3 = **findings dock**: finding cards appear as they're confirmed. Card: title (short, e.g. "Zod parse throws on empty array"), severity tag, hypothesis line, THE CRASH OUTPUT (mono, sunken, red left rule, ~8 lines + expand), the failing test code (collapsed, expandable), repro commands with copy buttons, origin-model badge, CHALLENGE button.
- **Verdict state** (run done): the wall dims; a verdict panel heads the findings dock: broken case — "2 BROKEN · 16 SURVIVED" in display type with red underline; clean case — "18 ATTACKS · 0 SURVIVORS" in green with subline "no differential failures — merge with evidence" + share link.
- States: empty (no findings yet → "shaking…" placeholder with animated trace), error (full-width amber panel: what failed, what we did, honest reason), unsupported repo (explains the scope rule + why this repo tripped it), baseline-failed (amber banner per D7).

### 3. Share page `/r/[id]`
Read-only snapshot of the run view at completion: header, verdict panel, findings, full attack list with per-attack results, stats table (model IDs, tokens, tok/s, cost estimate, wall time), and the raw JSON download link. Server-rendered (works logged-out, linkable in README/issues).

### 4. Challenge thread (drawer in run view)
Clicking CHALLENGE opens a right drawer: transcript (user/assistant), assistant answers quote code with file:line mono references; if it launches a focused re-attack, a mini attack tile + result appear inline; withdrawal (if the re-attack survives) restyles the finding card to "withdrawn after challenge" — never deleted.

## Identity
- Wordmark: `FAULTLINE` in Space Grotesk 500, tight tracking, with a thin seismograph zigzag underline breaking through the word (SVG, amber).
- Mark: the zigzag alone (works at 16px).
- Favicon: zigzag on `--bg` (#0B0E11); also 96px PNG + apple-touch (T20).
- OG image (1200×630): dark slate, wordmark + identity sentence + a broken attack tile, amber fault line across.
- Voice: terse, instrument-grade. "18 attacks. 0 survivors." Never "Our AI-powered platform leverages…".

## Anti-slop rules (checked at T20)
1. No purple/indigo, no gradients on surfaces, no glassmorphism, no 2xl radii, no bento grids, no emoji, no marketing illustration.
2. Every number on screen is real data from the run — no decorative stats.
3. Mono for everything a machine produced; sans only for human-readable framing.
4. Motion = state changes only; looks correct with motion disabled.
5. Empty/error states are designed, not afterthoughts.
6. If it can be a hairline divider instead of a card, use the divider.
7. Self-check: "does this read as lab equipment, or as an AI-assembled component library?" If the latter, fix hierarchy/spacing/typography first — never add decoration.
