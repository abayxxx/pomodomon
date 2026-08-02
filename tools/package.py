#!/usr/bin/env python3
"""Build the zip to upload to the Chrome Web Store.

Only what the extension needs at runtime goes in. The art generator, the docs
and the git metadata are all repo furniture — shipping them bloats the upload
and gives a reviewer more surface to ask about.

The version comes from manifest.json, so the zip can't disagree with what the
store reads.

Usage:  python3 tools/package.py
"""
import json
import os
import zipfile

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_ROOT, "dist")

# Everything the extension loads at runtime, and nothing else.
INCLUDE = ["manifest.json", "src", "assets"]

SKIP_SUFFIXES = (".DS_Store", ".pyc")


def collect():
    for entry in INCLUDE:
        path = os.path.join(REPO_ROOT, entry)
        if os.path.isfile(path):
            yield path, entry
            continue
        for folder, _dirs, files in os.walk(path):
            for name in sorted(files):
                if name.endswith(SKIP_SUFFIXES):
                    continue
                full = os.path.join(folder, name)
                yield full, os.path.relpath(full, REPO_ROOT)


def main():
    manifest = json.load(open(os.path.join(REPO_ROOT, "manifest.json")))
    version = manifest["version"]

    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, f"pomodomon-{version}.zip")

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        count = 0
        for full, arcname in collect():
            archive.write(full, arcname)
            count += 1

    size = os.path.getsize(out) / 1024
    print(f"wrote dist/pomodomon-{version}.zip  ({count} files, {size:.0f} KB)")
    print("\nUpload at https://chrome.google.com/webstore/devconsole")
    print("Listing copy and permission justifications are in STORE.md")


if __name__ == "__main__":
    main()
