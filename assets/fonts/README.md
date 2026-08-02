# Pixel display font

**Silkscreen**, by the Silkscreen Project Authors, used for headings, buttons
and numbers. Body text stays in the system sans so paragraphs and a 260px popup
remain comfortable to read.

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
