// Getting Silkscreen onto a page that isn't ours.
//
// Two content scripts want it — the pet's speech bubble and the answer box —
// and both are injected into arbitrary sites. Chrome ignores an `@font-face`
// declared inside a shadow root, so the face has to be registered against the
// page's own document instead. Registering a family nothing on the page will
// ever name is the least invasive way in: it defines a face, it doesn't restyle
// anything.
//
// Both scripts import this from the same extension URL, so they share one
// module instance and the work happens once however many of them ask.

import { api } from './api.js';

/** Always paired with a real fallback: a strict page CSP can refuse the fetch. */
export const PIXEL_STACK = '"Pomodomon Pixel", ui-monospace, "Courier New", monospace';

let pending = null;

export function ensurePixelFont(doc = document) {
  if (pending) return pending;
  pending = (async () => {
    try {
      const face = new FontFace(
        'Pomodomon Pixel',
        `url("${api.runtime.getURL('assets/fonts/pixel.woff2')}") format("woff2")`,
        { display: 'swap' },
      );
      doc.fonts.add(await face.load());
      return true;
    } catch {
      // Monospace it is. Nothing that asks for the face breaks without it.
      return false;
    }
  })();
  return pending;
}
