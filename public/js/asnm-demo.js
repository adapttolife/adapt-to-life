// public/js/asnm-demo.js: the directory window on /adaptive-sports-near-me.
// Zero network requests: it runs on the examples and state totals the build
// baked into the page.
//
// Two modes, held in demo.dataset.tour:
//   "on"    a 14 second tour plays inside the window (search Wisconsin, pick
//           water skiing, open AMP Adaptive Sports), using the real controls
//   "live"  the visitor is driving
// Any click, tap, key press, focus or typing inside the window ends the tour
// at once and leaves everything exactly as it was on screen.
const demo = document.querySelector("#try");

if (demo) {
  const $ = (s, root = demo) => root.querySelector(s);
  const $$ = (s, root = demo) => [...root.querySelectorAll(s)];

  const form = $("#asnm-demo-filters");
  const query = form.elements.q;
  const win = $("[data-win]");
  const view = $("[data-view]");
  const page = $("[data-page]");
  const hero = $("[data-hero]");
  const heroTitle = $("[data-hero-title]");
  const heroFigs = $$("[data-hero-fig]");
  const wf = $("[data-wf]");
  const wfRow = $("[data-wf-row]");
  const sportsBox = $("[data-sports]");
  const rail = $("[data-rail]");
  const rowsList = $("[data-rows]");
  const resHead = $(".asnm-res__head");
  const resTitle = $("[data-res-title]");
  const chip = $("[data-res-chip]");
  const note = $("[data-res-note]");
  const status = $(".asnm-res__status");
  const more = $("[data-demo-more]");
  const reset = $("[data-demo-reset]");
  const cursor = $("[data-cursor]");
  const toggle = $("[data-tour-toggle]");

  const { states: STATES, sports: SPORTS } = JSON.parse(
    $("[data-demo-config]").textContent,
  );
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const coarse = matchMedia("(pointer: coarse)");
  const canHover = matchMedia("(hover: hover) and (pointer: fine)");
  const BATCH = 6;
  let limit = BATCH;

  const words = (value) =>
    value
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? [];

  const cards = $$("[data-demo-sample]").map((item) => ({
    id: item.dataset.demoSample,
    item,
    btn: $("[data-row-toggle]", item),
    panel: $("[data-row-panel]", item),
    plate: $("[data-row-plate]", item),
    sports: item.dataset.sports.split(" ").filter(Boolean),
    state: item.dataset.state,
    city: words(item.dataset.city).join(" "),
    places: words(item.dataset.places),
    tokens: words(item.dataset.search),
  }));
  const tiles = new Map(
    $$("[data-sport-tile]").map((label) => [
      label.dataset.sportTile,
      { label, plate: $(".asnm-st__plate", label) },
    ]),
  );

  /* ---------- Filtering ---------- */

  const termHit = (card, term) =>
    card.tokens.some((token) =>
      term.length <= 2 ? token === term : token.startsWith(term),
    );

  /** The state a search points at: "Chicago, IL", "Wisconsin", or a city an example sits in. */
  function stateOf(terms, raw) {
    if (!terms.length) return "";
    const last = terms[terms.length - 1].toUpperCase();
    if (
      last.length === 2 &&
      STATES[last] &&
      (terms.length > 1 || /^[A-Z]{2}$/.test(raw))
    )
      return last;
    const joined = terms.join(" ");
    for (const [code, [name]] of Object.entries(STATES)) {
      const n = name.toLowerCase();
      if (joined === n || joined.endsWith(" " + n)) return code;
    }
    const hit = cards.find((c) => c.state && c.city === joined);
    return hit ? hit.state : "";
  }

  function setOpen(card, open) {
    card.btn.setAttribute("aria-expanded", String(open));
    card.item.classList.toggle("is-open", open);
    card.panel.inert = !open;
  }

  function paintPlate(card, key) {
    if (card.plate.dataset.key === key) return;
    card.plate.dataset.key = key;
    card.plate.style.setProperty("--t", SPORTS[key][1]);
    card.plate.style.setProperty("--d", SPORTS[key][2]);
    card.plate.firstElementChild.dataset.fig = key;
  }

  /** The hero takes the sport's colour, emblem and name, as the directory's home page does. */
  function showHero(key) {
    const [name, t, d] = key ? SPORTS[key] : ["sports", "#FF5C39", "#1A1A1A"];
    const figure = key || "basketball";
    for (const f of heroFigs)
      f.classList.toggle("is-on", f.dataset.fig === figure);
    hero.style.setProperty("--hb", t);
    hero.style.setProperty("--hb-fg", d);
    hero.classList.toggle("is-ink", d !== "#1A1A1A");
    const text = `Find your place in adaptive ${name.toLowerCase()}.`;
    if (heroTitle.textContent !== text) heroTitle.textContent = text;
  }

  let shownKey = "";
  let chipText = "";
  function replay(el) {
    el.classList.remove("is-in");
    void el.offsetWidth;
    el.classList.add("is-in");
  }

  /** Filter, then write every label from what is actually on screen. */
  function apply({ quiet = false } = {}) {
    const raw = query.value.trim().replace(/\s+/g, " ");
    const terms = words(raw);
    const sport = form.elements.sport.value;
    const sportName = sport ? SPORTS[sport][0] : "";
    const bySport = cards.filter((c) => !sport || c.sports.includes(sport));
    let list = bySport.filter((c) => terms.every((t) => termHit(c, t)));
    // Nothing near that place for this sport: show the sport elsewhere, and say so.
    const widened =
      !list.length && terms.length > 0 && Boolean(sport) && bySport.length > 0;
    if (widened) list = bySport;
    const shown = list.slice(0, limit);
    const on = new Set(shown);

    for (const card of cards) {
      card.item.hidden = !on.has(card);
      if (!on.has(card)) setOpen(card, false);
      paintPlate(
        card,
        sport && card.sports.includes(sport) ? sport : card.item.dataset.plate,
      );
    }
    shown.forEach((card, i) => card.item.style.setProperty("--i", i));

    const st = stateOf(terms, raw);
    const isPlace =
      Boolean(st) ||
      (terms.length > 0 &&
        terms.every((t) => cards.some((c) => c.places.includes(t))));
    let title;
    if (!terms.length) title = sportName || "Examples from the directory";
    else if (widened) title = sportName;
    else if (isPlace) title = `${sportName || "Examples"} near ${raw}`;
    else title = `${sportName || "Examples"} matching “${raw}”`;
    if (resTitle.textContent !== title) resTitle.textContent = title;

    // The state total belongs to the place searched, so it leaves when the list widens past it.
    const nextChip =
      st && !widened ? `${STATES[st][0]} · ${STATES[st][1]} programs in beta` : "";
    chip.hidden = !nextChip;
    if (nextChip !== chipText) {
      chipText = nextChip;
      chip.textContent = nextChip;
      if (nextChip) replay(chip);
    }

    let noteText = "";
    if (widened)
      noteText = `No ${sportName.toLowerCase()} examples near ${raw} in this preview. Showing ${sportName.toLowerCase()} elsewhere.`;
    else if (!list.length)
      noteText = /^\d{5}$/.test(raw)
        ? "ZIP search runs in the full directory. Here, try a city or a state, like Chicago or Wisconsin."
        : "No examples match that yet. Try a different city, state or sport.";
    note.hidden = !noteText;
    note.textContent = noteText;

    const line = list.length
      ? `Showing ${shown.length} of ${list.length} ${list.length === 1 ? "example" : "examples"}.`
      : "0 examples.";
    // The tour stays silent for screen readers: it is a picture of the page working.
    status.setAttribute("aria-live", quiet ? "off" : "polite");
    const say = [line, noteText, nextChip].filter(Boolean).join(" ");
    if (status.dataset.say !== say) {
      status.dataset.say = say;
      status.textContent = line;
    }

    more.hidden = list.length <= limit;
    reset.hidden = !raw && !sport;

    const key = shown.map((c) => c.id).join(",");
    if (key !== shownKey) {
      shownKey = key;
      replay(rowsList);
    }

    showHero(sport);
    window.asnmSetWorld?.(sport);
    return shown;
  }

  function filter() {
    limit = BATCH;
    return apply();
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    filter();
    $("#asnm-demo-results").focus({ preventScroll: true });
    view.scrollTo({
      top: Math.max(0, pageY($("[data-res]")) - 12),
      behavior: reduce.matches ? "auto" : "smooth",
    });
  });

  let debounce;
  query.addEventListener("input", (event) => {
    if (event.isComposing) return;
    clearTimeout(debounce);
    debounce = setTimeout(filter, 120);
  });
  query.addEventListener("compositionend", () => {
    clearTimeout(debounce);
    filter();
  });
  form.addEventListener("change", filter);

  more.addEventListener("click", () => {
    const firstNew = limit;
    limit += BATCH;
    apply()[firstNew]?.btn.focus();
  });
  reset.addEventListener("click", () => {
    form.reset();
    filter();
    query.focus();
  });

  for (const card of cards)
    card.btn.addEventListener("click", () =>
      setOpen(card, card.btn.getAttribute("aria-expanded") !== "true"),
    );

  // Hover or focus a tile and the hero previews that sport, as on the directory's home page.
  for (const [key, tile] of tiles) {
    if (!key) continue;
    const preview = () => {
      if (demo.dataset.tour === "live" && canHover.matches) showHero(key);
    };
    const restore = () => {
      if (demo.dataset.tour === "live") showHero(form.elements.sport.value);
    };
    tile.label.addEventListener("pointerenter", preview);
    tile.label.addEventListener("pointerleave", restore);
    tile.label.addEventListener("focusin", preview);
    tile.label.addEventListener("focusout", restore);
  }

  $("[data-win-search]").addEventListener("click", () => {
    view.scrollTo({ top: 0, behavior: reduce.matches ? "auto" : "smooth" });
    query.focus({ preventScroll: true });
  });

  const locate = $("[data-demo-locate]");
  locate.addEventListener("click", () => {
    const noteEl = $("#asnm-demo-locnote");
    noteEl.hidden = !noteEl.hidden;
    locate.setAttribute("aria-expanded", String(!noteEl.hidden));
  });

  /* ---------- The tour ---------- */

  const STOP = Symbol("stop");
  const MAX_LOOPS = 3;
  const KEYS = [95, 100, 85, 115, 90, 105, 95, 150, 110];
  const waits = new Set();
  let run = 0;
  let cam = 0;
  let pos = { x: 0, y: 0 };
  let loops = 0;
  let calm = false;
  let suspended = false;
  let engaged = false;
  let everPlayed = false;
  let inView = false;

  function sleep(ms) {
    const id = run;
    return new Promise((resolve, reject) => {
      const wait = { reject };
      wait.timer = setTimeout(() => {
        waits.delete(wait);
        if (id === run) resolve();
        else reject(STOP);
      }, ms);
      waits.add(wait);
    });
  }
  function cancel() {
    run++;
    for (const wait of waits) {
      clearTimeout(wait.timer);
      wait.reject(STOP);
    }
    waits.clear();
  }

  // Every position is measured from the live layout at the moment it is used.
  const pageY = (el) =>
    el.getBoundingClientRect().top - page.getBoundingClientRect().top;
  const maxCam = () => Math.max(0, page.offsetHeight - view.clientHeight);
  function pointOn(el, fx = 0.5, fy = 0.5) {
    const a = el.getBoundingClientRect();
    const b = win.getBoundingClientRect();
    return {
      x: a.left - b.left - win.clientLeft + a.width * fx,
      y: a.top - b.top - win.clientTop + a.height * fy,
    };
  }

  function place(p, ms) {
    pos = p;
    cursor.style.setProperty("--cur-ms", `${ms}ms`);
    cursor.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
  }
  const tapSkin = () => calm || coarse.matches;

  /** A mouse glides. A finger lifts and lands. */
  async function moveTo(el, ms, fx, fy) {
    const p = pointOn(el, fx, fy);
    if (tapSkin()) {
      cursor.classList.remove("is-on");
      await sleep(Math.min(140, ms / 3));
      place(p, 0);
      cursor.classList.add("is-on");
      await sleep(180);
      return;
    }
    place(p, ms);
    await sleep(ms);
  }

  /** Land exactly on the target as it is now, then press. */
  async function press(el, fx, fy) {
    place(pointOn(el, fx, fy), 80);
    cursor.classList.add("is-press");
    cursor.classList.remove("is-ripple");
    void cursor.offsetWidth;
    cursor.classList.add("is-ripple");
    el.classList.add("is-tour-press");
    await sleep(140);
    cursor.classList.remove("is-press");
    el.classList.remove("is-tour-press");
    if (tapSkin()) {
      // The finger lifts, so nothing sits on top of what just changed.
      await sleep(120);
      cursor.classList.remove("is-on");
    }
  }

  async function type(text) {
    if (calm) {
      query.value = text;
      return;
    }
    for (let i = 0; i < text.length; i++) {
      query.value = text.slice(0, i + 1);
      await sleep(KEYS[i % KEYS.length]);
    }
  }

  function setCam(y, ms) {
    cam = y;
    page.style.setProperty("--cam-ms", `${ms}ms`);
    page.style.setProperty("--cam", `${y}px`);
  }
  async function camTo(y, ms) {
    y = Math.round(Math.max(0, Math.min(maxCam(), y)));
    if (y === cam) return;
    if (calm) {
      page.classList.add("is-cut");
      await sleep(140);
      setCam(y, 0);
      page.classList.remove("is-cut");
      await sleep(160);
      return;
    }
    setCam(y, ms);
    await sleep(ms);
  }

  /** Tiles in the middle: a slice of the hero above them, the first results below.
      The slice ends on a clean line: the whole search row when there is room,
      otherwise just the "Use my location" line, so no control is cut in half. */
  function midCam() {
    const heroBottom = pageY(hero) + hero.offsetHeight;
    const room = view.clientHeight - sportsBox.offsetHeight - 190;
    const full = heroBottom - pageY(wfRow) + 14;
    const slim = heroBottom - pageY(locate) + 2;
    return heroBottom - (full <= room ? full : slim);
  }
  /** The tile row pinned under the top bar, so the results get the rest of the window. */
  const tilesCam = () => pageY(rail) - 2;
  /** Just far enough down that the whole of `el` is on screen. */
  const showCam = (el) =>
    Math.max(cam, pageY(el) + el.offsetHeight + 16 - view.clientHeight);
  /** The tile row pinned under the top bar with `el` in view below it. When both
      cannot fit, land on the results heading: a clean line, never through a tile label. */
  function listCam(el) {
    const need = Math.max(cam, pageY(el) + el.offsetHeight + 10 - view.clientHeight);
    return need <= tilesCam() ? tilesCam() : Math.max(need, pageY(resHead) - 10);
  }
  /** Far enough down that the open listing can be read, never past its own top. */
  function detailCam(card) {
    const top = pageY(card.item);
    const need =
      top + card.btn.offsetHeight + card.panel.firstElementChild.scrollHeight + 20;
    const y = Math.max(cam, Math.min(need - view.clientHeight, top - 56));
    // If it has to move, land on the results heading, not halfway through a tile label.
    return y > cam ? Math.max(y, Math.min(pageY(resHead) - 10, top - 56)) : y;
  }

  function resetState() {
    form.reset();
    limit = BATCH;
    for (const card of cards) setOpen(card, false);
    wf.classList.remove("is-typing");
    rail.scrollLeft = 0;
    setCam(0, 0);
    apply({ quiet: true });
  }

  function pick(sport) {
    form.elements.sport.value = sport;
    limit = BATCH;
    apply({ quiet: true });
  }

  async function loop() {
    resetState();
    page.classList.remove("is-cut");
    cursor.dataset.skin = tapSkin() ? "tap" : "arrow";
    const t0 = performance.now();
    const at = (ms) => sleep(Math.max(0, t0 + ms - performance.now()));
    const submit = $(".asnm-wf__btn");
    const water = tiles.get("waterskiing").plate;
    const amp = cards.find((c) => c.id === "amp");

    // 1. Search a state (0 to 4.4s): the coral home page, as the directory opens.
    place(pointOn(view, 0.66, 0.5), 0);
    cursor.classList.add("is-on");
    await at(500);
    await moveTo(query, 600);
    await at(1100);
    await press(query);
    wf.classList.add("is-typing");
    if (!tapSkin()) place({ x: pos.x + 22, y: pos.y + 15 }, 280);
    await at(1260);
    await type("Wisconsin");
    await at(2360);
    await moveTo(submit, 460);
    await at(2820);
    await press(submit);
    wf.classList.remove("is-typing");
    apply({ quiet: true });
    await at(3000);
    await camTo(midCam(), 700);

    // 2. Pick water skiing (4.4 to 8.6s): the hero turns lake teal, one listing stays.
    await at(4700);
    await moveTo(water, 620);
    await at(5320);
    await press(water);
    pick("waterskiing");
    await at(6900); // the hero has turned; now give the listing the window
    await camTo(listCam(amp.item), 640);

    // 3. Open AMP Adaptive Sports (8.6 to 13.2s)
    await at(8600);
    const fx = Math.min(0.5, 200 / amp.btn.getBoundingClientRect().width);
    await moveTo(amp.btn, 560, fx, 0.5);
    await at(9160);
    await press(amp.btn, fx, 0.5);
    setOpen(amp, true);
    await camTo(detailCam(amp), 560);
    if (!tapSkin()) place(pointOn(view, 0.9, 0.86), 520); // step off the text so it can be read

    // Hold so it can be read, then cut back to the start.
    await at(13200);
    cursor.classList.remove("is-on");
    page.classList.add("is-cut");
    await at(13420);
    resetState();
    page.classList.remove("is-cut");
    await at(14000);
  }

  const fontsReady = Promise.race([
    document.fonts ? document.fonts.ready : Promise.resolve(),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);

  async function play() {
    cancel();
    const id = run;
    try {
      await fontsReady;
      if (id !== run) return;
      while (loops < MAX_LOOPS) {
        await loop();
        loops++;
      }
      toLive("done");
    } catch (error) {
      if (error !== STOP) throw error;
    }
  }

  function syncUi() {
    const touring = demo.dataset.tour === "on";
    toggle.textContent = touring
      ? "Pause tour"
      : everPlayed
        ? "Replay tour"
        : "Play tour";
  }

  function startTour() {
    if (demo.dataset.tour === "on") return;
    everPlayed = true;
    calm = reduce.matches;
    loops = calm ? MAX_LOOPS - 1 : 0; // reduced motion: one pass, then rest
    suspended = false;
    view.scrollTop = 0;
    demo.dataset.tour = "on";
    syncUi();
    play();
  }

  /** Hand over. The page inside the window does not move by a pixel. */
  function toLive(why) {
    if (demo.dataset.tour === "live") return;
    cancel();
    const y = cam + view.scrollTop;
    cursor.classList.remove("is-on", "is-press", "is-ripple");
    wf.classList.remove("is-typing");
    page.classList.remove("is-cut");
    setCam(0, 0);
    demo.dataset.tour = "live";
    view.scrollTop = y;
    if (why !== "done") {
      // Whatever is on screen (a half typed city included) becomes a real search.
      limit = BATCH;
      apply();
    }
    syncUi();
  }

  function suspend() {
    if (demo.dataset.tour !== "on" || suspended) return;
    suspended = true;
    cancel();
    cursor.classList.remove("is-on");
  }
  function resume() {
    if (demo.dataset.tour !== "on" || !suspended) return;
    suspended = false;
    play();
  }

  const take = () => {
    engaged = true;
    toLive("user");
  };
  // A touch that starts a page scroll is not a takeover; a tap (click) is.
  win.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType !== "touch") take();
    },
    true,
  );
  for (const type of ["click", "keydown", "focusin", "input"])
    win.addEventListener(type, take, true);

  toggle.addEventListener("click", () => {
    engaged = true;
    closeDrawer(false);
    if (demo.dataset.tour === "on") {
      toLive("user");
      return;
    }
    startTour();
    win.scrollIntoView({
      block: "nearest",
      behavior: reduce.matches ? "auto" : "smooth",
    });
  });

  /* Interactive slide-over directory menu inside the demo window */
  const menuBtn = $("[data-win-menu]");
  const drawer = $("[data-win-drawer]");
  const drawerCloseBtn = drawer ? $(".asnm-drawer__close", drawer) : null;
  let drawerTimer = 0;
  function openDrawer() {
    if (!drawer || !menuBtn) return;
    clearTimeout(drawerTimer);
    take();
    drawer.hidden = false;
    menuBtn.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => drawer.classList.add("is-open"));
    drawerCloseBtn?.focus();
  }
  function closeDrawer(restoreFocus = true) {
    if (!drawer || !menuBtn || drawer.hidden) return;
    clearTimeout(drawerTimer);
    drawer.classList.remove("is-open");
    menuBtn.setAttribute("aria-expanded", "false");
    const finish = () => {
      drawer.hidden = true;
    };
    if (reduce.matches) finish();
    else drawerTimer = setTimeout(finish, 220);
    if (restoreFocus) menuBtn.focus();
  }
  if (menuBtn && drawer) {
    menuBtn.addEventListener("click", () => {
      if (drawer.hidden) openDrawer();
      else closeDrawer(true);
    });
    for (const el of $$("[data-win-drawer-close]", drawer)) {
      el.addEventListener("click", () => closeDrawer(true));
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !drawer.hidden) closeDrawer(true);
    });
    for (const btn of $$("[data-drawer-query]", drawer)) {
      btn.addEventListener("click", () => {
        const q = btn.dataset.drawerQuery || "";
        for (const input of form.elements.sport) input.checked = false;
        query.value = q;
        limit = BATCH;
        closeDrawer(false);
        apply();
        resHead?.scrollIntoView({
          block: "nearest",
          behavior: reduce.matches ? "auto" : "smooth",
        });
      });
    }
    for (const btn of $$("[data-drawer-act]", drawer)) {
      btn.addEventListener("click", () => {
        const act = btn.dataset.drawerAct;
        closeDrawer(false);
        if (act === "search") {
          view.scrollTo({
            top: 0,
            behavior: reduce.matches ? "auto" : "smooth",
          });
          query.focus();
        } else if (act === "sports") {
          sportsBox?.scrollIntoView({
            block: "nearest",
            behavior: reduce.matches ? "auto" : "smooth",
          });
        } else if (act === "reset") {
          query.value = "";
          for (const input of form.elements.sport) input.checked = false;
          limit = BATCH;
          apply();
          view.scrollTo({
            top: 0,
            behavior: reduce.matches ? "auto" : "smooth",
          });
        }
      });
    }
  }

  // Play only while the window is on screen and the tab is in front.
  new IntersectionObserver(
    ([entry]) => {
      const seen = entry.intersectionRect.height;
      inView =
        entry.isIntersecting &&
        seen >= Math.min(win.offsetHeight * 0.55, innerHeight * 0.6);
      if (inView) {
        if (!everPlayed && !engaged && !reduce.matches) startTour();
        else resume();
      } else if (entry.intersectionRatio < 0.2) suspend();
    },
    { threshold: [0, 0.2, 0.4, 0.55, 0.7, 0.9] },
  ).observe(win);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
    else if (inView) resume();
  });
  reduce.addEventListener("change", () => {
    if (reduce.matches) toLive("user");
  });

  // A new width moves every target, so the tour starts its loop again.
  let width = win.clientWidth;
  let resizeTimer;
  new ResizeObserver(() => {
    if (win.clientWidth === width) return;
    width = win.clientWidth;
    if (demo.dataset.tour !== "on" || suspended) return;
    cancel();
    cursor.classList.remove("is-on");
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(play, 220);
  }).observe(win);

  /* ---------- Start ---------- */

  for (const node of $$("[data-demo-enhanced]")) node.hidden = false;
  for (const card of cards) setOpen(card, false);
  demo.dataset.tour = "live";
  apply({ quiet: true });
  syncUi();

  /* ---------- Painted plate: gentle mouse and scroll parallax (unchanged) ---------- */

  const plate = $(".asnm-plate");
  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  if (plate) {
    let raf = 0;
    let panX = 0;
    let panY = 0;
    let frontX = 0;
    let listening = false;

    const draw = () => {
      raf = 0;
      plate.style.setProperty("--pan-x", panX.toFixed(2) + "px");
      plate.style.setProperty("--pan-y", panY.toFixed(2) + "px");
      plate.style.setProperty("--front-x", frontX.toFixed(2) + "px");
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    const onScroll = () => {
      const r = plate.getBoundingClientRect();
      const mid = (r.top + r.height * 0.5) / Math.max(1, innerHeight) - 0.5;
      panY = Math.max(-16, Math.min(16, -mid * 26));
      schedule();
    };
    const onMove = (e) => {
      if (!canHover.matches) return;
      const r = plate.getBoundingClientRect();
      const nx = Math.max(
        -1,
        Math.min(1, ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2),
      );
      panX = -nx * 7;
      frontX = nx * 4;
      schedule();
    };
    const onLeave = () => {
      panX = 0;
      frontX = 0;
      schedule();
    };
    const syncMotion = () => {
      if (motion.matches && !listening) {
        listening = true;
        addEventListener("scroll", onScroll, { passive: true });
        plate.addEventListener("pointermove", onMove, { passive: true });
        plate.addEventListener("pointerleave", onLeave, { passive: true });
        onScroll();
      } else if (!motion.matches && listening) {
        listening = false;
        removeEventListener("scroll", onScroll);
        plate.removeEventListener("pointermove", onMove);
        plate.removeEventListener("pointerleave", onLeave);
        panX = 0;
        panY = 0;
        frontX = 0;
        draw();
      }
    };
    syncMotion();
    motion.addEventListener("change", syncMotion);
  }
}

/* ASNM v6 layers: hero sunrise hold, 4-world sport-synced plate, rising close sun. */
(() => {
  const doc = document.documentElement;
  doc.classList.add("js-asnm");
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  const hero = document.querySelector(".asnm-hero");
  if (hero && !still.matches) {
    const imgs = [...hero.querySelectorAll(".asnm-hero__scene picture img")];
    if (imgs.some((img) => !img.complete)) {
      hero.dataset.sunrise = "hold";
      const go = () => {
        hero.dataset.sunrise = "go";
      };
      Promise.all(imgs.map((img) => (img.decode ? img.decode().catch(() => {}) : null))).then(go);
      setTimeout(go, 1400);
    }
  }

  const WORLD = {
    "": "town",
    basketball: "town",
    multi: "town",
    pickleball: "meadow",
    tennis: "meadow",
    equestrian: "meadow",
    cycling: "meadow",
    soccer: "meadow",
    baseball: "meadow",
    waterskiing: "lake",
    swimming: "lake",
    rowing: "lake",
    sailing: "lake",
    skiing: "alpine",
    sledhockey: "alpine",
  };
  const plate = document.querySelector(".asnm-plate");
  window.asnmSetWorld = (key = "") => {
    if (!plate || plate.dataset.sport === key) return;
    plate.dataset.sport = key;
    plate.dataset.world = WORLD[key] || "town";
  };
  if (plate) {
    const form = plate.querySelector("form");
    const sync = () => window.asnmSetWorld(form?.elements.sport?.value || "");
    plate.addEventListener("change", (e) => {
      if (e.target.name === "sport") sync();
    });
    plate.addEventListener("reset", () => setTimeout(sync));
    new IntersectionObserver(
      ([e]) => plate.classList.toggle("is-inview", e.isIntersecting),
      { rootMargin: "120px" },
    ).observe(plate);
  }

  const stage = document.querySelector(".asnm-close__stage");
  if (stage) {
    new IntersectionObserver(
      ([e]) => stage.classList.toggle("is-inview", e.isIntersecting),
      { rootMargin: "120px" },
    ).observe(stage);
    if (!CSS.supports("animation-timeline: view()")) {
      new IntersectionObserver(
        ([e], io) => {
          if (!e.isIntersecting) return;
          stage.classList.add("is-risen");
          io.disconnect();
        },
        { threshold: 0.35 },
      ).observe(stage);
    }
    const fine = matchMedia("(hover: hover) and (pointer: fine)");
    const layers = [...stage.querySelectorAll("[data-depth]")].map((el) => {
      const [x, y] = el.dataset.depth.split(",").map(Number);
      return { el, x, y };
    });
    let raf = 0;
    let nx = 0;
    let ny = 0;
    const draw = () => {
      raf = 0;
      for (const l of layers) {
        l.el.style.translate = `${(nx * l.x).toFixed(1)}px ${(ny * l.y).toFixed(1)}px`;
      }
    };
    const lean = (e) => {
      if (still.matches || !fine.matches) return;
      const r = stage.getBoundingClientRect();
      nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2));
      ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2));
      stage.classList.add("is-tilting");
      if (!raf) raf = requestAnimationFrame(draw);
    };
    const rest = () => {
      nx = 0;
      ny = 0;
      if (!raf) raf = requestAnimationFrame(draw);
      stage.classList.remove("is-tilting");
    };
    stage.closest("section")?.addEventListener("pointermove", lean, { passive: true });
    stage.closest("section")?.addEventListener("pointerleave", rest, { passive: true });
  }

  /* ---- ASNM v6.3: Anchored Cinemagraph Lake & Ardia WebGL2 Grass ---- */
  const heroCanvas = document.querySelector(".asnm-hero__live");
  if (hero && heroCanvas && !still.matches) {
    const ctx = heroCanvas.getContext("2d");
    if (ctx) {
      const loadImg = (src) =>
        new Promise((resolve) => {
          const im = new Image();
          im.decoding = "async";
          im.onload = () => resolve(im);
          im.onerror = () => resolve(null);
          im.src = src;
        });

      const pickCleanSrc = () => {
        if (innerWidth <= 640) return "/images/asnm-paint/asnm-clean-morning-tall-660.webp";
        if (innerWidth <= 1300) return "/images/asnm-paint/asnm-clean-morning-1280.webp";
        return "/images/asnm-paint/asnm-clean-morning-1920.webp";
      };

      let bgImg = null;
      let bgSrc = "";
      let skierImg = null;
      let boatImg = null;
      let dockImg = null;
      let ready = false;
      let running = false;
      let heroVisible = true;
      let rafId = 0;
      let cw = 0;
      let ch = 0;
      let dpr = 1;
      let lastTs = 0;
      let elapsed = 0;
      let spawnAcc = 0;

      /* ---- Ardia.dev-style WebGL2 3D Instanced Grass + Spring Brush + Impasto Post-Pass ---- */
      const createArdiaGrass = (canvas) => {
        if (!canvas) return null;
        const gl = canvas.getContext("webgl2", {
          antialias: false,
          alpha: true,
          depth: true,
          stencil: false,
          premultipliedAlpha: true,
          preserveDrawingBuffer: false,
        });
        if (!gl) return null;

        const compile = (type, src) => {
          const sh = gl.createShader(type);
          gl.shaderSource(sh, src);
          gl.compileShader(sh);
          if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            console.warn("grass shader error:", gl.getShaderInfoLog(sh));
            gl.deleteShader(sh);
            return null;
          }
          return sh;
        };
        const link = (vsSrc, fsSrc) => {
          const vs = compile(gl.VERTEX_SHADER, vsSrc);
          const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
          if (!vs || !fs) return null;
          const prog = gl.createProgram();
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          gl.deleteShader(vs);
          gl.deleteShader(fs);
          if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            console.warn("grass link error:", gl.getProgramInfoLog(prog));
            gl.deleteProgram(prog);
            return null;
          }
          return prog;
        };

        const NOISE_GLSL = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 2.0 - 1.0;
}
float meadowHeight(vec2 p) {
  return 0.14 * valueNoise(p * 0.09) + 0.06 * valueNoise(p * 0.33 + 7.0);
}
`;

        const bedVs = `#version 300 es
precision highp float;
${NOISE_GLSL}
layout(location = 0) in vec2 aUv;
uniform mat4 uViewProj;
uniform vec4 uGrassArea;
out vec3 vWorld;
void main() {
  float z = mix(uGrassArea.x * 0.72, uGrassArea.y, aUv.y);
  float halfW = (uGrassArea.z + z * uGrassArea.w) * 1.18;
  vec2 root = vec2((aUv.x * 2.0 - 1.0) * halfW, z);
  float ground = meadowHeight(root) - 0.05;
  vWorld = vec3(root.x, ground, root.y);
  gl_Position = uViewProj * vec4(vWorld, 1.0);
}`;

        const bedFs = `#version 300 es
precision highp float;
${NOISE_GLSL}
uniform vec4 uGrassArea;
uniform float uDawn;
in vec3 vWorld;
out vec4 outColor;
void main() {
  float patchN = valueNoise(vWorld.xz * 0.18 + 11.0) * 0.5 + 0.5;
  vec3 deepSoil = vec3(0.14, 0.25, 0.11);
  vec3 midTurf = vec3(0.32, 0.46, 0.18);
  vec3 sunlitTurf = vec3(0.49, 0.58, 0.25);
  float farT = smoothstep(uGrassArea.x * 1.1, uGrassArea.y * 0.75, vWorld.z);
  vec3 col = mix(deepSoil, mix(midTurf, sunlitTurf, patchN), 0.38 + 0.55 * farT);
  col *= mix(vec3(1.0), vec3(0.76, 0.75, 0.88), uDawn * 0.62);
  float edgeAlpha = 1.0 - smoothstep(uGrassArea.y * 0.80, uGrassArea.y * 0.99, vWorld.z);
  outColor = vec4(col, edgeAlpha);
}`;

        const grassVs = `#version 300 es
precision highp float;
precision highp int;
${NOISE_GLSL}
layout(location = 0) in vec2 aBlade;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform vec2 uGrid;
uniform vec4 uGrassArea;
uniform float uTime;
uniform vec2 uWindDir;
uniform float uWindScale;
uniform float uMobileFade;
uniform float uPixelAngle;
uniform sampler2D uBrushTex;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vTint;
out float vAlong;
out float vSide;
out float vBrushed;

const float SEGMENTS = 6.0;

void main() {
  int columns = int(uGrid.x);
  vec2 cellIndex = vec2(float(gl_InstanceID % columns), float(gl_InstanceID / columns));
  float h1 = hash12(cellIndex + 0.37);
  float h2 = hash12(cellIndex + 17.3);
  float h3 = hash12(cellIndex + 41.7);
  float h4 = hash12(cellIndex + 73.1);
  float h5 = hash12(cellIndex + 5.9);
  vec2 cell = (cellIndex + vec2(h1, h2)) / uGrid;
  float depthT = pow(cell.y, 0.62);
  float z = 1.0 / mix(1.0 / uGrassArea.x, 1.0 / uGrassArea.y, depthT);
  vec2 root = vec2((cell.x * 2.0 - 1.0) * (uGrassArea.z + z * uGrassArea.w), z);
  float ground = meadowHeight(root) - 0.02;

  float clump = valueNoise(root * 1.6) * 0.5 + 0.5;
  float meadowPatch = valueNoise(root * 0.21 + 11.0) * 0.5 + 0.5;
  float height = mix(0.24, 0.64, h3) * mix(0.62, 1.22, clump) * mix(0.75, 1.15, meadowPatch);
  height *= mix(1.0, 0.44, smoothstep(uGrassArea.y * 0.52, uGrassArea.y, z));

  float pixelWorld = z * uPixelAngle;
  float width = max(mix(0.013, 0.026, h4) * mix(1.3, 0.9, clump), pixelWorld * 1.75);

  float facing = h5 * 6.2831853;
  vec2 facingDir = vec2(cos(facing), sin(facing));
  float gust = valueNoise(root * 0.09 - uWindDir * uTime * 0.85) * 0.5 + 0.5;
  gust = gust * gust * (3.0 - 2.0 * gust);
  float ripple = valueNoise(root * 0.42 - uWindDir * uTime * 1.9);
  float flutter = sin(uTime * (2.4 + h1 * 1.6) + h2 * 6.2831853 + dot(root, uWindDir) * 1.4);
  float uiCalm = mix(1.0, smoothstep(0.05, 0.42, depthT) * 0.65 + 0.35, uMobileFade);
  float windBend = 0.14 + (0.68 * gust + 0.14 * ripple + 0.07 * flutter) * uWindScale * uiCalm;

  vec2 bendVec = facingDir * mix(0.08, 0.40, h1) + uWindDir * windBend;
  vec2 brush = (texture(uBrushTex, vec2(cell.x, depthT)).xy - (128.0 / 255.0)) * (255.0 / 80.0);
  bendVec += brush;
  vBrushed = clamp(length(brush) / 1.1, 0.0, 1.0);

  float bend = length(bendVec);
  vec2 bendDir = bend > 1e-4 ? bendVec / bend : facingDir;
  bend = min(bend, 1.5);

  float s = aBlade.x / SEGMENTS;
  float arc = bend * s;
  float safeBend = max(bend, 1e-3);
  float outward = height * (1.0 - cos(arc)) / safeBend;
  float upward = height * sin(arc) / safeBend;
  vec3 spine = vec3(root.x, ground, root.y) + vec3(bendDir.x * outward, upward, bendDir.y * outward);
  vec3 tangent = vec3(bendDir.x * sin(arc), cos(arc), bendDir.y * sin(arc));

  vec3 toCamera = normalize(uCamPos - spine);
  vec3 across = vec3(-facingDir.y, 0.0, facingDir.x);
  vec3 cameraAcross = normalize(cross(vec3(0.0, 1.0, 0.0), toCamera));
  across = normalize(mix(across, cameraAcross * (dot(across, cameraAcross) < 0.0 ? -1.0 : 1.0), 0.6));
  float taper = pow(max(1.0 - s, 0.0), 0.62);
  vec3 position = spine + across * aBlade.y * width * taper * 0.5;

  vec3 normal = normalize(cross(across, tangent));
  if (dot(normal, toCamera) < 0.0) normal = -normal;
  vNormal = normalize(normal + across * aBlade.y * 0.55);

  vec3 deep = vec3(0.208, 0.365, 0.184);
  vec3 fresh = vec3(0.478, 0.588, 0.247);
  vec3 dry = vec3(0.722, 0.655, 0.392);
  vec3 patchWarm = vec3(0.580, 0.635, 0.294);
  vTint = mix(mix(fresh, deep, h2 * 0.72), dry, smoothstep(0.86, 0.98, h1) * 0.65);
  vTint = mix(vTint, patchWarm, smoothstep(0.52, 0.90, meadowPatch) * 0.42);
  vAlong = s;
  vSide = aBlade.y;
  vWorld = position;
  gl_Position = uViewProj * vec4(position, 1.0);
}`;

        const grassFs = `#version 300 es
precision highp float;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec4 uGrassArea;
uniform float uDawn;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vTint;
in float vAlong;
in float vSide;
in float vBrushed;
out vec4 outColor;

void main() {
  vec3 n = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  vec3 L = uSunDir;
  float s = vAlong;

  vec3 rootDark = vec3(0.105, 0.215, 0.105);
  vec3 tipWarm = vec3(0.725, 0.718, 0.435);
  vec3 brushedDark = vec3(0.133, 0.125, 0.059);
  vec3 albedo = mix(rootDark, vTint, smoothstep(0.0, 0.60, s));
  albedo = mix(albedo, tipWarm, smoothstep(0.62, 1.0, s) * 0.34);
  albedo = mix(albedo, brushedDark, vBrushed * 0.55);

  float ao = mix(0.32, 1.0, smoothstep(0.0, 0.78, s)) * (1.0 - vBrushed * 0.72 * (1.0 - s * 0.25));
  float wrap = max(dot(n, L) * 0.5 + 0.5, 0.0);
  float backlight = pow(max(dot(-V, L), 0.0), 6.0);
  float edge = smoothstep(0.35, 1.0, abs(vSide));
  float translucency = backlight * smoothstep(0.28, 1.0, s) * (0.32 + 0.68 * edge);

  vec3 skyLight = vec3(0.84, 0.88, 0.82);
  vec3 keyColor = vec3(1.06, 0.99, 0.84);
  vec3 col = albedo * (skyLight * 0.68 * ao + keyColor * wrap * ao * 0.72);
  col += albedo * vec3(0.95, 0.89, 0.54) * translucency * 0.65;

  float farMist = smoothstep(uGrassArea.y * 0.55, uGrassArea.y, vWorld.z) * 0.14;
  col = mix(col, vec3(0.76, 0.83, 0.75), farMist);
  col *= mix(vec3(1.0), vec3(0.76, 0.75, 0.88), uDawn * 0.62);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

        const quadVs = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

        const paintFs = `#version 300 es
precision highp float;
${NOISE_GLSL}
uniform sampler2D uScene;
uniform vec2 uResolution;
uniform float uDpr;
in vec2 vUv;
out vec4 outColor;

vec2 hash22(vec2 p) {
  return vec2(hash12(p), hash12(p + 19.19));
}

void main() {
  vec4 center = texture(uScene, vUv);
  float alpha = center.a;
  vec2 texel = 1.0 / uResolution;
  vec2 pixel = gl_FragCoord.xy;

  // Directional painterly smoothing along vertical grass-stroke grain (alpha-safe)
  vec3 sum = center.rgb * alpha * 1.4;
  float wsum = alpha * 1.4;
  vec2 axis = vec2(-0.14, 1.0) * texel * (1.8 * uDpr);
  for (int i = -2; i <= 2; i++) {
    if (i == 0) continue;
    vec4 s = texture(uScene, vUv + axis * float(i));
    float w = s.a * exp(-float(i * i) * 0.35);
    sum += s.rgb * w;
    wsum += w;
  }
  vec3 base = wsum > 1e-4 ? (sum / wsum) : center.rgb;
  // Subtle oil-paint pigment stepping (Ardia's exact 26-level paint quantization)
  base = mix(base, floor(base * 26.0 + 0.5) / 26.0, 0.22);

  // Ardia's procedural impasto oil-dab heightfield + bristles + paint lip + canvas weave
  float cellSize = 15.0 * uDpr;
  vec2 cell = floor(pixel / cellSize);
  float bestOrder = -1.0;
  vec2 bestLocal = vec2(0.0);
  vec2 bestCenter = pixel;
  float bestSeed = 0.0;
  vec2 bestSize = vec2(12.0 * uDpr, 4.0 * uDpr);

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 id = cell + vec2(float(i), float(j));
      vec2 jit = hash22(id);
      vec2 ctr = (id + jit) * cellSize;
      vec2 d = pixel - ctr;
      float angle = 1.68 + (jit.x - 0.5) * 0.34;
      vec2 along = vec2(cos(angle), sin(angle));
      float hLen = mix(11.0, 22.0, jit.y) * uDpr;
      float hWid = mix(3.2, 6.2, jit.x) * uDpr;
      float a = dot(d, along) / hLen;
      float b = dot(d, vec2(-along.y, along.x)) / (hWid * (1.0 - 0.32 * smoothstep(0.1, 1.0, a)));
      if (pow(abs(a), 2.5) + b * b < 1.0) {
        float order = hash12(id + 7.13);
        if (order > bestOrder) {
          bestOrder = order;
          bestLocal = vec2(a, b);
          bestCenter = ctr;
          bestSeed = hash12(id + 19.19);
          bestSize = vec2(hLen, hWid);
        }
      }
    }
  }

  float height = 0.0;
  vec3 color = base;
  if (bestOrder >= 0.0) {
    float across = abs(bestLocal.y);
    float body = sqrt(max(1.0 - across * across, 0.0)) * (1.0 - smoothstep(0.8, 1.0, abs(bestLocal.x)));
    float groove = 1.0 - abs(valueNoise(vec2(bestLocal.x * 0.8, bestLocal.y * 4.2) + bestSeed * 61.0));
    float bristles = mix(0.45, groove * groove, 0.72);
    float lipWidth = max(0.12, 1.6 / max(bestSize.x, 1.0));
    float lip = exp(-pow((bestLocal.x - 0.8) / lipWidth, 2.0)) * (1.0 - across * 0.7) * 0.11 / lipWidth;
    float banks = smoothstep(0.6, 0.86, across) * (1.0 - smoothstep(0.86, 1.0, across)) * 0.65;
    height = (0.38 * body + 0.28 * bristles * body + 0.30 * lip + 0.18 * banks + bestOrder * 0.14) * 0.72;
    vec4 dabSample = texture(uScene, clamp(bestCenter / uResolution, 0.0, 1.0));
    if (dabSample.a > 0.5) {
      vec3 dab = dabSample.rgb * (0.965 + bestSeed * 0.07);
      color = mix(base, dab, 0.42) * (1.0 - 0.04 * bestLocal.x);
    }
  }
  vec2 weave = sin(pixel / max(uDpr, 1.0) * vec2(1.05, 1.15));
  float grain = weave.x * weave.y * 0.5 + valueNoise(pixel / max(uDpr, 1.0) * 0.7) * 0.35;
  height += grain * 0.012;

  float reliefMask = smoothstep(0.45, 0.98, alpha);
  float relief = 0.42 * reliefMask;
  vec3 normal = normalize(vec3(-dFdx(height) * relief * uDpr, -dFdy(height) * relief * uDpr, 1.0));
  vec3 lightDir = normalize(vec3(0.45, 0.58, 0.68));
  float diffuse = dot(normal, lightDir) - lightDir.z;
  vec3 halfway = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float spec = max(pow(max(dot(normal, halfway), 0.0), 18.0) - pow(halfway.z, 18.0), 0.0);
  color = color * (1.0 + diffuse * 0.72) * (1.0 + grain * 0.025 * reliefMask) + vec3(1.0, 0.96, 0.84) * spec * 0.14 * reliefMask;
  color = clamp(color, 0.0, 1.0);

  if (alpha < 0.01) {
    outColor = vec4(0.0);
  } else {
    outColor = vec4(color * alpha, alpha);
  }
}`;

        const bedProg = link(bedVs, bedFs);
        const grassProg = link(grassVs, grassFs);
        const paintProg = link(quadVs, paintFs);
        if (!bedProg || !grassProg || !paintProg) return null;

        // 13-vertex 6-segment grass blade VAO (exact Ardia blade geometry)
        const bladeVerts = [];
        for (let i = 0; i < 6; i++) bladeVerts.push(i, -1, i, 1);
        bladeVerts.push(6, 0);
        const grassVao = gl.createVertexArray();
        gl.bindVertexArray(grassVao);
        const bladeBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, bladeBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bladeVerts), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        // Ground bed quad VAO
        const bedVao = gl.createVertexArray();
        gl.bindVertexArray(bedVao);
        const bedBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, bedBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        const quadVao = gl.createVertexArray();
        gl.bindVertexArray(null);

        // Ardia spring-damper 2D brush field (84 x 30, encoded in RGBA8 for universal WebGL2 support)
        const BCOLS = 84;
        const BROWS = 30;
        const brushPos = new Float32Array(BCOLS * BROWS * 2);
        const brushVel = new Float32Array(BCOLS * BROWS * 2);
        const brushBytes = new Uint8Array(BCOLS * BROWS * 4);
        brushBytes.fill(128);
        const brushTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, brushTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, BCOLS, BROWS, 0, gl.RGBA, gl.UNSIGNED_BYTE, brushBytes);

        // Offscreen scene FBO (RGBA8 + DEPTH_COMPONENT16)
        const fbo = gl.createFramebuffer();
        const sceneTex = gl.createTexture();
        const depthRb = gl.createRenderbuffer();
        let fboW = 0;
        let fboH = 0;
        let gdpr = 1;
        let gcw = 1;
        let gch = 1;
        let brushDirty = true;
        let lastBrushU = 0;
        let lastBrushV = 0;
        let lastBrushActive = false;

        // Cached camera state for pointer raycasting
        const CAM_Y = 0.72;
        const NEAR_G = 1.95;
        const FAR_G = 38.0;
        const ROOT_W = 0.35;
        let camPitch = 0.14;
        let camF = 2.4;
        let camAspect = 1.6;
        let camSlope = 0.85;

        const locs = {
          bed: {
            uViewProj: gl.getUniformLocation(bedProg, "uViewProj"),
            uGrassArea: gl.getUniformLocation(bedProg, "uGrassArea"),
            uDawn: gl.getUniformLocation(bedProg, "uDawn"),
          },
          grass: {
            uViewProj: gl.getUniformLocation(grassProg, "uViewProj"),
            uCamPos: gl.getUniformLocation(grassProg, "uCamPos"),
            uGrid: gl.getUniformLocation(grassProg, "uGrid"),
            uGrassArea: gl.getUniformLocation(grassProg, "uGrassArea"),
            uTime: gl.getUniformLocation(grassProg, "uTime"),
            uWindDir: gl.getUniformLocation(grassProg, "uWindDir"),
            uWindScale: gl.getUniformLocation(grassProg, "uWindScale"),
            uMobileFade: gl.getUniformLocation(grassProg, "uMobileFade"),
            uPixelAngle: gl.getUniformLocation(grassProg, "uPixelAngle"),
            uBrushTex: gl.getUniformLocation(grassProg, "uBrushTex"),
            uSunDir: gl.getUniformLocation(grassProg, "uSunDir"),
            uDawn: gl.getUniformLocation(grassProg, "uDawn"),
          },
          paint: {
            uScene: gl.getUniformLocation(paintProg, "uScene"),
            uResolution: gl.getUniformLocation(paintProg, "uResolution"),
            uDpr: gl.getUniformLocation(paintProg, "uDpr"),
          },
        };

        const resizeGrass = (w, h) => {
          gcw = Math.max(1, w);
          gch = Math.max(1, h);
          gdpr = Math.min(window.devicePixelRatio || 1, gcw <= 640 ? 1.5 : 1.45);
          const pw = Math.max(1, Math.round(gcw * gdpr));
          const ph = Math.max(1, Math.round(gch * gdpr));
          if (pw === fboW && ph === fboH) return;
          fboW = pw;
          fboH = ph;
          canvas.width = pw;
          canvas.height = ph;

          gl.bindTexture(gl.TEXTURE_2D, sceneTex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

          gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, pw, ph);

          gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        };

        const viewProj = new Float32Array(16);
        const buildViewProj = (horizonPx, mobile) => {
          camAspect = gcw / Math.max(1, gch);
          const fovY = ((mobile ? 56 : 44) * Math.PI) / 180;
          camF = 1 / Math.tan(fovY * 0.5);
          const targetNdcY = 1 - 2 * (horizonPx / Math.max(1, gch));
          const alpha = Math.atan2(-CAM_Y, FAR_G);
          const beta = Math.atan(targetNdcY / camF);
          camPitch = alpha - beta;
          camSlope = Math.tan(fovY * 0.5) * camAspect * 1.12 + 0.12;

          const c = Math.cos(camPitch);
          const s = Math.sin(camPitch);
          const zn = 0.2;
          const zf = 120.0;
          const a = (zf + zn) / (zf - zn);
          const b = (-2 * zf * zn) / (zf - zn);
          const sx = camF / camAspect;
          const sy = camF;

          // Column-major matrix mapping world (x, y, z) -> clip
          // rel = (x, y - CAM_Y, z)
          // cx = x; cy = rel.y * c - z * s; cz = rel.y * s + z * c
          viewProj[0] = sx;  viewProj[4] = 0;       viewProj[8] = 0;        viewProj[12] = 0;
          viewProj[1] = 0;   viewProj[5] = sy * c;  viewProj[9] = -sy * s;  viewProj[13] = -sy * CAM_Y * c;
          viewProj[2] = 0;   viewProj[6] = a * s;   viewProj[10] = a * c;   viewProj[14] = -a * CAM_Y * s + b;
          viewProj[3] = 0;   viewProj[7] = s;       viewProj[11] = c;       viewProj[15] = -CAM_Y * s;
        };

        const ptrState = { x: 0, y: 0, active: false };
        const pushPointer = (px, py) => {
          ptrState.x = px;
          ptrState.y = py;
          ptrState.active = true;
        };
        const clearPointer = () => {
          ptrState.active = false;
          lastBrushActive = false;
        };

        const stepBrush = (dt) => {
          // Raycast pointer onto y = 0.22 mid-blade plane
          let hitU = 0;
          let hitV = 0;
          let hit = false;
          if (ptrState.active) {
            const ndcX = (ptrState.x / Math.max(1, gcw)) * 2 - 1;
            const ndcY = 1 - (ptrState.y / Math.max(1, gch)) * 2;
            const rcx = (ndcX * camAspect) / camF;
            const rcy = ndcY / camF;
            const c = Math.cos(camPitch);
            const s = Math.sin(camPitch);
            const wx = rcx;
            const wy = rcy * c + s;
            const wz = -rcy * s + c;
            if (wy < -1e-4) {
              const t = (0.22 - CAM_Y) / wy;
              const hx = wx * t;
              const hz = wz * t;
              if (hz > NEAR_G * 0.65 && hz < FAR_G) {
                hitU = (hx / (ROOT_W + hz * camSlope) + 1) * 0.5;
                hitV = (1 / hz - 1 / NEAR_G) / (1 / FAR_G - 1 / NEAR_G);
                if (hitU > -0.15 && hitU < 1.15 && hitV > -0.15 && hitV < 1.15) hit = true;
              }
            }
          }

          if (hit) {
            const du = lastBrushActive ? (hitU - lastBrushU) : 0;
            const dv = lastBrushActive ? (hitV - lastBrushV) : 0;
            lastBrushU = hitU;
            lastBrushV = hitV;
            lastBrushActive = true;
            const speed = Math.hypot(du, dv);
            if (speed > 0.0005) {
              const fx = Math.max(-1.6, Math.min(1.6, (du / Math.max(dt, 0.008)) * 0.45));
              const fz = Math.max(-1.6, Math.min(1.6, (dv / Math.max(dt, 0.008)) * 0.35));
              const radU = 0.085;
              const radV = 0.14;
              for (let r = 0; r < BROWS; r++) {
                const rv = (r + 0.5) / BROWS - hitV;
                if (Math.abs(rv) > radV) continue;
                for (let c = 0; c < BCOLS; c++) {
                  const ru = (c + 0.5) / BCOLS - hitU;
                  if (Math.abs(ru) > radU) continue;
                  const dist = Math.hypot(ru / radU, rv / radV);
                  if (dist >= 1) continue;
                  const falloff = (1 - dist) * (1 - dist);
                  const idx = (r * BCOLS + c) * 2;
                  brushVel[idx] += fx * falloff * 14 * dt;
                  brushVel[idx + 1] += fz * falloff * 14 * dt;
                }
              }
              brushDirty = true;
            }
          } else {
            lastBrushActive = false;
          }

          if (!brushDirty) return;
          let energy = 0;
          const kSpring = 7.0;
          const kDamp = 4.0;
          for (let i = 0; i < BCOLS * BROWS; i++) {
            const k = i * 2;
            for (let a = 0; a < 2; a++) {
              const p = brushPos[k + a];
              let v = brushVel[k + a];
              v += (-kSpring * p - kDamp * v) * dt;
              const np = Math.max(-1.55, Math.min(1.55, p + v * dt));
              brushPos[k + a] = np;
              brushVel[k + a] = v;
              energy += Math.abs(np) + Math.abs(v) * 0.05;
            }
            const o = i * 4;
            brushBytes[o] = Math.max(0, Math.min(255, Math.round(128 + brushPos[k] * 80)));
            brushBytes[o + 1] = Math.max(0, Math.min(255, Math.round(128 + brushPos[k + 1] * 80)));
            brushBytes[o + 2] = 0;
            brushBytes[o + 3] = 255;
          }
          gl.bindTexture(gl.TEXTURE_2D, brushTex);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BCOLS, BROWS, gl.RGBA, gl.UNSIGNED_BYTE, brushBytes);
          if (energy < 0.01) brushDirty = false;
        };

        const drawGrass = (t, dt, horizonPx, mobile, dawnEase, windScale, densityScale = 1) => {
          if (fboW < 2 || fboH < 2 || gl.isContextLost()) return;
          buildViewProj(horizonPx, mobile);
          stepBrush(dt);

          // Pass 1: 3D Meadow Bed + Instanced Curved Blades into offscreen FBO
          gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
          gl.viewport(0, 0, fboW, fboH);
          gl.enable(gl.DEPTH_TEST);
          gl.depthFunc(gl.LESS);
          gl.disable(gl.BLEND);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

          gl.useProgram(bedProg);
          gl.uniformMatrix4fv(locs.bed.uViewProj, false, viewProj);
          gl.uniform4f(locs.bed.uGrassArea, NEAR_G, FAR_G, ROOT_W, camSlope);
          gl.uniform1f(locs.bed.uDawn, dawnEase);
          gl.bindVertexArray(bedVao);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

          const scaleSqrt = Math.sqrt(Math.max(0.35, Math.min(1, densityScale)));
          const cols = Math.round((mobile ? 165 : 260) * scaleSqrt);
          const rows = Math.round((mobile ? 145 : 210) * scaleSqrt);
          const pixelAngle = (2 * Math.tan(((mobile ? 56 : 44) * Math.PI) / 360)) / Math.max(1, fboH);
          const windLen = Math.hypot(1.0, 0.32);

          gl.useProgram(grassProg);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, brushTex);
          gl.uniformMatrix4fv(locs.grass.uViewProj, false, viewProj);
          gl.uniform3f(locs.grass.uCamPos, 0, CAM_Y, 0);
          gl.uniform2f(locs.grass.uGrid, cols, rows);
          gl.uniform4f(locs.grass.uGrassArea, NEAR_G, FAR_G, ROOT_W, camSlope);
          gl.uniform1f(locs.grass.uTime, t);
          // Unified right-to-left headwind matching mist, clouds, and boat/skier spray
          gl.uniform2f(locs.grass.uWindDir, -1.0 / windLen, 0.32 / windLen);
          gl.uniform1f(locs.grass.uWindScale, windScale);
          gl.uniform1f(locs.grass.uMobileFade, mobile ? 1.0 : 0.0);
          gl.uniform1f(locs.grass.uPixelAngle, pixelAngle);
          gl.uniform1i(locs.grass.uBrushTex, 0);
          gl.uniform3f(locs.grass.uSunDir, 0.44, 0.42, 0.79);
          gl.uniform1f(locs.grass.uDawn, dawnEase);
          gl.bindVertexArray(grassVao);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 13, cols * rows);

          // Pass 2: Ardia Oil-Paint Brushstroke + Impasto Relief Post-Pass to transparent screen
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, fboW, fboH);
          gl.disable(gl.DEPTH_TEST);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(paintProg);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, sceneTex);
          gl.uniform1i(locs.paint.uScene, 0);
          gl.uniform2f(locs.paint.uResolution, fboW, fboH);
          gl.uniform1f(locs.paint.uDpr, gdpr);
          gl.bindVertexArray(quadVao);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        };

        return { resize: resizeGrass, render: drawGrass, pushPointer, clearPointer };
      };

      const grassCanvas = hero.querySelector(".asnm-hero__grass");
      let grassEngine = createArdiaGrass(grassCanvas);
      if (grassCanvas) {
        grassCanvas.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          grassEngine = null;
          hero.classList.remove("is-grass");
        });
        grassCanvas.addEventListener("webglcontextrestored", () => {
          if (still.matches) return;
          grassEngine = createArdiaGrass(grassCanvas);
          if (grassEngine) {
            grassEngine.resize(cw, ch);
            hero.classList.add("is-grass");
          }
        });
      }

      // One-time-per-session sunrise & entrance glide check
      let seenBefore = false;
      try {
        if (sessionStorage.getItem("asnm_atl_hero_seen") === "1") seenBefore = true;
        else sessionStorage.setItem("asnm_atl_hero_seen", "1");
      } catch {}
      if (seenBefore) hero.classList.add("is-seen");

      // Fixed sunlit water glitter (physically stays put relative to the viewer)
      const glitters = Array.from({ length: 18 }, (_, i) => {
        const a = Math.sin(i * 41.7) * 10000;
        const b = Math.sin(i * 93.1) * 10000;
        return {
          rx: (a - Math.floor(a)) - 0.5,
          ry: (b - Math.floor(b)),
          w: 14 + (i % 5) * 6,
          h: 3.0 + (i % 3) * 1.0,
          phase: i * 0.9,
          speed: 0.65 + (i % 4) * 0.24,
        };
      });

      // Ultra-slow high-altitude painted sky cloud wisps drifting left with the unified headwind
      const cloudWisps = Array.from({ length: 7 }, (_, i) => ({
        u: (i * 0.163 + 0.08) % 1,
        ny: 0.08 + ((i * 37) % 100) * 0.0022,
        w: 110 + (i % 4) * 48,
        h: 18 + (i % 3) * 8,
        speed: 0.0024 + (i % 3) * 0.0007,
        alpha: 0.14 + (i % 3) * 0.04,
      }));

      // Local wake-corridor water slip streaks (stream rearward ONLY around/behind the rig)
      const flowStreaks = Array.from({ length: 22 }, (_, i) => {
        const a = Math.sin(i * 71.3) * 10000;
        const b = Math.sin(i * 19.7) * 10000;
        return {
          phase: a - Math.floor(a),
          row: (b - Math.floor(b)) * 2 - 1, // -1..+1 across wake corridor
          len: 18 + (i % 5) * 11,
          thick: 1.4 + (i % 3) * 0.7,
          speed: 0.82 + (i % 4) * 0.16,
        };
      });

      const MAX_DABS = 120;
      const dabs = Array.from({ length: MAX_DABS }, () => ({
        life: 0, maxLife: 1, x: 0, y: 0, vx: 0, vy: 0, rx: 4, ry: 2, rot: 0, kind: 0,
      }));
      let dabHead = 0;
      const addDab = (x, y, vx, vy, rx, ry, rot, maxLife, kind) => {
        const p = dabs[dabHead];
        dabHead = (dabHead + 1) % MAX_DABS;
        p.x = x; p.y = y; p.vx = vx; p.vy = vy;
        p.rx = rx; p.ry = ry; p.rot = rot;
        p.life = maxLife; p.maxLife = maxLife; p.kind = kind;
      };

      // Calm-on-focus & 45s idle damping (respects beta tester sign-in)
      const emailEl = document.getElementById("email");
      let emailFocused = false;
      let lastInteract = performance.now();
      let motionScale = 1;
      let simTime = 0;
      const markActive = () => { lastInteract = performance.now(); };
      if (emailEl) {
        emailEl.addEventListener("focus", () => { emailFocused = true; });
        emailEl.addEventListener("blur", () => { emailFocused = false; markActive(); });
      }
      window.addEventListener("pointerdown", markActive, { passive: true });
      window.addEventListener("keydown", markActive, { passive: true });
      window.addEventListener("scroll", markActive, { passive: true });

      // Cached layout-measured open-water pocket (recomputed on resize & font ready)
      const uiRects = { leftColRight: 0, cardBottom: 0, actionsTop: 9999, measured: false };
      const measureLayout = () => {
        const cr = heroCanvas.getBoundingClientRect();
        if (!cr.width || !cr.height) return;
        const actions = hero.querySelector(".asnm-hero__actions");
        const emblems = hero.querySelector(".asnm-hero__emblems");
        const pill = hero.querySelector(".asnm-hero__pill");
        const card = hero.querySelector(".beta-card");
        const note = hero.querySelector(".asnm-hero__note");
        let leftR = 0;
        for (const el of [actions, emblems, pill, note]) {
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0) leftR = Math.max(leftR, r.right - cr.left);
        }
        uiRects.leftColRight = leftR;
        uiRects.cardBottom = card ? (card.getBoundingClientRect().bottom - cr.top) : 0;
        uiRects.actionsTop = actions ? (actions.getBoundingClientRect().top - cr.top) : cr.height;
        uiRects.measured = true;
      };

      const resize = () => {
        const rect = heroCanvas.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        cw = Math.max(1, Math.round(rect.width));
        ch = Math.max(1, Math.round(rect.height));
        heroCanvas.width = Math.round(cw * dpr);
        heroCanvas.height = Math.round(ch * dpr);
        if (grassEngine) grassEngine.resize(cw, ch);
        measureLayout();
        const want = pickCleanSrc();
        if (want !== bgSrc) {
          bgSrc = want;
          loadImg(want).then((im) => { if (im) bgImg = im; });
        }
      };
      if (document.fonts?.ready) document.fonts.ready.then(measureLayout);

      const coverRect = (im, posY) => {
        const ir = im.naturalWidth / im.naturalHeight;
        const cr = cw / ch;
        let dw, dh;
        if (cr > ir) { dw = cw; dh = cw / ir; }
        else { dh = ch; dw = ch * ir; }
        return { dx: (cw - dw) * 0.5, dy: (ch - dh) * posY, dw, dh };
      };

      // Uneven natural slalom carve (~10.4s cycle: quick ~1.3s cut + relaxed glide)
      const smoothstep = (x) => {
        const c = Math.max(0, Math.min(1, x));
        return c * c * (3 - 2 * c);
      };
      const evalSlalom = (t) => {
        const T = 10.4;
        const u = ((t / T) % 1 + 1) % 1;
        let pos;
        let vel = 0;
        if (u < 0.13) {
          const k = u / 0.13;
          pos = -1 + 2 * smoothstep(k);
          vel = (6 * k * (1 - k)) / 0.13;
        } else if (u < 0.52) {
          pos = 1 + Math.sin((u - 0.13) * 11) * 0.05;
        } else if (u < 0.65) {
          const k = (u - 0.52) / 0.13;
          pos = 1 - 2 * smoothstep(k);
          vel = -(6 * k * (1 - k)) / 0.13;
        } else {
          pos = -1 + Math.sin((u - 0.65) * 10) * 0.05;
        }
        // Subtle irrational modulation so consecutive cycles never feel mechanical
        pos = pos * (0.92 + 0.08 * Math.sin(t * 0.27));
        const hop = -2.4 * Math.exp(-(pos * pos) / 0.045) * Math.min(1, Math.abs(vel) * 0.16);
        return { pos, vel, hop };
      };

      // Event state: spray bursts on edge cuts & reactive dock crowd cheer 0.4s later
      let prevCutting = false;
      let burstEnergy = 0;
      let cheerPendingAt = -1;
      let cheerUntil = -1;

      // Frame-time governor & 30fps idle/focus cadence (protects iPhone battery & heat)
      let avgFrameMs = 16;
      let slowFrames = 0;
      let grassDensity = 1.0;

      const render = (ts) => {
        rafId = 0;
        if (!running || !ready || !bgImg) return;
        if (!lastTs) lastTs = ts;
        const rawMs = ts - lastTs;

        // When calm-on-focus or 45s idle is active, drop cadence to ~30fps
        const idleNow = (ts - lastInteract) > 45000;
        if ((emailFocused || idleNow) && rawMs < 31) {
          rafId = requestAnimationFrame(render);
          return;
        }

        const dt = Math.min(0.05, rawMs / 1000);
        lastTs = ts;
        elapsed += dt;

        // Adaptive blade density governor on slower phones (ignore background tab jumps >120ms)
        if (grassEngine && rawMs > 0 && rawMs < 120 && !(emailFocused || idleNow)) {
          avgFrameMs = avgFrameMs * 0.9 + rawMs * 0.1;
          if (avgFrameMs > 25) {
            if (++slowFrames > 24 && grassDensity > 0.48) {
              grassDensity = grassDensity > 0.72 ? 0.68 : 0.48;
              slowFrames = 0;
            }
          } else {
            slowFrames = Math.max(0, slowFrames - 1);
          }
        }

        // Smoothly damp ambient motion down ~50% when email input is focused or after 45s idle
        const targetScale = (emailFocused || idleNow) ? 0.48 : 1.0;
        motionScale += (targetScale - motionScale) * Math.min(1, dt * 2.2);
        simTime += dt * motionScale;

        const mobile = cw <= 640;
        const tablet = cw > 640 && cw <= 960;
        const posY = mobile ? 0.45 : 0.62;
        const { dx, dy, dw, dh } = coverRect(bgImg, posY);
        const toX = (nx) => dx + nx * dw;
        const toY = (ny) => dy + ny * dh;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cw, ch);
        ctx.drawImage(bgImg, dx, dy, dw, dh);

        // Ultra-slow painted high-altitude cloud wisps drifting left with the unified headwind
        ctx.save();
        for (const cl of cloudWisps) {
          const u = ((cl.u - simTime * cl.speed) % 1 + 1) % 1;
          const cx = -cl.w + u * (cw + cl.w * 2);
          const cy = toY(cl.ny);
          const fade = Math.sin(u * Math.PI);
          ctx.globalAlpha = cl.alpha * fade;
          ctx.fillStyle = "#faf6ea";
          ctx.beginPath();
          ctx.ellipse(cx, cy, cl.w * 0.5, cl.h * 0.5, -0.04, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // When live WebGL2 Ardia grass is active, extend calm lake water smoothly over the
        // baked sawtooth shoreline so ONLY live bending 3D blades rise against the blue water.
        if (grassEngine) {
          const srcWaterY = Math.round(bgImg.naturalHeight * (mobile ? 0.59 : 0.635));
          const srcWaterH = Math.round(bgImg.naturalHeight * (mobile ? 0.045 : 0.048));
          const dstTop = toY(mobile ? 0.632 : 0.680);
          const dstH = toY(mobile ? 0.690 : 0.742) - dstTop;
          ctx.drawImage(bgImg, 0, srcWaterY, bgImg.naturalWidth, srcWaterH, dx, dstTop, dw, dstH);
        }

        // Fixed open-water sun glitter (stays put relative to viewer, selling forward motion)
        const sunNx = mobile ? 0.63 : 0.72;
        const waterTop = toY(mobile ? 0.525 : 0.555);
        const waterBot = toY(mobile ? 0.648 : 0.695);
        const grassHorizon = toY(mobile ? 0.668 : 0.715);
        const waterH = Math.max(24, waterBot - waterTop);
        ctx.save();
        for (const g of glitters) {
          const pulse = 0.5 + 0.5 * Math.sin(simTime * g.speed + g.phase);
          const gx = toX(sunNx) + g.rx * (mobile ? cw * 0.42 : dw * 0.2) + Math.sin(simTime * 0.45 + g.phase) * 4;
          const gy = waterTop + g.ry * waterH;
          ctx.globalAlpha = 0.14 + pulse * 0.24;
          ctx.fillStyle = pulse > 0.65 ? "#fff9e6" : "#e9f2e6";
          ctx.beginPath();
          ctx.ellipse(gx, gy, g.w * (mobile ? 0.75 : 1), g.h, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Grounded Lauderdale Landing dock (wooden pier stays still; water reflection shimmers;
        // crowd figures cheer ~0.4s after each skier edge-cut + spray burst)
        let dockLeft = cw;
        if (dockImg) {
          const dScale = mobile ? (dw / 660) * 0.62 : (dw / 1376) * 1.02;
          const dW = dockImg.naturalWidth * dScale;
          const dH = dockImg.naturalHeight * dScale;
          const dX = mobile ? -dW * 0.14 : toX(0.908);
          const dY = toY(mobile ? 0.468 : 0.515);
          if (!mobile) dockLeft = dX;

          // Subtle shimmering water reflection beneath the grounded wooden pilings
          ctx.save();
          const refY = dY + dH * 0.88;
          for (let r = 0; r < 4; r++) {
            const shim = Math.sin(simTime * (1.8 + r * 0.45) + r * 1.7) * 3.5;
            ctx.globalAlpha = 0.14 - r * 0.025;
            ctx.fillStyle = r % 2 === 0 ? "#8a7a5c" : "#d8e6de";
            ctx.beginPath();
            ctx.ellipse(dX + dW * (0.28 + r * 0.14) + shim, refY + r * 3.2, dW * (0.22 - r * 0.03), 1.6, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();

          // Reactive crowd cheer bounce (active for ~1.7s starting 0.4s after a skier cut)
          let crowdBounce = 0;
          if (cheerPendingAt > 0 && elapsed >= cheerPendingAt) {
            cheerPendingAt = -1;
            cheerUntil = elapsed + 1.65;
          }
          if (elapsed < cheerUntil) {
            const rem = (cheerUntil - elapsed) / 1.65;
            const env = Math.sin(rem * Math.PI);
            crowdBounce = -Math.abs(Math.sin(elapsed * 11.5)) * 2.8 * env * motionScale;
          }

          const splitSrcY = Math.round(dockImg.naturalHeight * 0.52);
          const splitDstH = dH * 0.52;
          ctx.save();
          if (mobile) {
            ctx.translate(dX + dW, dY);
            ctx.scale(-1, 1);
          } else {
            ctx.translate(dX, dY);
          }
          // Upper half: cheering people (bouncing gently on skier cuts)
          ctx.drawImage(dockImg, 0, 0, dockImg.naturalWidth, splitSrcY, 0, crowdBounce, dW, splitDstH);
          // Lower half: rock-solid wooden pier (never floats!)
          ctx.drawImage(
            dockImg,
            0,
            splitSrcY,
            dockImg.naturalWidth,
            dockImg.naturalHeight - splitSrcY,
            0,
            splitDstH - 0.5,
            dW,
            dH - splitDstH + 0.5,
          );
          ctx.restore();
        }

        // ---- Layout-measured open-water focal pocket (zero UI collisions) ----
        const baseUnit = mobile ? dw / 760 : dw / 1376;
        let rigScale = 1;
        let ropeFactor = 1;
        let pocketLeft;
        let pocketRight;
        let pocketTop;
        let pocketBottom;

        if (mobile) {
          pocketLeft = 26;
          pocketRight = cw - 24;
          pocketTop = waterTop + 6;
          pocketBottom = Math.min(grassHorizon - 10, (uiRects.measured ? uiRects.actionsTop - 16 : grassHorizon - 10));
        } else if (tablet) {
          pocketLeft = Math.max(36, cw * 0.14);
          pocketRight = Math.min(cw - 36, dockLeft - 80);
          pocketTop = waterTop + 10;
          pocketBottom = grassHorizon - 12;
        } else {
          pocketLeft = Math.max(cw * 0.48, (uiRects.measured ? uiRects.leftColRight + 28 : cw * 0.50));
          pocketRight = Math.min(cw - 24, dockLeft - 92);
          pocketTop = Math.max(waterTop + 8, (uiRects.measured ? uiRects.cardBottom + 16 : waterTop + 8));
          pocketBottom = grassHorizon - 10;
          // Ensure a clean pocket even on shorter viewports
          if (pocketBottom - pocketTop < 64) pocketTop = Math.max(waterTop + 4, pocketBottom - 84);
          if (pocketRight - pocketLeft < 300) pocketLeft = Math.max(cw * 0.42, pocketRight - 360);
        }

        const pocketW = Math.max(220, pocketRight - pocketLeft);
        const pocketCenterX = pocketLeft + pocketW * (mobile ? 0.52 : 0.50);
        const pocketCenterY = pocketTop + Math.max(26, pocketBottom - pocketTop) * (mobile ? 0.50 : 0.46);

        let boatW = boatImg ? boatImg.naturalWidth * baseUnit * (mobile ? 1.04 : 0.98) : 116;
        let boatH = boatImg ? boatImg.naturalHeight * baseUnit * (mobile ? 1.04 : 0.98) : 58;
        let skierW = skierImg ? skierImg.naturalWidth * baseUnit * (mobile ? 0.98 : 0.92) : 84;
        let skierH = skierImg ? skierImg.naturalHeight * baseUnit * (mobile ? 0.98 : 0.92) : 64;
        let ropeLen = mobile ? Math.min(dw * 0.31, 148) : Math.min(dw * 0.175, 232);

        // Fit inside pocket: shorten rope first (foreshortening down to 0.78x), then scale rig
        const neededW = skierW * 0.57 + ropeLen + boatW * 0.56 + 24;
        if (neededW > pocketW) {
          const minRope = ropeLen * 0.78;
          const availForRope = pocketW - (skierW * 0.57 + boatW * 0.56 + 24);
          if (availForRope >= minRope) {
            ropeLen = availForRope;
          } else {
            ropeFactor = 0.78;
            ropeLen = minRope;
            rigScale = Math.max(0.72, pocketW / (skierW * 0.57 + ropeLen + boatW * 0.56 + 24));
            boatW *= rigScale; boatH *= rigScale;
            skierW *= rigScale; skierH *= rigScale;
            ropeLen *= rigScale;
          }
        }

        // One-time-per-session calm entrance glide (~2.4s ease-out), then held in pocket forever
        const enterProg = seenBefore ? 1 : Math.min(1, elapsed / 2.4);
        const enterEase = 1 - (1 - enterProg) ** 3;
        const enterOffsetX = -(1 - enterEase) * (mobile ? 64 : 112);

        // Boat (calmer anchor so athlete leads): chop bob + subtle pitch + slow ~17s throttle surge
        const surge = Math.sin(simTime * 0.37) * (mobile ? 3.5 : 6.5) * motionScale;
        const bob = (Math.sin(simTime * 2.18) * 1.6 + Math.sin(simTime * 4.73) * 0.4) * motionScale;
        const pitch = Math.sin(simTime * 2.18 - 0.6) * 0.012 * motionScale;

        const rigSpan = skierW * 0.57 + ropeLen + boatW * 0.56;
        const rigLeftX = pocketCenterX - rigSpan * 0.5 + enterOffsetX + surge;
        const boatCenterX = rigLeftX + skierW * 0.57 + ropeLen + boatW * 0.06;
        const boatX = boatCenterX - boatW * 0.5;
        const boatY = pocketCenterY - boatH * 0.62 + bob;

        // Tow tower anchor on boat
        const towerX = boatX + boatW * 0.44;
        const towerY = boatY + boatH * 0.07;

        // Skier lead slalom carve on EXACT constant-length arc around tow tower
        const slalom = evalSlalom(simTime);
        const isCutting = Math.abs(slalom.vel) > 3.2;
        if (isCutting && !prevCutting && enterProg > 0.7) {
          burstEnergy = 1.0;
          cheerPendingAt = elapsed + 0.4;
        }
        prevCutting = isCutting;
        burstEnergy = Math.max(0, burstEnergy - dt * 1.6);

        const baseRopeAngle = mobile ? 0.13 : 0.14;
        const carveArc = slalom.pos * (mobile ? 0.072 : 0.082) * motionScale;
        const ropeAngle = baseRopeAngle + carveArc;
        const handX = towerX - Math.cos(ropeAngle) * ropeLen;
        const handY = towerY + Math.sin(ropeAngle) * ropeLen + slalom.hop * motionScale;
        const skierX = handX - skierW * 0.57;
        const skierY = handY - skierH * 0.34;
        const skierTilt = (-0.018 + slalom.pos * 0.048 + Math.max(-1, Math.min(1, slalom.vel * 0.08)) * 0.024) * motionScale;

        // ---- Fixed-shape, streaming-texture V-wake + local water corridor (sells forward speed!) ----
        const sternX = boatX + boatW * 0.09;
        const sternY = boatY + boatH * 0.80;
        const bowX = boatX + boatW * 0.94;
        const bowY = boatY + boatH * 0.78;
        const wakeLen = Math.min(boatW * 2.65, Math.max(150, sternX - (mobile ? 8 : Math.max(24, pocketLeft - 90))));
        const streamSpeed = (mobile ? 96 : 148) * motionScale;

        ctx.save();
        // Local water-surface slip streaks inside wake corridor only (fade before shore & hills)
        for (const st of flowStreaks) {
          const u = ((st.phase + (simTime * streamSpeed * st.speed) / (wakeLen + boatW * 0.9)) % 1 + 1) % 1;
          const sx = bowX + 12 - u * (wakeLen + boatW * 1.05);
          const corridorSpread = 8 + u * (mobile ? 18 : 26);
          const sy = sternY + st.row * corridorSpread;
          if (sy < waterTop + 4 || sy > grassHorizon - 6) continue;
          const env = Math.sin(u * Math.PI) * (1 - Math.abs(st.row) * 0.55);
          ctx.globalAlpha = 0.20 * env;
          ctx.fillStyle = "#eaf5f0";
          ctx.beginPath();
          ctx.ellipse(sx, sy, st.len * (0.65 + u * 0.5), st.thick, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        // Two fixed tapered V-wake ribbons streaming painted foam strokes rearward
        const wakeArms = [
          { dyEnd: -(mobile ? 10 : 14), alpha: 0.56 },
          { dyEnd: (mobile ? 15 : 22), alpha: 0.68 },
        ];
        for (const arm of wakeArms) {
          const grad = ctx.createLinearGradient(sternX, sternY, sternX - wakeLen, sternY + arm.dyEnd);
          grad.addColorStop(0, `rgba(252, 251, 245, ${(arm.alpha * 0.88).toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(240, 248, 244, ${(arm.alpha * 0.52).toFixed(3)})`);
          grad.addColorStop(1, "rgba(240, 248, 244, 0)");
          ctx.strokeStyle = grad;
          ctx.lineWidth = mobile ? 3.8 : 5.2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(sternX, sternY);
          ctx.quadraticCurveTo(
            sternX - wakeLen * 0.48,
            sternY + arm.dyEnd * 0.42,
            sternX - wakeLen,
            sternY + arm.dyEnd,
          );
          ctx.stroke();

          // Streaming painted foam crests flowing rapidly rearward along each fixed wake arm
          for (let k = 0; k < 8; k++) {
            const u = (((k / 8) + (simTime * streamSpeed) / wakeLen) % 1 + 1) % 1;
            const fx = sternX - u * wakeLen;
            const fy = sternY + arm.dyEnd * (0.42 * 2 * (1 - u) * u + u * u);
            if (fy > grassHorizon - 5) continue;
            const env = Math.sin(u * Math.PI);
            ctx.globalAlpha = 0.72 * env * (1 - u * 0.3);
            ctx.fillStyle = "#fdfcf6";
            ctx.beginPath();
            ctx.ellipse(fx, fy, (mobile ? 9 : 14) * (0.55 + u * 0.65), (mobile ? 1.7 : 2.3) * (1 - u * 0.22), arm.dyEnd / wakeLen, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Pulsing white bow-wave crescent at the boat's bow
        const bowPulse = 1 + Math.sin(simTime * 7.2) * 0.1 * motionScale;
        ctx.globalAlpha = 0.82;
        ctx.fillStyle = "#fbf9f1";
        ctx.beginPath();
        ctx.ellipse(bowX - 2, bowY, (mobile ? 7 : 10) * bowPulse, (mobile ? 2.4 : 3.2) * bowPulse, -0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Fast event-driven rooster-tail spray (light continuous trail + strong burst on edge cuts)
        const sprayRate = burstEnergy > 0.15 ? 0.022 : 0.044;
        spawnAcc += dt * motionScale;
        while (spawnAcc >= sprayRate) {
          spawnAcc -= sprayRate;
          const boost = 1 + burstEnergy * 0.85;
          const speedBase = mobile ? 92 : 148;
          const count = burstEnergy > 0.25 ? 2 : 1;
          for (let k = 0; k < count; k++) {
            addDab(
              skierX + skierW * 0.14 + (Math.random() - 0.5) * 4,
              skierY + skierH * 0.83 + (Math.random() - 0.5) * 3,
              -(speedBase + Math.random() * (mobile ? 62 : 98)) * boost,
              -(14 + Math.random() * 28) * boost + slalom.pos * 6,
              (mobile ? 4.8 : 6.8) * (0.85 + Math.random() * 0.55) * boost,
              (mobile ? 1.5 : 2.0) * (0.85 + Math.random() * 0.4),
              -0.24 + (Math.random() - 0.5) * 0.26,
              0.36 + Math.random() * 0.24,
              0,
            );
          }
          // Crisp stern froth stroke
          addDab(
            sternX + (Math.random() - 0.5) * 4,
            sternY + (Math.random() - 0.5) * 3,
            -(speedBase * 0.88 + Math.random() * 44),
            (Math.random() - 0.5) * 12,
            (mobile ? 7 : 11) + Math.random() * 5,
            (mobile ? 1.6 : 2.1),
            (Math.random() - 0.5) * 0.12,
            0.52 + Math.random() * 0.28,
            1,
          );
        }

        ctx.save();
        for (let i = 0; i < MAX_DABS; i++) {
          const d = dabs[i];
          if (d.life <= 0) continue;
          d.life -= dt;
          if (d.life <= 0) continue;
          const u = 1 - d.life / d.maxLife;
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          if (d.kind === 0) d.vy += 58 * dt;
          d.vx *= 0.965;
          if (d.y > grassHorizon - 4) continue;
          ctx.globalAlpha = (1 - u) * (1 - u) * (d.kind === 0 ? 0.88 : 0.62);
          ctx.fillStyle = d.kind === 0 ? "#fcfaf2" : "#eef6f2";
          ctx.beginPath();
          ctx.ellipse(d.x, d.y, d.rx * (1 + u * 0.55), d.ry * (1 - u * 0.15), d.rot, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Taut tow rope (subtle tension shimmer, NEVER slack/saggy!) + Boat + Adaptive Sit-Skier
        ctx.save();
        ctx.strokeStyle = "#f4e8b4";
        ctx.lineWidth = mobile ? 1.7 : 2.0;
        ctx.lineCap = "round";
        const hum = Math.sin(simTime * 19.0) * 0.45 * motionScale;
        ctx.beginPath();
        ctx.moveTo(handX, handY);
        ctx.quadraticCurveTo((handX + towerX) * 0.5, (handY + towerY) * 0.5 + 0.6 + hum, towerX, towerY);
        ctx.stroke();

        if (boatImg) {
          ctx.save();
          ctx.translate(boatX + boatW * 0.5, boatY + boatH * 0.5);
          ctx.rotate(pitch);
          ctx.drawImage(boatImg, -boatW * 0.5, -boatH * 0.5, boatW, boatH);
          ctx.restore();
        }
        if (skierImg) {
          ctx.save();
          ctx.translate(skierX + skierW * 0.5, skierY + skierH * 0.65);
          ctx.rotate(skierTilt);
          ctx.drawImage(skierImg, -skierW * 0.5, -skierH * 0.65, skierW, skierH);
          ctx.restore();
        }
        ctx.restore();

        // One-time-per-session dawn warmth lift
        const dawnAlpha = (!seenBefore && elapsed < 3.0) ? Math.max(0, 1 - elapsed / 2.8) : 0;
        const dawnEase = dawnAlpha * dawnAlpha;
        if (dawnEase > 0.001) {
          ctx.save();
          ctx.globalCompositeOperation = "multiply";
          ctx.fillStyle = `rgba(176, 172, 206, ${(dawnEase * 0.52).toFixed(3)})`;
          ctx.fillRect(0, 0, cw, ch);
          ctx.restore();
        }

        // Render Ardia.dev-style 3D WebGL2 instanced grass (headwind synced + calm on focus + adaptive density)
        if (grassEngine) {
          grassEngine.render(simTime, dt, grassHorizon, mobile, dawnEase, motionScale, grassDensity);
        }

        rafId = requestAnimationFrame(render);
      };

      const start = () => {
        if (!ready || !heroVisible || document.hidden || still.matches) return;
        if (!running) {
          running = true;
          lastTs = performance.now();
          rafId = requestAnimationFrame(render);
        }
      };
      const stop = () => {
        running = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      };

      const onPointer = (e) => {
        if (!grassEngine) return;
        const r = heroCanvas.getBoundingClientRect();
        grassEngine.pushPointer(e.clientX - r.left, e.clientY - r.top);
      };
      hero.addEventListener("pointermove", onPointer, { passive: true });
      hero.addEventListener("pointerdown", onPointer, { passive: true });
      hero.addEventListener("pointerleave", () => grassEngine?.clearPointer(), { passive: true });
      hero.addEventListener("pointerup", () => grassEngine?.clearPointer(), { passive: true });
      hero.addEventListener("pointercancel", () => grassEngine?.clearPointer(), { passive: true });
      new IntersectionObserver(([e]) => {
        heroVisible = e.isIntersecting;
        if (heroVisible) start();
        else stop();
      }, { rootMargin: "120px" }).observe(hero);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) stop();
        else start();
      });
      new ResizeObserver(resize).observe(hero);

      bgSrc = pickCleanSrc();
      Promise.all([
        loadImg(bgSrc),
        loadImg("/images/asnm-paint/asnm-sprite-skier.webp"),
        loadImg("/images/asnm-paint/asnm-sprite-boat.webp"),
        loadImg("/images/asnm-paint/asnm-sprite-dock.webp"),
      ]).then(([bg, sk, bt, dk]) => {
        if (!bg || !sk || !bt || still.matches) return;
        bgImg = bg; skierImg = sk; boatImg = bt; dockImg = dk;
        resize();
        ready = true;
        hero.classList.add("is-live");
        if (grassEngine) hero.classList.add("is-grass");
        start();
      });
    }
  }

  /* ---- ASNM v6.2: World-Synced Living Atmosphere in #try Plate ---------- */
  const plateFx = document.querySelector(".asnm-plate__fx");
  if (plate && plateFx && !still.matches) {
    const pctx = plateFx.getContext("2d");
    if (pctx) {
      let pw = 0;
      let ph = 0;
      let pdpr = 1;
      let pVisible = false;
      let praf = 0;
      let pLast = 0;

      const motes = Array.from({ length: 36 }, (_, i) => ({
        x: Math.random(),
        y: Math.random(),
        s: 0.6 + (i % 5) * 0.28,
        phase: Math.random() * Math.PI * 2,
        vx: (Math.random() - 0.5) * 0.015,
        vy: 0.012 + Math.random() * 0.022,
      }));

      const resizePlate = () => {
        const r = plateFx.getBoundingClientRect();
        pdpr = Math.min(window.devicePixelRatio || 1, 2);
        pw = Math.max(1, Math.round(r.width));
        ph = Math.max(1, Math.round(r.height));
        plateFx.width = Math.round(pw * pdpr);
        plateFx.height = Math.round(ph * pdpr);
      };

      const drawPlate = (ts) => {
        praf = 0;
        if (!pVisible || document.hidden || still.matches) return;
        if (!pLast) pLast = ts;
        const dt = Math.min(0.05, (ts - pLast) / 1000);
        pLast = ts;
        const world = plate.dataset.world || "town";

        pctx.setTransform(pdpr, 0, 0, pdpr, 0, 0);
        pctx.clearRect(0, 0, pw, ph);

        for (const m of motes) {
          if (world === "alpine") {
            m.y = (m.y + m.vy * 1.45 * dt) % 1;
            m.x = (m.x + (0.014 + Math.sin(ts * 0.0012 + m.phase) * 0.01) * dt + 1) % 1;
          } else if (world === "lake") {
            m.x = (m.x + (0.012 + m.vx) * dt + 1) % 1;
            m.y = (m.y - m.vy * 0.25 * dt + 1) % 1;
          } else {
            m.x = (m.x + Math.sin(ts * 0.0007 + m.phase) * 0.012 * dt + 1) % 1;
            m.y = (m.y - m.vy * 0.42 * dt + 1) % 1;
          }

          const px = m.x * pw;
          const py = m.y * ph;
          const twinkle = 0.45 + 0.55 * Math.sin(ts * 0.0018 + m.phase);

          pctx.save();
          if (world === "alpine") {
            pctx.globalAlpha = 0.35 + twinkle * 0.45;
            pctx.fillStyle = "#ffffff";
            pctx.beginPath();
            pctx.arc(px, py, 1.8 * m.s, 0, Math.PI * 2);
            pctx.fill();
          } else if (world === "lake") {
            pctx.globalAlpha = 0.2 + twinkle * 0.28;
            pctx.fillStyle = m.y > 0.55 ? "#eef8f6" : "#fff7dc";
            pctx.beginPath();
            pctx.ellipse(px, py, 6.5 * m.s, 2.2 * m.s, 0, 0, Math.PI * 2);
            pctx.fill();
          } else if (world === "meadow") {
            pctx.globalAlpha = 0.24 + twinkle * 0.36;
            pctx.fillStyle = "#fff1b8";
            pctx.beginPath();
            pctx.ellipse(px, py, 3.6 * m.s, 2.0 * m.s, 0.4, 0, Math.PI * 2);
            pctx.fill();
          } else {
            pctx.globalAlpha = 0.22 + twinkle * 0.34;
            pctx.fillStyle = "#ffe4a8";
            pctx.beginPath();
            pctx.arc(px, py, 2.4 * m.s, 0, Math.PI * 2);
            pctx.fill();
          }
          pctx.restore();
        }
        praf = requestAnimationFrame(drawPlate);
      };

      const startPlate = () => {
        if (!pVisible || document.hidden || still.matches || praf) return;
        pLast = performance.now();
        praf = requestAnimationFrame(drawPlate);
      };
      const stopPlate = () => {
        if (praf) { cancelAnimationFrame(praf); praf = 0; }
      };

      new ResizeObserver(resizePlate).observe(plate);
      resizePlate();
      new IntersectionObserver(
        ([e]) => {
          pVisible = e.isIntersecting;
          if (pVisible) startPlate();
          else stopPlate();
        },
        { rootMargin: "120px" },
      ).observe(plate);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) stopPlate();
        else startPlate();
      });
    }
  }
})();
