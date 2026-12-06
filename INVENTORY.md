# LaserWith.com — Deliverable Inventory (Phase 0, auraUX v4)

Perf mode: **CINEMATIC** (award-genre page; LH perf ceiling ~0.94–0.95, a11y ≥0.95).
Reference for technique only: lusion.co (virtual scroll, WebGL world, set-piece frame,
velocity skew, magnetic UI). Zero assets/copy/ornament copied — all generative + original.
Brand assets (user's own): LaserWith wordmark, starburst core mark, 12-foundations wheel,
blue-on-black system — required, recreated procedurally.

## Moodboard → named visual devices (each must appear)
- [x] D1 **Core starburst**: 6-spoke asterisk, terminal dots, hot center flare — WebGL particle assembly (hero) + SVG (header/footer/diagram center)
- [x] D2 **Radial orbit diagram**: 12 numbered circles on dotted orbit, traveling comet lights (ch. 07 canvas)
- [x] D3 **Registration chrome**: corner crop marks + edge ticks, fixed frame (like the deck's print marks)
- [x] D4 **Glow-streak hairline**: 1px divider with traveling blue light pulse
- [x] D5 **Numbered chapters**: mono blue numerals 01–07, oversized ghost numerals behind titles
- [x] D6 **Mantra micro-caps**: "ONE CORE · THREE PILLARS · SIX SYSTEMS · TWELVE FOUNDATIONS · INFINITE EXPANSION" — footer marquee + hero kicker
- [x] D7 **Circle node**: blue number over white label in 1px circle (diagram + list markers)
- [x] D8 **Concentric dotted rings**: faint orbital rings behind set pieces
- [x] D9 **Chapter HUD**: "01 / 07" pagination top-right, live on scroll
- [x] D10 **Laser beam**: additive volumetric beam — hero sweep + prism refraction set piece

## System
- Palette: ink #04050a · panel #0a0c14 · laser blue #2e6bf6 (core #7fa9ff, deep #16357f) · white #f2f4f8 · body #a7aebe. Blue reserved for signal (numbers, beams, hovers) — never decorative wash.
- Type: **Archivo** (display, tight tracking; wordmark Laser=400/With=700) + **IBM Plex Mono** (numerals, kickers, HUD). No raw Inter/system as distinctive font.
- Gates (light-on-dark): display glyph-core 245–250 · body 198–205 · kickers 160–180 @ ≥500 · labels-over-art ≥120 on opaque underlay · same-rank spread ≤4 · 0 pageerrors · fps ≥30 real GPU · axe 0 serious/critical · LH perf ≥0.94 / a11y ≥0.95.
- Dark-on-light gates: N/A — single dark theme by design (deck is black; committed look, body bg painted explicitly).
- Hue-ramp gate: N/A — single-hue blue system, no spectral chapter ramp.
- Light-section grounds gate: N/A — no light sections.

## Sections × craft details (≥5 named per section beyond layout)

### 0 Preloader
- [x] Odometer digit strips (transform, not textContent) 000→100
- [x] Brand mark as data-URI `<img fetchpriority=high>` (LCP anchor)
- [x] Starburst spokes draw-on (stroke-dashoffset) synced to count
- [x] Min 1.9s cinematic hold, gated also on world.ready + fonts
- [x] Exit: mark collapses to header wordmark position, panel wipes upward with 2-layer stagger

### 1 Hero — "LaserWith®"
- [x] Particle cloud assembles the actual starburst mark from a procedurally rastered alpha mask
- [x] Beam sweep: horizontal additive beam flares across at load end
- [x] Per-letter overshoot reveal (118%+9deg → −3.5% → 0) on display line
- [x] ® symbol as superscript micro-circle, mono, blue
- [x] Mouse fluid: cursor velocity swirls particles (projected plane push)
- [x] Scroll cue: animated tick column + mono "SCROLL" + progress hairline
- [x] Ghost registration cross behind title (offset, 12% opacity — never through the wordmark)

### 2 Ch 01 Front End
- [x] Three pillar cards, each with live seeded canvas art (pulse waveform / dot-matrix / node graph)
- [x] Card hover: art attract+swirl toward cursor, 1px blue border sweep (gradient border-image trick)
- [x] Ghost numeral "01" 28vw mono behind title, parallax at 0.85×
- [x] Opaque underlay strip behind every card caption (gate: core ≥120)
- [x] Per-card tilt persistence through WAAPI entrance (computed-transform append)

### 3 Ch 02 Insights / Knowledge Center
- [x] 11 topic chips (dental, medical/aesthetic, provider growth…) with magnetic hover + stagger reveal
- [x] Repurpose flow diagram: one source node → 5 channel nodes, animated dashes flowing (canvas)
- [x] Mock article card: generative header art + author/date/review metadata row (SEO anatomy)
- [x] "Entry points" counter odometer ticking as section enters
- [x] Hairline glow-streak divider between editorial rows

### 4 Ch 03 Fotona set piece (the "subject in space" slot)
- [x] Framed scene scaling 0.7→1, radius eases down (own backdrop canvas @0.72×, half-rate)
- [x] Alpha-WebGL prism: fresnel octahedron + edge wires, tumble mapped to section progress
- [x] Beam enters left → refracts into 5-blade blue fan on exit (additive planes)
- [x] 15-step presentation rail (LaserWith → … → decision), steps ignite sequentially with progress, connecting line fills
- [x] Dotted concentric rings behind prism (D8)
- [x] Assumptions fine-print plate: "internal / Fotona-provided assumptions or LaserWith projections until verified"
- [x] Copy fades in during second half (clamp((p−0.42)/0.2))

### 5 Back-end band (opaque rhythm break)
- [x] Full-opaque panel (occlusion-culls the world render)
- [x] "BACK END + BUSINESS INFRASTRUCTURE" wide-tracked kicker with glow streak
- [x] Three system rows 04/05/06 with circle-node markers (D7)
- [x] Row hover: numeral fills blue, hairline extends
- [x] $25,000 handoff terms as mono spec-sheet block (Foundation + Handoff)
- [x] Edge ticks column labeling rows like a technical drawing

### 6 Ch 07 Business Result
- [x] 12-foundations orbit canvas: numbered circle nodes, comet travelers, hover-nearest glow
- [x] Center starburst with breathing flare (D1)
- [x] Three-sides triangle device: LaserWith / Manufacturer / Providers with value-flow dashes
- [x] Particle world converges to orbit ring behind this chapter
- [x] Node labels = the actual 12 foundations (brand asset): Integrity…Wisdom
- [x] Mantra line letterspaced under diagram (D6)

### 7 Footer / CTA
- [x] Magnetic CTA pill "Begin the Fotona conversation" (~0.3× offset, spring release)
- [x] Mantra marquee, pause on hover (D6)
- [x] Registration corner marks + "LaserWith® — © 2026" mono
- [x] Contact hairline links with underline draw-on
- [x] Final beam pulse across the top hairline when footer enters

## Global states & a11y
- [x] focus-visible outlines on all interactive; keyboard scroll (arrows/space/home/end)
- [x] prefers-reduced-motion: native scroll, no skew/overshoot, static world frame, no marquee
- [x] hover/active on chips, cards, links, CTA; cursor difference-blend dot+ring (hidden on touch/RM)
- [x] `<main>` landmark, sr-only h2s, alt/aria on all canvases, skip-link
- [x] Empty/error states: N/A (static site, no forms/data fetch in v1) — de-scoped, no dead UI shipped
- [x] Loading state = preloader; JS-disabled: content readable via `<noscript>` unhide CSS

## Verification plan
Playwright headless sweep (WheelEvents) → 0 pageerrors, paint probes, hover probes →
sips downsample + PIL crops → CDP :9222 fps gate (fallback: headed 4× throttle, stated) →
axe + Lighthouse → 3-judge panel (crops mandatory, glyph-core measured) → converge ≤5 rounds.
