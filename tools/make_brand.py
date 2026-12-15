#!/usr/bin/env python3
"""Generate the Pomodomon logo kit into brand/.

The mark is the Study Slime: the default creature in a mortarboard, drawn on a
16x16 grid so the 16px favicon is pixel-for-pixel the master and every larger
size is a whole-number upscale. Colours come straight from the landing page
(docs/index.html :root), so the logo and the site never drift apart.

Outputs (all regenerated on every run):

  brand/svg/      symbol, mono, reversed, horizontal + stacked lockups
  brand/png/      store icon, favicons, apple-touch icon, lockup PNGs
  docs/           favicon.svg, favicon.ico, icon-180.png for the landing page

Build-time helper; nothing here ships in the extension.

Usage:  python3 tools/make_brand.py
"""
import os
import struct

from pixels import TRANSPARENT, upscale, write_png

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRAND = os.path.join(REPO_ROOT, "brand")
DOCS = os.path.join(REPO_ROOT, "docs")

# Landing page palette (docs/index.html :root).
PALETTE = {
    "bg": "#fdf8f1",
    "surface": "#fffdf9",
    "ink": "#3a4a5c",
    "mint": "#3f9e7c",
    "mint_deep": "#2f7f63",
}

# c = cap / pupils (ink)   b = body (mint)   d = shade, tassel, mouth (mint deep)
# w = eye highlight (surface)
SYMBOL = [
    "................",
    "..cccccccccccc..",
    "....cccccccc.d..",
    ".....cccccc..d..",
    ".............dd.",
    ".....bbbbbb.....",
    "...bbbbbbbbbb...",
    "..bbbbbbbbbbbb..",
    ".bbbbbbbbbbbbbb.",
    ".bbbwcbbbbwcbbb.",
    ".bbbccbbbbccbbb.",
    "bbbbbbbddbbbbbbb",
    "bbbbbbbbbbbbbbbb",
    "dbbbbbbbbbbbbbbd",
    ".dddddddddddddd.",
    "................",
]
COLOUR_OF = {"c": "ink", "b": "mint", "d": "mint_deep", "w": "surface"}

# One-colour version: everything ink, eyes and mouth knocked out.
MONO = [
    row.replace("w", ".").replace("b", "c").replace("d", "c")
    for row in SYMBOL
]
MONO[9] = ".ccc..cccc..ccc."
MONO[10] = ".ccc..cccc..ccc."
MONO[11] = "ccccccc..ccccccc"

# Pixel wordmark: 5-row x-height, 2-row ascender (d) and descender (p).
GLYPHS = {
    "p": ["####.", "#...#", "#...#", "#...#", "####.", "#....", "#...."],
    "o": [".###.", "#...#", "#...#", "#...#", ".###.", ".....", "....."],
    "m": ["####.", "#.#.#", "#.#.#", "#.#.#", "#.#.#", ".....", "....."],
    "n": ["####.", "#...#", "#...#", "#...#", "#...#", ".....", "....."],
}
D_GLYPH = ["....#", "....#", ".####", "#...#", "#...#", "#...#", ".####"]
WORD = "pomodomon"
ADVANCE = 6  # 5px glyph + 1px gap


def hex_to_rgba(value):
    value = value.lstrip("#")
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4)) + (255,)


# ---------------------------------------------------------------- SVG output

def runs(grid, char):
    """Horizontal runs of one character, as (x, y, length)."""
    for y, row in enumerate(grid):
        x = 0
        while x < len(row):
            if row[x] == char:
                start = x
                while x < len(row) and row[x] == char:
                    x += 1
                yield start, y, x - start
            else:
                x += 1


def grid_paths(grid, colours, unit, ox=0, oy=0):
    """One <path> per colour, built from merged pixel runs."""
    out = []
    for char, fill in colours.items():
        d = "".join(
            f"M{ox + x * unit} {oy + y * unit}h{n * unit}v{unit}h{-n * unit}z"
            for x, y, n in runs(grid, char)
        )
        if d:
            out.append(f'<path fill="{fill}" d="{d}"/>')
    return "\n".join(out)


def wordmark_grid():
    """The wordmark as a character grid: rows 0-1 ascender, 2-6 x-height, 7-8 descender."""
    width = len(WORD) * ADVANCE - 1
    rows = [["."] * width for _ in range(9)]
    for i, ch in enumerate(WORD):
        glyph, top = (D_GLYPH, 0) if ch == "d" else (GLYPHS[ch], 2)
        for gy, line in enumerate(glyph):
            for gx, px in enumerate(line):
                if px == "#":
                    rows[top + gy][i * ADVANCE + gx] = "#"
    return ["".join(r) for r in rows]


def svg_doc(body, width, height, title):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}" shape-rendering="crispEdges" role="img">\n'
        f"<title>{title}</title>\n{body}\n</svg>\n"
    )


def symbol_svg(colours, background=None, title="Pomodomon"):
    grid = SYMBOL if colours.get("w") else MONO
    if background:
        # On a tile the art needs breathing room: 13px units leave a 24px margin.
        body = f'<rect width="256" height="256" fill="{background}"/>\n'
        body += grid_paths(grid, colours, 13, 24, 24)
    else:
        body = grid_paths(grid, colours, 16)
    return svg_doc(body, 256, 256, title)


def lockup_svg(colours, word_colour, stacked=False, title="Pomodomon"):
    word = wordmark_grid()
    grid = SYMBOL if colours.get("w") else MONO
    if stacked:
        unit_w = 10                                   # wordmark pixel
        word_w = len(word[0]) * unit_w
        width = max(256, word_w)
        sym_x = (width - 256) // 2
        body = grid_paths(grid, colours, 16, sym_x, 0)
        body += "\n" + grid_paths(word, {"#": word_colour}, unit_w, (width - word_w) // 2, 272)
        return svg_doc(body, width, 272 + 9 * unit_w, title)
    unit_w = 20
    gap = 48
    word_x = 256 + gap
    word_y = 128 - (2 + 5) * unit_w + 30   # sit the x-height on the symbol's eye line
    body = grid_paths(grid, colours, 16)
    body += "\n" + grid_paths(word, {"#": word_colour}, unit_w, word_x, word_y)
    return svg_doc(body, word_x + len(word[0]) * unit_w, 256, title)


# ---------------------------------------------------------------- PNG output

def pixel_grid(grid, colours):
    return [
        [hex_to_rgba(colours[ch]) if ch in colours else TRANSPARENT for ch in row]
        for row in grid
    ]


def pad(pixels, size, fill=TRANSPARENT):
    h, w = len(pixels), len(pixels[0])
    top, left = (size - h) // 2, (size - w) // 2
    out = [[fill] * size for _ in range(size)]
    for y in range(h):
        for x in range(w):
            if pixels[y][x][3]:
                out[top + y][left + x] = pixels[y][x]
    return out


def save(path, pixels):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    write_png(path, pixels, len(pixels[0]), len(pixels))


def write_ico(path, pngs):
    """ICO with embedded PNG frames (supported by every current browser)."""
    header = struct.pack("<HHH", 0, 1, len(pngs))
    offset = 6 + 16 * len(pngs)
    entries, blobs = b"", b""
    for size, data in pngs:
        entries += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset)
        blobs += data
        offset += len(data)
    with open(path, "wb") as f:
        f.write(header + entries + blobs)


def main():
    colour = {k: PALETTE[v] for k, v in COLOUR_OF.items()}
    ink = {"c": PALETTE["ink"]}
    cream = {"c": PALETTE["surface"]}

    svg_dir = os.path.join(BRAND, "svg")
    os.makedirs(svg_dir, exist_ok=True)
    files = {
        "symbol.svg": symbol_svg(colour),
        "symbol-mono.svg": symbol_svg(ink, title="Pomodomon (one colour)"),
        "symbol-reversed.svg": symbol_svg(cream, background=PALETTE["ink"], title="Pomodomon (reversed)"),
        "symbol-on-cream.svg": symbol_svg(colour, background=PALETTE["bg"], title="Pomodomon (app icon)"),
        "lockup-horizontal.svg": lockup_svg(colour, PALETTE["ink"]),
        "lockup-horizontal-mono.svg": lockup_svg(ink, PALETTE["ink"], title="Pomodomon (one colour)"),
        "lockup-horizontal-reversed.svg": lockup_svg(cream, PALETTE["surface"], title="Pomodomon (reversed)"),
        "lockup-stacked.svg": lockup_svg(colour, PALETTE["ink"], stacked=True),
    }
    for name, text in files.items():
        with open(os.path.join(svg_dir, name), "w") as f:
            f.write(text)

    base = pixel_grid(SYMBOL, colour)  # 16x16, the master
    png_dir = os.path.join(BRAND, "png")
    for size in (16, 32, 48, 64, 256, 512):
        save(os.path.join(png_dir, f"symbol-{size}.png"), upscale(base, size // 16))
    # Chrome Web Store: 128px with the art at 96px and 16px transparent padding.
    save(os.path.join(png_dir, "store-icon-128.png"), pad(upscale(base, 6), 128))
    # Apple touch / app icon: cream tile, art at 144px.
    tile = pad(upscale(base, 9), 180, hex_to_rgba(PALETTE["bg"]))
    save(os.path.join(png_dir, "icon-180.png"), tile)

    # Landing page favicons.
    ico_frames = []
    for size in (16, 32, 48):
        path = os.path.join(png_dir, f"symbol-{size}.png")
        with open(path, "rb") as f:
            ico_frames.append((size, f.read()))
    write_ico(os.path.join(DOCS, "favicon.ico"), ico_frames)
    with open(os.path.join(DOCS, "favicon.svg"), "w") as f:
        f.write(files["symbol.svg"])
    save(os.path.join(DOCS, "icon-180.png"), tile)
    print(f"wrote {len(files)} SVGs to brand/svg, PNGs to brand/png, favicons to docs/")


if __name__ == "__main__":
    main()
