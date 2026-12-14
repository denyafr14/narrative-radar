# Design references — typography & card system v2 (2026-12-14)

The user asked for fonts and boxes that stop looking generic, using a good
GitHub template as reference. The templates below were used as
**design-language inspiration only**. No code was copied from any of them;
all CSS/JS in this repo is original vanilla implementation. Licenses were
verified against each repository on 2026-12-14 (GitHub license API), so the
patterns could be studied and re-implemented freely with attribution here.

## References

| Repository | License (verified 2026-12-14) | What was borrowed as inspiration |
|---|---|---|
| [satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin) | MIT ([LICENSE](https://github.com/satnaing/shadcn-admin/blob/main/LICENSE)) | Clean dashboard language: quiet sidebar with icon rows and an active pill, restrained card borders, generous radius, KPI tiles with small uppercase labels. Re-implemented as our icon sidenav + active gradient pill (no React/shadcn code). |
| [tremorlabs/tremor](https://github.com/tremorlabs/tremor) | Apache-2.0 ([LICENSE](https://github.com/tremorlabs/tremor/blob/main/LICENSE)) | Analytics components: KPI cards, and especially the **bar list** — rows with an inline proportional bar behind the label. Our "All narratives, ranked" list is an original take on that pattern. |
| [tremorlabs/tremor-blocks](https://github.com/tremorlabs/tremor-blocks) | MIT ([LICENSE.md](https://github.com/tremorlabs/tremor-blocks/blob/main/LICENSE.md)) | Block composition: how KPI tiles, lists and panels are grouped into one analytics surface with consistent spacing. |
| [ColorlibHQ/gentelella](https://github.com/ColorlibHQ/gentelella) | MIT ([LICENSE.txt](https://github.com/ColorlibHQ/gentelella/blob/master/LICENSE.txt)) | Vanilla-JS admin template patterns (proof the language works without a framework): stat tiles with accent edges, panel headers, dense-but-readable tables. |
| [hubeiqiao/apple-bento-grid](https://github.com/hubeiqiao/apple-bento-grid) | MIT (LICENSE in repo) | Apple-style **bento grid**: asymmetric tiles with varied spans, one hero tile, gradient accents, big numerals as the visual anchor. Our overview metric row and hero follow this composition. |

Because no source code or assets were copied or adapted from these
repositories, no license notices are required in the shipped code; this file
is the attribution record. If a future change adapts an actual snippet, its
license notice must be added here and in the file that contains it.

## Typography decision

- **Display / headings / big numbers: Space Grotesk** (500/600/700). Chosen
  over Sora because its technical, slightly squared letterforms and distinctive
  numerals fit a radar/intelligence terminal and pair with the mono labels;
  Sora reads rounder and more generic-SaaS at display sizes.
- **Body / UI: Manrope** (400–800). Warmer and more characterful than Inter
  everywhere, still highly legible at 13–15px.
- **Mono / eyebrows / data labels: JetBrains Mono** (400/600/700), kept.
- Section eyebrows are numbered mono labels (`01 Overview`, `02 Discovery`, …),
  headings use tight letter-spacing, all numerals are tabular.
- Loaded from Google Fonts with `display=swap`, only the weights above.
  Font licenses: Space Grotesk, Manrope and JetBrains Mono are all
  SIL Open Font License 1.1.

## Card / surface system

- Layered surfaces: gradient panel fill + gradient border (violet → slate →
  cyan) via the padding-box/border-box technique, inner top highlight, deep
  soft shadow, 18px radius (24px hero).
- Blueprint grid + restrained violet/cyan radial glows behind the app;
  radar-rings watermark in the hero.
- Bento overview: metric tiles with varied column spans and per-tile accent
  lines; ranked narratives as a bar list; strongest/weakest accent tiles.
- Narrative cards: SVG score-ring gauge, band-colored accent edge and hover
  glow, ghost rank watermark numeral, gradient-filled 7d sparkline,
  refined P/V/B mini-bars, boxed top-contributor row.
- Consistent treatment for tables, signals (icon chip + accent spine),
  rotation heat cells, brief and report steps; gradient primary buttons,
  focus-ring glow on inputs.
- Accessibility: body text contrast ≥ 4.5:1 on panel surfaces, visible
  focus, `prefers-reduced-motion` disables sweep/hover motion, tap targets
  ≥ 40px, mobile 390px without horizontal overflow.

## Generated artwork (2026-12-14)

After user feedback that the surface still read as a generic template, four
AI-generated in-house artworks were created and integrated as the product's
visual identity (no text or logos in the artwork, decorative `alt=""`):
`public/generated/hero-radar.webp` (3D glass radar core, hero background),
`constellation.webp` (12 sector clusters; Discovery banner + distinct
per-narrative card-header crops + Detail backdrop),
`solana-liquidity.webp` (Solana banner), `signal-pulse.webp`
(Signals/Brief banners). Optimized WebP (1600/1400px, q80, 60–107 KB each);
OG/Twitter image derived from the hero as 1200×630 JPEG. Banners lazy-load,
hero is preloaded with `fetchpriority=high`; motion (hero parallax/shimmer,
banner reveal, card-art hover) is disabled under `prefers-reduced-motion`.
