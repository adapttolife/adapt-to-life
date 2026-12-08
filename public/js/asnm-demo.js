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

  /* ---- Lauderdale Lakes hero: the directory's v14 WebGL2 oil-painted lake ---- */
  // The engine paints its own sunrise, sit-skier, boat, dock and grass. It
  // fails soft: without WebGL2, on Save-Data or on reduced motion the posters
  // stay, and the dawn poster lifts to the day one.
  const worldCanvas = document.querySelector(".asnm-hero__world");
  if (hero && worldCanvas && !still.matches) {
    try {
      if (sessionStorage.getItem("asnm_hero_seen") === "1") hero.classList.add("is-seen");
    } catch {}
    const saveData = Boolean(navigator.connection && navigator.connection.saveData);
    const engine = document.querySelector('link[rel="modulepreload"][href^="/js/asnm-hero-world.js"]');
    if (saveData || !engine) {
      hero.classList.add("is-fallback");
    } else {
      const fallback = () => hero.classList.add("is-fallback");
      const fallbackTimer = setTimeout(() => {
        if (!hero.classList.contains("is-live")) fallback();
      }, 3500);
      requestAnimationFrame(() => {
        import(engine.href)
          .then((mod) =>
            mod.mountHeroWorld(hero, worldCanvas, {
              manifestUrl: "/images/asnm-paint/asnm-v14-cast.json",
              atlasUrl: "/images/asnm-paint/asnm-v14-cast.webp",
            }),
          )
          .then((inst) => {
            clearTimeout(fallbackTimer);
            if (!inst) fallback();
          })
          .catch((err) => {
            clearTimeout(fallbackTimer);
            fallback();
            console.warn("hero-world unavailable:", err);
          });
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
