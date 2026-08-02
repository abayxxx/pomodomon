"""PNG output for the generated pet art.

Everything here works on grids of RGBA tuples — the pet itself is drawn by
tools/render.py. Kept dependency-free on purpose: the whole art pipeline runs
with a stock Python install.

Nothing here ships in the extension.
"""
import struct
import zlib

TRANSPARENT = (0, 0, 0, 0)


def upscale(pixels, scale):
    """Nearest-neighbour, so the pixel grid stays crisp instead of blurring."""
    if scale == 1:
        return [list(row) for row in pixels]
    return [
        [pixels[y // scale][x // scale] for x in range(len(pixels[0]) * scale)]
        for y in range(len(pixels) * scale)
    ]


def tile(frames_by_row, scale, frame_px):
    """Lay frames out as a sheet: one animation per row, frames left to right.

    Rows may hold different frame counts; short rows are padded with blanks so
    the sheet stays rectangular. The CSS only ever plays the frames an animation
    actually declares.
    """
    columns = max(len(frames) for frames in frames_by_row)
    size = frame_px * scale
    width = columns * size
    blank = [[TRANSPARENT] * frame_px for _ in range(frame_px)]

    rows = []
    for frames in frames_by_row:
        padded = list(frames) + [blank] * (columns - len(frames))
        banded = [upscale(frame, scale) for frame in padded]
        for y in range(size):
            line = []
            for band in banded:
                line.extend(band[y])
            assert len(line) == width, f"row is {len(line)}px, expected {width}"
            rows.append(line)
    return rows, width, len(rows)


def write_png(path, rows, width, height):
    raw = b"".join(b"\x00" + b"".join(bytes(px) for px in row) for row in rows)

    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)))
        f.write(chunk(b"IDAT", zlib.compress(raw, 9)))
        f.write(chunk(b"IEND", b""))
