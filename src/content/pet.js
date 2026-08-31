// The pet overlay: a sprite pinned to a corner of every page, animating to
// match whatever the session is doing (DESIGN.md sec.10).
//
// Content scripts aren't ES modules, so the shared code is pulled in with a
// dynamic import from the extension origin rather than duplicated here.
//
// Two rules this file must never break:
//   1. It must not get in the page's way. Everything lives in a shadow root,
//      only the sprite itself takes pointer events, and there is always a hide
//      button — a pet you can't dismiss is a pet that gets uninstalled.
//   2. It never blocks or nags. The pet reacts; the user stays in control.

(async () => {
  // Only the top document gets a pet — otherwise every iframe grows one.
  if (window.top !== window) return;
  if (document.getElementById("pomodomon-root")) return;

  const url = (path) => chrome.runtime.getURL(path);
  const { PHASE, SESSION_KEY, getSession } = await import(
    url("src/common/session.js")
  );
  const { PROFILE_KEY, getProfile, isNeglected } = await import(
    url("src/common/progress.js")
  );
  const { SETTINGS_KEY, clampPosition, getSettings, petScale, updateSettings } =
    await import(url("src/common/settings.js"));
  const { pickLine, pickReaction } = await import(
    url("src/common/personality.js")
  );
  // Sheet geometry is shared with the popup and block page — see sprite.js.
  const {
    FRAME_PX,
    FRAMES,
    SHEET_W,
    SHEET_H,
    SPEED,
    keyframesName,
    rowFor,
    sheetUrl,
  } = await import(url("src/common/sprite.js"));

  // How long the pet celebrates after a session ends before settling down.
  const CELEBRATE_MS = 6_000;
  // How long it looks hurt after you come back from another tab.
  const SAD_MS = 4_000;
  // How long a hover reaction and its speech bubble last.
  const REACT_MS = 3_200;
  // Matches max-width in the bubble's CSS; used to decide when to tuck in.
  const BUBBLE_MAX_PX = 150;
  // Movement past this many px is a drag, not a click.
  const DRAG_THRESHOLD = 4;
  // How long between the pet's own unprompted little actions.
  const AMBIENT_MIN_MS = 24_000;
  const AMBIENT_MAX_MS = 55_000;
  const DEFAULT_POSITION = { right: 16, bottom: 16 };

  // Shared with the answer box, so the face is fetched once per page.
  const { PIXEL_STACK: PIXEL, ensurePixelFont } = await import(
    url("src/common/pixel-font.js")
  );
  await ensurePixelFont(document);

  const styles = `
    :host { all: initial; }
    /* --size / --sheet-* are set on the host in applySize(), so changing the
       size setting restyles everything without rebuilding this stylesheet. */
    .wrap {
      position: relative;
      width: var(--size);
      height: var(--size);
    }
    .pet {
      width: 100%;
      height: 100%;
      /* Set on the host in applyPosition(), because the creature can change
         under us — picking a new species must repaint every open tab. */
      background-image: var(--sheet);
      background-repeat: no-repeat;
      background-size: var(--sheet-w) var(--sheet-h);
      image-rendering: pixelated;
      opacity: 0;
      transform: translateY(10px);
      transition: opacity 0.35s ease, transform 0.35s ease;
      animation: ${keyframesName()} 1s steps(${FRAMES}) infinite;
      /* The only part of the overlay that takes pointer events. */
      pointer-events: auto;
      cursor: grab;
      touch-action: none;
    }
    .pet.is-visible { opacity: 1; transform: none; }
    .pet.is-dragging { cursor: grabbing; }
    @keyframes ${keyframesName()} {
      from { background-position-x: 0; }
      to { background-position-x: calc(-1 * var(--sheet-w)); }
    }
    /* Hold a single frame for anyone who'd rather not have motion on screen. */
    @media (prefers-reduced-motion: reduce) {
      .pet { animation: none; }
    }

    .bubble {
      position: absolute;
      /* Centred over the pet by default. --bx carries the horizontal part of
         the transform so the slide-in below can set the vertical part without
         clobbering the centring. */
      --bx: -50%;
      left: 50%;
      right: auto;
      /* Sits just above the pet's head, not the frame's top edge — the sprite
         is a dome on a ground line, so the frame's top ~28% is empty. */
      bottom: calc(var(--size) * 0.80);
      max-width: 150px;
      padding: 7px 10px;
      border-radius: 11px;
      background: #fffdf9;
      box-shadow: 0 2px 10px rgb(58 74 92 / 18%);
      color: #3a4a5c;
      /* Small and loose, for the same reason src/popup/popup.css is: every
         Silkscreen glyph is a capital, and these lines sit in a 150px bubble. */
      font: 10px/1.7 ${PIXEL};
      letter-spacing: 0.02em;
      text-align: center;
      white-space: nowrap;
      opacity: 0;
      transform: translate(var(--bx), 4px);
      transition: opacity 0.2s ease, transform 0.2s ease;
      pointer-events: none;
    }
    .bubble.is-visible { opacity: 1; transform: translate(var(--bx), 0); }
    /* The tail — what makes this read as speech rather than a label. Tapered
       and off-centre, the way a comic tail is drawn. */
    .bubble::after {
      content: "";
      position: absolute;
      bottom: -7px;
      left: var(--tail-left, 50%);
      right: var(--tail-right, auto);
      margin-left: var(--tail-nudge, -8px);
      width: 17px;
      height: 9px;
      background: #fffdf9;
      clip-path: polygon(0 0, 100% 0, 32% 100%);
    }
    /* Near a screen edge the bubble tucks in, but the tail keeps pointing at
       the pet, which is still centred under its own frame. */
    .bubble.align-left {
      left: 0;
      right: auto;
      --bx: 0;
      --tail-left: calc(var(--size) / 2);
    }
    .bubble.align-right {
      left: auto;
      right: 0;
      --bx: 0;
      --tail-left: auto;
      --tail-right: calc(var(--size) / 2);
      --tail-nudge: -9px;
    }

    .hide {
      position: absolute;
      /* Anchored to the drawn silhouette rather than the frame box. Measured
         from the sheet: the pet occupies roughly x 12-86%, y 28-83% of its
         frame, so a corner-anchored button floats away from it. Bottom right,
         so it never crowds the speech bubble above. */
      bottom: calc(var(--size) * 0.10);
      right: calc(var(--size) * 0.02);
      width: clamp(18px, calc(var(--size) * 0.22), 24px);
      height: clamp(18px, calc(var(--size) * 0.22), 24px);
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: #fffdf9;
      box-shadow: 0 1px 5px rgb(58 74 92 / 25%);
      color: #7d8a99;
      /* Deliberately not the pixel face: this is the multiplication sign, and
         the shipped subset is Latin only. A missing glyph here would leave the
         dismiss button blank, which is the one control that must always work. */
      font: 600 12px/1 system-ui, sans-serif;
      cursor: pointer;
      opacity: 0;
      transition: opacity 0.2s ease;
      pointer-events: none;
    }
    /* Only reachable once you're already interacting with the pet. */
    .wrap:hover .hide { opacity: 1; pointer-events: auto; }
    .hide:hover { color: #3a4a5c; }
  `;

  const host = document.createElement("div");
  host.id = "pomodomon-root";
  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = styles;

  const wrap = document.createElement("div");
  wrap.className = "wrap";
  const sprite = document.createElement("div");
  sprite.className = "pet";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  // Decoration around a visual pet; announcing it would interrupt whatever a
  // screen reader user is actually reading.
  bubble.setAttribute("aria-hidden", "true");
  const hideButton = document.createElement("button");
  hideButton.className = "hide";
  hideButton.type = "button";
  hideButton.title = "Hide the pet on every page";
  hideButton.setAttribute("aria-label", "Hide the pet");
  hideButton.textContent = "×";

  wrap.append(sprite, bubble, hideButton);
  shadow.append(style, wrap);

  let session = null;
  let profile = null;
  let settings = null;
  let stage = 0;
  let species = null;
  let drifted = false;
  let leftTheTab = false;
  // `reacting` covers the whole hover response; `reaction` is only the
  // animation part of it, which stays null during a focus session.
  let reacting = false;
  let reaction = null;
  let lastReaction = null;
  let dragging = false;
  let origin = null;
  let driftTimer = null;
  let celebrateTimer = null;
  let reactTimer = null;
  let ambientTimer = null;
  let mounted = false;

  const focusing = () => session?.phase === PHASE.FOCUS;
  const viewport = () => ({
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const scale = () => petScale(settings?.petSize);
  const sizePx = () => FRAME_PX * scale();

  // --- placement -------------------------------------------------------------

  function applyPosition() {
    const size = sizePx();
    const position =
      clampPosition(
        settings?.petPosition ?? DEFAULT_POSITION,
        viewport(),
        size,
      ) ?? DEFAULT_POSITION;
    // Inline, and on the host rather than in the page's stylesheet, so no page
    // CSS can reposition or reveal it. The custom properties ride along here
    // because writing cssText would otherwise clear them.
    host.style.cssText = `
      position: fixed;
      right: ${position.right}px;
      bottom: ${position.bottom}px;
      width: ${size}px;
      height: ${size}px;
      z-index: 2147483647;
      pointer-events: none;
      --sheet: url("${sheetUrl(species)}");
      --size: ${size}px;
      --sheet-w: ${SHEET_W * scale()}px;
      --sheet-h: ${SHEET_H * scale()}px;
    `;
  }

  function mount() {
    if (mounted) return;
    applyPosition();
    // documentElement, not body — some pages replace their body wholesale.
    document.documentElement.append(host);
    mounted = true;
  }

  function unmount() {
    if (!mounted) return;
    host.remove();
    mounted = false;
  }

  // --- what the pet is doing -------------------------------------------------

  /** Which animation the current state calls for; null means don't show at all. */
  function stateFor() {
    if (settings?.petHidden) return null;
    // Focus outranks a hover: mid-session the pet keeps studying no matter what
    // you do to it, and only the speech bubble answers.
    if (session?.phase === PHASE.FOCUS) return drifted ? "sad" : "study";
    // Otherwise a hover reaction plays over the top of whatever else is on.
    if (reaction) return reaction;
    if (!session) return "idle";
    if (session.phase === PHASE.BREAK) return "idle";

    // Celebrate only in the moments right after finishing — the outcome sticks
    // around in storage until dismissed, and a pet that party-hops onto every
    // page you open an hour later is a bug, not a feature.
    const finishedAt = session.lastOutcome?.finishedAt ?? 0;
    if (Date.now() - finishedAt < CELEBRATE_MS) return "celebrate";

    // Skipped a day: it dozes off where you can see it. Gentle guilt, and only
    // for someone who has studied before — never a greeting for a new user
    // (DESIGN.md sec.5: Tamagotchi, not a nag).
    if (profile && isNeglected(profile)) return "sleep";
    return "idle";
  }

  function render() {
    const state = stateFor();
    clearTimeout(celebrateTimer);

    if (!state) {
      unmount();
      return;
    }

    mount();
    sprite.style.backgroundPositionY = `-${rowFor(stage, state) * FRAME_PX * scale()}px`;
    sprite.style.animationDuration = SPEED[state];
    sprite.classList.add("is-visible");

    if (state === "celebrate") {
      const elapsed = Date.now() - (session.lastOutcome?.finishedAt ?? 0);
      celebrateTimer = setTimeout(render, Math.max(0, CELEBRATE_MS - elapsed));
    }
  }

  // --- saying hello ----------------------------------------------------------

  function react() {
    if (dragging) return;
    // Let a reaction finish rather than restarting it on every re-entry.
    if (reacting) return;

    const studying = focusing();
    reacting = true;
    // Null mid-session: the pet answers without looking up from its book.
    reaction = pickReaction({ focusing: studying }, lastReaction);
    if (reaction) lastReaction = reaction;

    bubble.textContent = pickLine(reaction, {
      focusing: studying,
      neglected: Boolean(profile && isNeglected(profile)),
    });
    positionBubble();
    bubble.classList.add("is-visible");
    render();

    clearTimeout(reactTimer);
    reactTimer = setTimeout(() => {
      reacting = false;
      reaction = null;
      bubble.classList.remove("is-visible");
      render();
    }, REACT_MS);
  }

  /**
   * Centre the bubble over the pet, unless that would push it off-screen — the
   * pet defaults to a corner and can be dragged to either edge.
   */
  function positionBubble() {
    const rect = host.getBoundingClientRect();
    const centre = rect.left + rect.width / 2;
    const half = BUBBLE_MAX_PX / 2;

    bubble.classList.remove("align-left", "align-right");
    if (centre - half < 8) {
      bubble.classList.add("align-left");
    } else if (centre + half > window.innerWidth - 8) {
      bubble.classList.add("align-right");
    }
  }

  sprite.addEventListener("pointerenter", react);

  /**
   * Every so often the pet does something on its own — a stretch, a look
   * around, a sip. Silent: an unprompted speech bubble on a page you're reading
   * would be an interruption, but a small movement in the corner is company.
   *
   * Only while it's genuinely idle. Never mid-session (it's working), never
   * while it's dozing or celebrating, and never over a hover you started.
   */
  function ambient() {
    if (!reacting && !dragging && stateFor() === "idle") {
      reacting = true;
      reaction = pickReaction({ focusing: false }, lastReaction);
      lastReaction = reaction;
      render();

      clearTimeout(reactTimer);
      reactTimer = setTimeout(() => {
        reacting = false;
        reaction = null;
        render();
      }, REACT_MS);
    }
    scheduleAmbient();
  }

  function scheduleAmbient() {
    clearTimeout(ambientTimer);
    const spread = AMBIENT_MAX_MS - AMBIENT_MIN_MS;
    ambientTimer = setTimeout(ambient, AMBIENT_MIN_MS + Math.random() * spread);
  }

  // --- dragging --------------------------------------------------------------

  sprite.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const rect = host.getBoundingClientRect();
    origin = {
      x: event.clientX,
      y: event.clientY,
      right: window.innerWidth - rect.right,
      bottom: window.innerHeight - rect.bottom,
      moved: false,
    };
    sprite.setPointerCapture(event.pointerId);
  });

  sprite.addEventListener("pointermove", (event) => {
    if (!origin) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;

    // Below the threshold it's still a click, not a drag.
    if (!origin.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    origin.moved = true;
    dragging = true;
    sprite.classList.add("is-dragging");

    // Offsets are measured from the bottom-right corner, so moving right or
    // down makes them smaller.
    const next = clampPosition(
      { right: origin.right - dx, bottom: origin.bottom - dy },
      viewport(),
      sizePx(),
    );
    host.style.right = `${next.right}px`;
    host.style.bottom = `${next.bottom}px`;
  });

  async function endDrag(event) {
    if (!origin) return;
    const { moved } = origin;
    origin = null;
    sprite.classList.remove("is-dragging");
    if (
      event.pointerId != null &&
      sprite.hasPointerCapture?.(event.pointerId)
    ) {
      sprite.releasePointerCapture(event.pointerId);
    }
    if (!moved) {
      dragging = false;
      return;
    }

    // Persist once, on release — not on every move event.
    const rect = host.getBoundingClientRect();
    settings = await updateSettings({
      petPosition: {
        right: Math.round(window.innerWidth - rect.right),
        bottom: Math.round(window.innerHeight - rect.bottom),
      },
    });
    // Clear on the next tick so the release isn't read as a fresh hover.
    setTimeout(() => {
      dragging = false;
    }, 0);
  }

  sprite.addEventListener("pointerup", endDrag);
  sprite.addEventListener("pointercancel", endDrag);

  // A window can shrink while the pet sits in a corner it no longer fits.
  window.addEventListener("resize", () => {
    if (mounted) applyPosition();
  });

  // --- hiding ----------------------------------------------------------------

  hideButton.addEventListener("click", async () => {
    settings = await updateSettings({ petHidden: true });
    render();
  });

  // --- reacting to everything else ------------------------------------------

  // Drifting off mid-session: the pet notices when you come back and looks
  // hurt for a moment. Soft guilt only — nothing is blocked (DESIGN.md sec.9).
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      leftTheTab = true;
      return;
    }
    if (leftTheTab && focusing()) {
      drifted = true;
      render();
      clearTimeout(driftTimer);
      driftTimer = setTimeout(() => {
        drifted = false;
        render();
      }, SAD_MS);
    }
    leftTheTab = false;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (
      !changes[SESSION_KEY] &&
      !changes[PROFILE_KEY] &&
      !changes[SETTINGS_KEY]
    )
      return;

    // Growing up mid-celebration is the point — swap the sprite immediately.
    if (changes[PROFILE_KEY]) {
      profile = changes[PROFILE_KEY].newValue ?? profile;
      stage = profile?.stage ?? stage;
      // A new creature means a different sheet, which rides on the host.
      if (profile?.species !== species) {
        species = profile?.species ?? species;
        applyPosition();
      }
    }
    if (changes[SETTINGS_KEY]) {
      settings = { ...settings, ...changes[SETTINGS_KEY].newValue };
      applyPosition();
    }
    if (changes[SESSION_KEY]) {
      session = changes[SESSION_KEY].newValue;
      // A fresh session means a clean slate; don't carry a sulk into it.
      drifted = false;
      clearTimeout(driftTimer);
    }
    render();
  });

  [session, profile, settings] = await Promise.all([
    getSession(),
    getProfile(),
    getSettings(),
  ]);
  stage = profile.stage;
  species = profile.species;
  render();
  scheduleAmbient();
})();
