# Pomodomon logo

The **Study Slime**: Sprout, the default creature, in the mortarboard it earns
at its last growth stage. It is drawn on a 16×16 grid, so the 16px icon *is* the
master and every bigger size is a whole-number upscale. Never smooth or
anti-alias it.

Regenerate everything with `python3 tools/make_brand.py`. The colours are read
from the landing page palette, so change them there and in the script together.

## Colours

| Role | Hex | Landing token |
|---|---|---|
| Body | `#3f9e7c` | `--mint` |
| Shade, tassel, mouth | `#2f7f63` | `--mint-deep` |
| Cap, pupils, wordmark | `#3a4a5c` | `--ink` |
| Eye highlight, reversed art | `#fffdf9` | `--surface` |
| Tile / page | `#fdf8f1` | `--bg` |

## Files

| Use | File |
|---|---|
| Default mark | `svg/symbol.svg` |
| One colour (stamps, single-ink print) | `svg/symbol-mono.svg` |
| On dark | `svg/symbol-reversed.svg`, `svg/lockup-horizontal-reversed.svg` |
| App / tile icon | `svg/symbol-on-cream.svg`, `png/icon-180.png` |
| Lockups | `svg/lockup-horizontal.svg`, `svg/lockup-stacked.svg`, `svg/lockup-horizontal-mono.svg` |
| Chrome Web Store icon | `png/store-icon-128.png` (96px art, 16px transparent padding) |
| Pixel-exact PNGs | `png/symbol-{16,32,48,64,256,512}.png` |
| Landing page | `docs/favicon.svg`, `docs/favicon.ico`, `docs/icon-180.png`, `docs/og-image.png` |

Run `python3 tools/make_icons.py` after regenerating the logo to refresh the
extension and toolbar icons. Notifications use the selected creature.

## Rules

- **Scale in whole multiples of 16px** (16, 32, 48, 64…) and keep
  `image-rendering: pixelated` / `shape-rendering: crispEdges`. Odd sizes blur
  the pixels.
- **Clear space:** one cap-height (3 grid pixels) on every side.
- **Minimum size:** 16px for the symbol, 120px wide for the horizontal lockup.
- **Backgrounds:** colour mark on `#fdf8f1`, `#fffdf9` or white; reversed mark on
  `#3a4a5c` or darker. Use the one-colour mark on anything busy.
- **Don't** recolour the body outside the palette, add outlines or shadows,
  rotate it, or set the wordmark in another font.

## Concepts

`concepts/` keeps the three explored directions (A Study Slime, chosen; B Tomato
Sprout; C Focus Ring) and the overview sheet. The wordmark is built from pixel
squares, not a font, so there is no font licence attached to the logo.
