# Pixel display font

**Silkscreen**, by the Silkscreen Project Authors, used for everything the
extension draws — headings, buttons, numbers and body copy alike. Every glyph is
a capital, so each surface sets it small and loose (11px/1.85 in the 260px
popup, 12px/1.9 on the stats page) to stay comfortable across several lines.

The on-page pet loads it too, which is why `pixel.woff2` is listed in
`web_accessible_resources`: a content script can't reach an extension file that
isn't. It's registered there with the `FontFace` API under the family name
`Pomodomon Pixel`, because Chrome ignores an `@font-face` rule declared inside a
shadow root. The pet's dismiss button stays in the system sans on purpose — it
is a multiplication sign, and this is the Latin subset.

`pixel.woff2` is the Latin subset (3.5 KB), which covers everything this UI
uses. Licensed under the [OFL](OFL.txt), which permits self-hosting and
redistribution — the licence file must travel with the font, which is why it's
here.

Self-hosted rather than loaded from Google Fonts on purpose: a third-party
request would contradict the "no third-party services" claim in the privacy
policy, which is served on the same page.

There are two copies of this folder, `assets/fonts/` and `docs/fonts/`, because
GitHub Pages serves `docs/` as the site root and can't reach `assets/`.

To swap the face, replace `pixel.woff2` and its `OFL.txt`. Nothing else changes
— the CSS refers to the family name `Pixel`, not to Silkscreen.
