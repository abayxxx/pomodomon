# Pixel display font

Headings and buttons use a pixel font; body text stays in the system sans so
paragraphs and a 260px popup remain comfortable to read.

**The font file isn't committed** — drop one in and it takes effect. Until then
everything falls back to the system sans and nothing looks broken.

## Adding it

1. Download a pixel font as `.woff2`. Both of these are
   [OFL licensed](https://openfontlicense.org), so they can be self-hosted and
   redistributed in this repo:
   - [Silkscreen](https://fonts.google.com/specimen/Silkscreen) — softer, more
     readable at small sizes. The better pick for UI.
   - [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) —
     chunkier and more arcade. Needs generous letter-spacing and size.
2. Save it as **`pixel.woff2`** in **both** `assets/fonts/` and `docs/fonts/`.
   Two copies because GitHub Pages serves `docs/` as the site root and can't
   reach `assets/`.
3. Keep the font's own `OFL.txt` alongside it — the licence requires the notice
   travel with the file.

Self-hosted rather than loaded from Google Fonts on purpose: a third-party
request would contradict the "no third-party services" claim in the privacy
policy, which is served on the same page.
