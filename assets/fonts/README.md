# Pixel display font

**Pixelify Sans**, by the Pixelify Sans Project Authors — used for the entire
interface, headings and prose alike.

Chosen over an all-caps pixel face (Silkscreen was the first pick) because it
has **true lowercase**: ascenders, descenders and real word shapes, which is
what the eye scans by. An all-caps face turns every paragraph into shouting and
forces tiny type with wide leading to stay legible. This one reads at normal
sizes.

`pixel.woff2` is the variable-weight Latin subset (12 KB), so headings can be
700 while prose stays 400. Licensed under the [OFL](OFL.txt), which permits
self-hosting and redistribution — the licence file must travel with the font,
which is why it's here.

Self-hosted rather than loaded from Google Fonts on purpose: a third-party
request would contradict the "no third-party services" claim in the privacy
policy, which is served on the same page.

There are two copies of this folder, `assets/fonts/` and `docs/fonts/`, because
GitHub Pages serves `docs/` as the site root and can't reach `assets/`.

To swap the face, replace `pixel.woff2` and its `OFL.txt`. The CSS refers to the
family name `Pixel`, not to Pixelify — but check the sizes: a face without
lowercase needs roughly 25% smaller type and much looser leading.
