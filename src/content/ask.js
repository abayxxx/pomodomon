// "Ask your buddy what this means" — the answer box.
//
// A reader hits a sentence they don't follow, and the pet explains it without
// them leaving the paragraph. Everything decided here is decided in service of
// two rules this file shares with pet.js:
//
//   1. It must not get in the page's way. Nothing appears until a selection has
//      settled, nothing appears while you're typing, and everything closes on
//      Escape, on a click outside, and on scrolling the sentence out of view.
//   2. It never blocks or nags. The daily cap is the only place money is ever
//      mentioned, and it is one quiet line, never a modal.
//
// It is deliberately a leaf. pet.js and the service worker do not import from
// here, so if the service behind it is slow, broken, or gone in two years, the
// timer, the blocking and the pet are all completely unaffected.

(async () => {
  if (window.top !== window) return;
  if (document.getElementById("pomodomon-ask")) return;

  const url = (path) => chrome.runtime.getURL(path);
  const { SETTINGS_KEY, getSettings, sanitiseSettings } = await import(url("src/common/settings.js"));
  const { PROFILE_KEY, displayName, getProfile } = await import(
    url("src/common/progress.js")
  );
  const { FRAME_PX, FRAMES, SHEET_H, SHEET_W, rowFor, sheetUrl } = await import(
    url("src/common/sprite.js")
  );
  const { PIXEL_STACK, ensurePixelFont } = await import(url("src/common/pixel-font.js"));
  const {
    CAPS,
    MIN_LENGTH,
    MODES,
    ask,
    inferMode,
    messageFor,
    sentenceBounds,
  } = await import(url("src/common/ask.js"));

  const { languageOptions, targetLanguage, translate } = await import(
    url("src/common/translate.js")
  );

  // Long enough that highlight-and-copy never summons anything.
  const SETTLE_MS = 350;
  // How fast the answer types itself out.
  const TYPE_MS = 16;
  const BOX_W = 412;
  const PORTRAIT_PX = 56;
  const EDGE = 16;

  const MODE_LABEL = { define: "Define", explain: "Explain", simplify: "Simplify" };
  const MODE_VERB = { define: "defining", explain: "explaining", simplify: "simplifying" };

  await ensurePixelFont(document);

  let settings = await getSettings();
  let profile = await getProfile();

  // --- the surfaces ---------------------------------------------------------

  const host = document.createElement("div");
  host.id = "pomodomon-ask";
  // Inline and on the host, so no page stylesheet can move or reveal it.
  host.style.cssText =
    "position:fixed;inset:0;z-index:2147483646;pointer-events:none;";
  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .languages { display: flex; align-items: center; gap: 8px; padding: 10px 12px 0; }
    .languages select, .foot button {
      background: #fffdf4; border: 2px solid #1b241e; border-radius: 0;
      color: #1b241e; padding: 4px; cursor: pointer;
    }
    .languages select { min-width: 0; flex: 1; font: 13px system-ui, sans-serif; }
    .foot button { margin-left: auto; font: 10px/1.4 ${PIXEL_STACK}; padding: 4px 8px; }
    .foot button:hover { color: #fffdf4; background: #2f8a69; }
    .box.translation { max-height: calc(100vh - 32px); overflow: auto; overscroll-behavior: contain; }
    .translation .answer {
      font: 15px/1.5 system-ui, sans-serif; min-height: 3em;
      white-space: pre-wrap; overflow-wrap: anywhere; user-select: text;
      max-height: 35vh; overflow: auto;
    }
    .translation .quote { overflow-wrap: anywhere; }
    .translation .adv { display: none; }

    /* The frame both surfaces share. Square corners, a double border drawn as
       stacked box-shadow rings, and a hard offset shadow with no blur — blur is
       the tell that gives a modern UI away. */
    .px {
      position: absolute;
      border-radius: 0;
      background: #fffdf4;
      border: 3px solid #1b241e;
      box-shadow:
        0 0 0 3px #fffdf4,
        0 0 0 6px #1b241e,
        6px 6px 0 6px rgb(27 36 30 / 26%);
      pointer-events: auto;
      color: #1b241e;
      font-family: ${PIXEL_STACK};
    }

    .chip { display: none; align-items: stretch; }
    .chip.is-open { display: flex; }
    .chip button {
      border: 0;
      background: transparent;
      color: inherit;
      font: 10px/1 ${PIXEL_STACK};
      letter-spacing: 0.06em;
      text-transform: uppercase;
      padding: 8px 11px;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .chip button:hover { background: #2f8a69; color: #fffdf4; }
    .chip button:focus-visible { outline: 2px solid #2f8a69; outline-offset: -2px; }
    .chip .more { border-left: 3px solid #1b241e; padding: 8px 9px; }

    /* The gap clears the chip’s own 6px outer ring. */
    .menu { display: none; flex-direction: column; min-width: 176px; top: calc(100% + 9px); left: 0; }
    .menu.is-open { display: flex; }
    .menu.above { top: auto; bottom: calc(100% + 9px); }
    .menu button { width: 100%; justify-content: flex-start; }
    .menu button + button { border-top: 3px solid #1b241e; }
    .menu .cap { margin-left: auto; font-size: 8px; color: #6d7e73; }
    .menu button:hover .cap { color: #fffdf4; }

    .box { display: none; width: ${BOX_W}px; max-width: calc(100vw - 32px); }
    .box.is-open { display: block; }

    .head {
      display: flex;
      align-items: center;
      gap: 9px;
      background: #2f8a69;
      color: #fffdf4;
      padding: 7px 9px;
      border-bottom: 3px solid #1b241e;
    }
    .name { margin: 0; font-size: 11px; letter-spacing: 0.09em; text-transform: uppercase; }
    .verb { margin: 0; font-size: 8.5px; letter-spacing: 0.09em; text-transform: uppercase; opacity: 0.78; }
    .close {
      margin-left: auto;
      border: 0;
      background: transparent;
      color: inherit;
      font: 12px/1 ${PIXEL_STACK};
      padding: 3px 5px;
      cursor: pointer;
    }
    .close:hover { background: #1b241e; }
    .close:focus-visible { outline: 2px solid #fffdf4; outline-offset: -2px; }

    .main { display: flex; gap: 11px; padding: 12px 12px 9px; align-items: flex-start; }
    .portrait {
      width: ${PORTRAIT_PX}px;
      height: ${PORTRAIT_PX}px;
      flex: 0 0 auto;
      background-repeat: no-repeat;
      background-size: var(--sheet-w) var(--sheet-h);
      image-rendering: pixelated;
      border: 3px solid #1b241e;
      background-color: #2f8a69;
    }
    .portrait.is-playing { animation: pomodomon-ask-play 0.95s steps(${FRAMES}) infinite; }
    @keyframes pomodomon-ask-play {
      from { background-position-x: 0; }
      to { background-position-x: calc(-1 * var(--sheet-w)); }
    }

    .text { flex: 1; min-width: 0; }
    .quote {
      margin: 0 0 8px;
      font-size: 8px;
      line-height: 1.7;
      letter-spacing: 0.04em;
      color: #6d7e73;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    /* 12px/1.9, exactly as src/options/options.css sets it: every Silkscreen
       glyph is a capital, so it needs the leading to survive several lines. */
    .answer { margin: 0; font-size: 12px; line-height: 1.9; letter-spacing: 0.01em; min-height: 5.7em; }
    .caret { display: inline-block; width: 0.55em; height: 1em; background: #1b241e; vertical-align: -0.12em; }

    .foot {
      display: flex;
      align-items: center;
      gap: 10px;
      border-top: 3px solid #1b241e;
      padding: 6px 10px;
      font-size: 8.5px;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: #6d7e73;
    }
    .adv { margin-left: auto; color: #1b241e; font-size: 10px; opacity: 0; }
    .adv.is-on { opacity: 1; }

    @media (prefers-reduced-motion: no-preference) {
      .box.is-open { animation: pomodomon-ask-pop 0.18s steps(3) both; }
      @keyframes pomodomon-ask-pop {
        from { opacity: 0; transform: translateY(6px); }
        to { opacity: 1; transform: none; }
      }
      .caret { animation: pomodomon-ask-blink 0.7s steps(1) infinite; }
      @keyframes pomodomon-ask-blink { 0%,50% { opacity: 1; } 50.01%,100% { opacity: 0; } }
    }
  `;

  const chip = document.createElement("div");
  chip.className = "px chip";
  chip.setAttribute("role", "group");
  chip.setAttribute("aria-label", "Reading tools");

  const askNotice = "Send the selection, page title and host to the AI service";
  const chipGo = document.createElement("button");
  chipGo.type = "button";
  const chipLabel = document.createElement("span");
  chipGo.append(chipLabel);

  const chipMore = document.createElement("button");
  chipMore.type = "button";
  chipMore.className = "more";
  chipMore.textContent = "▼";
  chipMore.setAttribute("aria-label", "Ask something else");
  chipMore.setAttribute("aria-expanded", "false");

  const menu = document.createElement("div");
  menu.className = "px menu";
  menu.setAttribute("role", "menu");
  for (const mode of MODES) {
    const item = document.createElement("button");
    item.type = "button";
    item.title = askNotice;
    item.setAttribute("role", "menuitem");
    item.append(document.createTextNode(MODE_LABEL[mode]));
    const cap = document.createElement("span");
    cap.className = "cap";
    cap.textContent = String(CAPS[mode]);
    item.append(cap);
    item.addEventListener("click", (event) => {
      event.stopPropagation();
      closeMenu();
      run(mode);
    });
    menu.append(item);
  }

  // Translation is a local menu action, never a mode sent to the Ask relay.
  const translateItem = document.createElement("button");
  translateItem.type = "button";
  translateItem.setAttribute("role", "menuitem");
  translateItem.textContent = "Translate";
  menu.append(translateItem);
  chip.append(chipGo, chipMore, menu);

  const box = document.createElement("div");
  box.className = "px box";
  // A dialog, but never a modal one: it must not trap focus on someone else's
  // page. The bubble in pet.js is aria-hidden decoration; this is the opposite,
  // content the user explicitly asked for, so it gets announced.
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "false");
  box.setAttribute("aria-label", "Your buddy's answer");
  box.tabIndex = -1;
  // Built node by node rather than with innerHTML: a page that enables Trusted
  // Types makes every innerHTML assignment throw, and this script runs on sites
  // that do. pet.js builds its DOM the same way.
  const el = (tag, className, props = {}) =>
    Object.assign(document.createElement(tag), { className, ...props });

  const head = el("div", "head");
  const nameEl = el("p", "name");
  const verbEl = el("p", "verb");
  const closeEl = el("button", "close", { type: "button", textContent: "X" });
  closeEl.setAttribute("aria-label", "Close");
  head.append(nameEl, verbEl, closeEl);

  const portrait = el("div", "portrait");
  portrait.setAttribute("role", "img");
  portrait.setAttribute("aria-hidden", "true");

  const quote = el("p", "quote");
  const answer = el("p", "answer");
  answer.setAttribute("aria-live", "polite");

  const textCol = el("div", "text");
  textCol.append(quote, answer);

  const main = el("div", "main");
  main.append(portrait, textCol);

  const quota = el("span", "quota");
  quota.setAttribute("role", "status");
  const adv = el("span", "adv", { textContent: "▼" });
  const foot = el("div", "foot");
  const copy = el("button", "copy", { type: "button", textContent: "Copy", hidden: true });
  const retry = el("button", "retry", { type: "button", textContent: "Retry", hidden: true });
  foot.append(quota, adv, copy, retry);

  const languages = el("div", "languages", { hidden: true });
  const from = el("select", "from");
  const to = el("select", "to");
  from.setAttribute("aria-label", "Original language");
  to.setAttribute("aria-label", "Translate into");
  languages.append(from, document.createTextNode("→"), to);
  box.append(head, languages, main, foot);

  const els = {
    name: nameEl,
    verb: verbEl,
    close: closeEl,
    portrait,
    quote,
    answer,
    quota,
    adv,
  };

  shadow.append(style, chip, box);

  // --- state ----------------------------------------------------------------

  let selectedText = "";
  let anchor = null;
  let settleTimer = null;
  let typeTimer = null;
  let requestId = 0;
  let mode = "explain";
  let mounted = false;
  let translation = null;
  let languageHint = "";

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /**
   * The question goes through the service worker, not straight out of here.
   *
   * Under MV3 a cross-origin fetch from a content script carries the *page's*
   * origin and obeys that page's CSP — a documentation site with a strict
   * `connect-src` would break the feature with no error anyone would see. The
   * worker has no such constraint. See src/background/ask-relay.js.
   */
  const transport = (request) =>
    chrome.runtime.sendMessage({ type: "ASK", ...request });

  function mount() {
    if (mounted) return;
    document.documentElement.append(host);
    mounted = true;
  }

  function unmount() {
    clearTimeout(settleTimer);
    closeBox();
    hideChip();
    if (mounted) host.remove();
    mounted = false;
  }

  // --- placement ------------------------------------------------------------

  /**
   * Below the selection by default, flipping above only when there is no room.
   * It must never cover the sentence being explained — being able to re-read
   * the original while reading the answer is the entire point.
   */
  function place(element, rect, gap) {
    const { innerWidth: vw, innerHeight: vh } = window;
    const w = element.offsetWidth;
    const h = element.offsetHeight;
    const left = Math.min(Math.max(rect.left, EDGE), Math.max(EDGE, vw - w - EDGE));
    let top = rect.bottom + gap;
    if (top + h > vh - EDGE) top = Math.max(EDGE, rect.top - h - gap);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  }

  // --- the chip -------------------------------------------------------------

  function closeMenu() {
    menu.classList.remove("is-open");
    chipMore.setAttribute("aria-expanded", "false");
  }

  function hideChip() {
    chip.classList.remove("is-open");
    closeMenu();
  }

  function showChip(rect, text) {
    selectedText = text;
    anchor = rect;
    const canAsk = text.length >= MIN_LENGTH;
    mode = canAsk ? inferMode(text) : "translate";
    chipMore.hidden = !canAsk;
    translateItem.hidden = !settings.translateEnabled;
    chipGo.title = canAsk ? askNotice : "Translate on this device";
    chipLabel.textContent = canAsk ? MODE_LABEL[mode] : "Translate";
    closeMenu();
    mount();
    chip.classList.add("is-open");
    place(chip, rect, 10);
  }

  chip.addEventListener("mousedown", (event) => event.preventDefault());
  chipGo.addEventListener("click", () => mode === "translate" ? startTranslation() : run(mode));
  translateItem.addEventListener("click", startTranslation);

  function startTranslation() {
    if (!settings.translateEnabled || !selectedText || !anchor) return;
    if (!from.length) {
      from.add(new Option("Detect language", ""));
      for (const [code, label] of languageOptions()) {
        from.add(new Option(label, code));
        to.add(new Option(label, code));
      }
    }
    from.value = "";
    to.value = targetLanguage(settings.translationTarget, chrome.i18n.getUILanguage());
    run("translate");
  }

  chipMore.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = menu.classList.toggle("is-open");
    chipMore.setAttribute("aria-expanded", String(open));
    if (open) {
      const rect = chip.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom;
      menu.classList.toggle("above", below < menu.offsetHeight + EDGE + 9 && rect.top > below);
      menu.style.left = `${Math.min(0, window.innerWidth - EDGE - menu.offsetWidth - rect.left - chip.clientLeft)}px`;
    }
  });

  // --- the box --------------------------------------------------------------

  function paintPortrait(state) {
    const scale = PORTRAIT_PX / FRAME_PX;
    els.portrait.style.backgroundImage = `url("${sheetUrl(profile.species)}")`;
    els.portrait.style.setProperty("--sheet-w", `${SHEET_W * scale}px`);
    els.portrait.style.setProperty("--sheet-h", `${SHEET_H * scale}px`);
    els.portrait.style.backgroundPositionY = `-${rowFor(profile.stage, state) * FRAME_PX * scale}px`;
  }

  /**
   * Type the answer out. Genre-correct, and it usefully hides the round trip —
   * text that is already arriving reads as responsive in a way a spinner never
   * does. The finished string is set in one go for anyone who would rather not
   * watch it, and the live region announces a sentence rather than a stutter.
   */
  function type(text, done) {
    clearInterval(typeTimer);
    if (reduced) {
      els.answer.textContent = text;
      done?.();
      return;
    }
    const caret = document.createElement("span");
    caret.className = "caret";
    let i = 0;
    els.answer.replaceChildren(caret);
    typeTimer = setInterval(() => {
      i += 1;
      els.answer.replaceChildren(document.createTextNode(text.slice(0, i)));
      if (i < text.length) {
        els.answer.append(caret);
      } else {
        clearInterval(typeTimer);
        typeTimer = null;
        done?.();
      }
    }, TYPE_MS);
  }

  function closeBox() {
    translation?.abort();
    translation = null;
    clearInterval(typeTimer);
    typeTimer = null;
    requestId += 1; // any reply still in flight is now stale
    box.classList.remove("is-open");
    els.portrait.classList.remove("is-playing");
    els.adv.classList.remove("is-on");
  }

  async function showTranslation(text, rect, id) {
    translation = new AbortController();
    const result = await translate({
      text,
      source: from.value,
      target: to.value,
      hint: languageHint,
      preparedPairs: settings.preparedPairs,
      signal: translation.signal,
      progress(message) {
        if (id === requestId) els.quota.textContent = message;
      },
      onSource(code) {
        if (id === requestId) from.value = code;
      },
    });
    if (!result || id !== requestId) return;
    els.portrait.classList.remove("is-playing");
    paintPortrait(result.error ? "idle" : "celebrate");
    els.answer.textContent = result.error || result.answer;
    els.answer.lang = result.error ? "en" : to.value;
    els.quota.textContent = result.error ? "Translation unavailable" : "On device";
    copy.hidden = Boolean(result.error);
    retry.hidden = !result.retry;
    place(box, rect, 12);
  }

  for (const control of [from, to, retry]) {
    control.addEventListener(control === retry ? "click" : "change", () => run("translate"));
  }
  copy.addEventListener("click", async () => {
    const id = requestId;
    try {
      await navigator.clipboard.writeText(els.answer.textContent);
      if (id === requestId) copy.textContent = "Copied!";
    } catch {
      if (id === requestId) els.quota.textContent = "Select the text to copy manually";
    }
  });

  async function run(chosen) {
    if (!selectedText || !anchor) return;
    const translating = chosen === "translate";
    if (translating && !settings.translateEnabled) return;
    clearTimeout(settleTimer);
    closeBox();
    mode = chosen;
    hideChip();

    const id = requestId;
    const text = selectedText;
    const rect = anchor;

    els.name.textContent = displayName(profile);
    box.classList.toggle("translation", translating);
    languages.hidden = !translating;
    copy.hidden = retry.hidden = true;
    copy.textContent = "Copy";
    els.answer.dir = "auto";
    els.answer.lang = "en";
    els.verb.textContent = translating ? "Translation" : MODE_VERB[mode];
    els.quota.textContent = translating ? "Preparing…" : "thinking";
    els.adv.classList.remove("is-on");
    els.quote.textContent = `"${text.slice(0, 120)}${text.length > 120 ? "…" : ""}"`;

    // Open before the answer exists. That single choice is most of why this
    // feels fast even when the round trip isn't.
    mount();
    box.classList.add("is-open");
    paintPortrait("think");
    els.portrait.classList.add("is-playing");
    els.answer.replaceChildren(
      Object.assign(document.createElement("span"), { className: "caret" }),
    );
    place(box, rect, 12);

    if (translating) {
      if (!shadow.activeElement || !languages.contains(shadow.activeElement)) {
        box.focus({ preventScroll: true });
      }
      return showTranslation(text, rect, id);
    }

    const result = await ask({
      text,
      mode,
      transport,
      title: document.title,
      host: location.host,
    });
    if (id !== requestId) return; // dismissed, or superseded by another question

    els.portrait.classList.remove("is-playing");
    paintPortrait(result.status === "ok" ? "celebrate" : "idle");
    // "3 left today" reads better than a bare number, and an unknown count says
    // nothing rather than guessing.
    els.quota.textContent =
      typeof result.remaining === "number" ? `${result.remaining} left today` : "";
    type(messageFor(result), () => {
      els.adv.classList.add("is-on");
      place(box, rect, 12);
    });
    place(box, rect, 12);
    box.focus({ preventScroll: true });
  }

  els.close.addEventListener("click", closeBox);
  els.adv.addEventListener("click", closeBox);

  // --- what counts as asking ------------------------------------------------

  /** A selection inside something being written is editing, not reading. */
  function isEditable(node) {
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    return element?.isContentEditable || Boolean(element?.closest?.("input, textarea, select"));
  }

  function ours(node) {
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    return Boolean(element?.closest?.("#pomodomon-ask, #pomodomon-root"));
  }

  document.addEventListener("selectionchange", () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed) return hideChip();
      const text = selection.toString().trim();
      if (!text || (!settings.translateEnabled && text.length < MIN_LENGTH)) return hideChip();
      if ([selection.anchorNode, selection.focusNode].some(node => isEditable(node) || ours(node))) {
        return hideChip();
      }
      const node = selection.anchorNode;
      const element = node.nodeType === 1 ? node : node.parentElement;
      languageHint = element?.closest("[lang]")?.lang || "";

      if (box.classList.contains("is-open")) closeBox();
      showChip(selection.getRangeAt(0).getBoundingClientRect(), text);
    }, SETTLE_MS);
  });

  /**
   * Alt-click a sentence and skip the dragging entirely.
   *
   * A plain click can't be used — it would break every link, button and form on
   * the page — but "click the sentence you don't understand" is the gesture
   * people actually reach for, so it gets a modifier.
   *
   * The text is gathered from the whole block rather than one text node.
   * Technical documentation is full of inline <code>, and a sentence split
   * across three nodes is still one sentence.
   */
  const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, td, dd, dt, blockquote, figcaption";

  function caretAt(x, y) {
    if (document.caretPositionFromPoint) {
      const position = document.caretPositionFromPoint(x, y);
      return position ? { node: position.offsetNode, offset: position.offset } : null;
    }
    if (document.caretRangeFromPoint) {
      const range = document.caretRangeFromPoint(x, y);
      return range ? { node: range.startContainer, offset: range.startOffset } : null;
    }
    return null;
  }

  function sentenceRangeAt(x, y) {
    const caret = caretAt(x, y);
    if (!caret || caret.node?.nodeType !== 3) return null;
    const block = caret.node.parentElement?.closest(BLOCKS);
    if (!block) return null;

    // Flatten the block to one string, remembering where each text node landed
    // so the offsets can be mapped back afterwards.
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const parts = [];
    let full = "";
    let hit = -1;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node === caret.node) hit = full.length + caret.offset;
      parts.push({ node, at: full.length });
      full += node.textContent;
    }
    if (hit < 0 || !parts.length) return null;

    const { start, end } = sentenceBounds(full, hit);
    if (end <= start) return null;

    const locate = (index) => {
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        if (index >= parts[i].at) {
          return {
            node: parts[i].node,
            offset: Math.min(index - parts[i].at, parts[i].node.textContent.length),
          };
        }
      }
      return { node: parts[0].node, offset: 0 };
    };

    const from = locate(start);
    const to = locate(end);
    const range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    return range;
  }

  document.addEventListener("click", (event) => {
    if (!event.altKey || event.button !== 0) return;
    if (ours(event.target) || isEditable(event.target)) return;
    const range = sentenceRangeAt(event.clientX, event.clientY);
    if (!range) return;
    const text = range.toString().trim();
    if (text.length < MIN_LENGTH) return;

    // Only now: a modified click that found nothing should behave normally.
    event.preventDefault();
    const selection = document.getSelection();
    // selectionchange opens the same menu as dragging. Only a menu action sends text.
    selection.removeAllRanges();
    selection.addRange(range);
  });

  // --- getting out of the way -----------------------------------------------

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!box.classList.contains("is-open") && !chip.classList.contains("is-open")) return;
    closeBox();
    hideChip();
  });

  document.addEventListener("mousedown", (event) => {
    if (ours(event.target)) return;
    clearTimeout(settleTimer);
    closeBox();
    hideChip();
  });

  // An answer floating beside unrelated text is worse than no answer, so it
  // follows its sentence and leaves when the sentence does.
  window.addEventListener(
    "scroll",
    () => {
      hideChip();
      if (!box.classList.contains("is-open") || !anchor) return;
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed) return;
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        closeBox();
        return;
      }
      anchor = rect;
      place(box, rect, 12);
    },
    true,
  );

  window.addEventListener("resize", () => {
    if (box.classList.contains("is-open") && anchor) place(box, anchor, 12);
  });

  // --- staying current ------------------------------------------------------

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[PROFILE_KEY]) profile = changes[PROFILE_KEY].newValue ?? profile;
    if (changes[SETTINGS_KEY]) {
      const { oldValue, newValue } = changes[SETTINGS_KEY];
      settings = sanitiseSettings(newValue);
      if (["translateEnabled", "translationTarget", "translationSource"].some(key => oldValue?.[key] !== newValue?.[key])) {
        unmount();
      }
    }
  });
})();
