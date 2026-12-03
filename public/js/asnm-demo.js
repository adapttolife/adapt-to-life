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

  /* ---- ASNM v6.2: Living Hero Lake & Meadow Canvas ---------------------- */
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
      let startTs = 0;
      let lastTs = 0;
      let elapsed = 0;
      let spawnAcc = 0;
      let ptrX = -9999;
      let ptrY = -9999;
      let ptrActive = 0;

      // Deterministic painterly meadow blades & wildflowers for breeze motion
      const meadowPalette = [
        "#6e8b42", "#5d7a36", "#7d984c", "#4f6b2e",
        "#6e8b42", "#5d7a36", "#7d984c",
        "#e8b838", "#a494cc", "#d88ca4", "#f4f0e4",
      ];
      const blades = Array.from({ length: 56 }, (_, i) => {
        const s = Math.sin(i * 12.9898) * 43758.5453;
        const r1 = s - Math.floor(s);
        const s2 = Math.sin((i + 19) * 78.233) * 43758.5453;
        const r2 = s2 - Math.floor(s2);
        const isFlower = i % 4 === 0;
        return {
          u: (i + 0.15 + r1 * 0.7) / 56,
          yOff: r2,
          h: isFlower ? 0.55 + r1 * 0.55 : 0.4 + r2 * 0.45,
          w: isFlower ? 3.5 + r2 * 3.5 : 3 + r1 * 2.5,
          phase: r1 * Math.PI * 2,
          speed: 1.15 + r2 * 0.65,
          color: isFlower
            ? meadowPalette[7 + (i % 4)]
            : meadowPalette[i % 7],
          isFlower,
        };
      });

      // Shimmering sunlit water dabs under the sun
      const glitters = Array.from({ length: 18 }, (_, i) => {
        const a = Math.sin(i * 41.7) * 10000;
        const b = Math.sin(i * 93.1) * 10000;
        return {
          rx: (a - Math.floor(a)) - 0.5,
          ry: (b - Math.floor(b)),
          w: 14 + (i % 5) * 6,
          h: 3.2 + (i % 3) * 1.1,
          phase: i * 0.9,
          speed: 0.7 + (i % 4) * 0.28,
        };
      });

      // Ring buffer for impressionist oil-dab spray & wake particles
      const MAX_DABS = 96;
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

      const resize = () => {
        const rect = heroCanvas.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        cw = Math.max(1, Math.round(rect.width));
        ch = Math.max(1, Math.round(rect.height));
        heroCanvas.width = Math.round(cw * dpr);
        heroCanvas.height = Math.round(ch * dpr);
        const want = pickCleanSrc();
        if (want !== bgSrc) {
          bgSrc = want;
          loadImg(want).then((im) => { if (im) bgImg = im; });
        }
      };

      const coverRect = (im, posY) => {
        const ir = im.naturalWidth / im.naturalHeight;
        const cr = cw / ch;
        let dw, dh;
        if (cr > ir) {
          dw = cw;
          dh = cw / ir;
        } else {
          dh = ch;
          dw = ch * ir;
        }
        const dx = (cw - dw) * 0.5;
        const dy = (ch - dh) * posY;
        return { dx, dy, dw, dh };
      };

      const render = (ts) => {
        rafId = 0;
        if (!running || !ready || !bgImg) return;
        if (!startTs) { startTs = ts; lastTs = ts; }
        const dt = Math.min(0.05, (ts - lastTs) / 1000);
        lastTs = ts;
        elapsed += dt;
        ptrActive = Math.max(0, ptrActive - dt * 1.4);

        const mobile = cw <= 640;
        const posY = mobile ? 0.45 : 0.62;
        const { dx, dy, dw, dh } = coverRect(bgImg, posY);
        const toX = (nx) => dx + nx * dw;
        const toY = (ny) => dy + ny * dh;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cw, ch);

        // 1. Clean oil-dab Lauderdale Lakes base vista
        ctx.drawImage(bgImg, dx, dy, dw, dh);

        // 2. Shimmering sunlit water reflections under the sun
        const sunNx = mobile ? 0.63 : 0.72;
        const waterTop = toY(mobile ? 0.535 : 0.565);
        const waterBot = toY(mobile ? 0.648 : 0.692);
        const waterH = Math.max(24, waterBot - waterTop);
        ctx.save();
        for (const g of glitters) {
          const pulse = 0.5 + 0.5 * Math.sin(elapsed * g.speed + g.phase);
          const gx = toX(sunNx) + g.rx * (mobile ? cw * 0.42 : dw * 0.2) + Math.sin(elapsed * 0.5 + g.phase) * 8;
          const gy = waterTop + g.ry * waterH;
          ctx.globalAlpha = 0.14 + pulse * 0.24;
          ctx.fillStyle = pulse > 0.65 ? "#fff9e6" : "#e9f2e6";
          ctx.beginPath();
          ctx.ellipse(gx, gy, g.w * (mobile ? 0.75 : 1), g.h, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // 3. Lauderdale Landing dock + subtle cheering bob on shoreline
        if (dockImg) {
          const dScale = mobile ? (dw / 660) * 0.62 : (dw / 1376) * 1.02;
          const dW = dockImg.naturalWidth * dScale;
          const dH = dockImg.naturalHeight * dScale;
          const cheer = Math.sin(elapsed * 2.4) * 0.9;
          ctx.save();
          if (mobile) {
            // Flip horizontally on mobile so the dock extends from the left shore with cheering friends at the tip!
            const dX = -dW * 0.14;
            const dY = toY(0.468);
            ctx.globalAlpha = 0.24;
            ctx.fillStyle = "#5f8c8d";
            ctx.beginPath();
            ctx.ellipse(dX + dW * 0.52, dY + dH * 0.95, dW * 0.42, 2.8, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.translate(dX + dW, dY + cheer * 0.25);
            ctx.scale(-1, 1);
            ctx.drawImage(dockImg, 0, 0, dW, dH);
          } else {
            const dX = toX(0.908);
            const dY = toY(0.515);
            ctx.globalAlpha = 0.24;
            ctx.fillStyle = "#5f8c8d";
            ctx.beginPath();
            ctx.ellipse(dX + dW * 0.48, dY + dH * 0.95, dW * 0.42, 3, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.drawImage(dockImg, dX, dY + cheer * 0.25, dW, dH);
          }
          ctx.restore();
        }

        // 4. Moving ski boat + carving adaptive sit-skier + live taut tow rope + spray
        // Starts right in the prime open-lake sweet spot clear of copy on frame 1!
        const period = mobile ? 20 : 28;
        const p0 = mobile ? 0.45 : 0.62;
        const p = (p0 + elapsed / period) % 1;
        // Soft edge fade when entering left headland or exiting past right dock
        const edgeFade = Math.min(1, p / 0.08, (1 - p) / 0.08);

        const pathStart = mobile ? -0.18 : 0.02;
        const pathEnd = mobile ? 1.24 : 1.04;
        const boatNx = pathStart + p * (pathEnd - pathStart);
        const unit = mobile ? dw / 760 : dw / 1376;

        const boatW = boatImg ? boatImg.naturalWidth * unit * (mobile ? 1.08 : 1.04) : 120;
        const boatH = boatImg ? boatImg.naturalHeight * unit * (mobile ? 1.08 : 1.04) : 60;
        const skierW = skierImg ? skierImg.naturalWidth * unit * (mobile ? 1.02 : 0.98) : 88;
        const skierH = skierImg ? skierImg.naturalHeight * unit * (mobile ? 1.02 : 0.98) : 68;

        const boatBaseY = toY(mobile ? 0.565 : 0.592);
        const bob = Math.sin(elapsed * 2.2) * 1.8;
        const pitch = Math.cos(elapsed * 2.2) * 0.018;
        const boatX = toX(boatNx) - boatW * 0.5;
        const boatY = boatBaseY - boatH * 0.5 + bob;

        // Skier follows behind the boat, carving smoothly across the wake
        const carve = Math.sin(elapsed * 0.95);
        const ropeSpan = mobile ? dw * 0.36 : Math.min(dw * 0.19, 275);
        const skierX = boatX - ropeSpan + Math.cos(elapsed * 0.95) * (mobile ? 5 : 9);
        const skierY = boatBaseY + (mobile ? 16 : 22) - skierH * 0.55 + carve * (mobile ? 6.5 : 10);
        const skierTilt = -0.02 + carve * 0.058;

        // Spawn live Impressionist oil-dab spray behind skier & foam behind boat
        spawnAcc += dt;
        const spawnEvery = 0.048;
        while (spawnAcc >= spawnEvery) {
          spawnAcc -= spawnEvery;
          if (edgeFade > 0.25) {
            // Skier rooster-tail spray dabs
            for (let k = 0; k < 2; k++) {
              addDab(
                skierX + skierW * 0.14 + (Math.random() - 0.5) * 6,
                skierY + skierH * 0.84 + (Math.random() - 0.5) * 4,
                -(28 + Math.random() * 44),
                -(10 + Math.random() * 26) + carve * 8,
                3.5 + Math.random() * 4.5,
                1.8 + Math.random() * 2.2,
                -0.35 + (Math.random() - 0.5) * 0.5,
                0.75 + Math.random() * 0.55,
                0,
              );
            }
            // Boat stern foam wake dabs
            addDab(
              boatX + boatW * 0.08,
              boatY + boatH * 0.84 + (Math.random() - 0.5) * 4,
              -(22 + Math.random() * 24),
              (Math.random() - 0.5) * 9,
              6 + Math.random() * 6,
              2.1 + Math.random() * 1.4,
              (Math.random() - 0.5) * 0.18,
              1.1 + Math.random() * 0.65,
              1,
            );
          }
        }

        // Update & draw spray / wake dabs
        ctx.save();
        for (let i = 0; i < MAX_DABS; i++) {
          const d = dabs[i];
          if (d.life <= 0) continue;
          d.life -= dt;
          if (d.life <= 0) continue;
          const t = 1 - d.life / d.maxLife;
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          if (d.kind === 0) d.vy += 32 * dt; // soft gravity arc on water spray
          d.vx *= 0.985;
          const alpha = (1 - t) * (1 - t) * (d.kind === 0 ? 0.86 : 0.68) * edgeFade;
          ctx.globalAlpha = alpha;
          ctx.fillStyle = d.kind === 0 ? "#fbf9f1" : "#eef6f2";
          ctx.beginPath();
          ctx.ellipse(d.x, d.y, d.rx * (1 + t * 0.7), d.ry * (1 + t * 0.4), d.rot, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Draw live taut tow rope from skier's hands to boat's wake-tower apex
        ctx.save();
        ctx.globalAlpha = edgeFade;
        const handX = skierX + skierW * 0.57;
        const handY = skierY + skierH * 0.34;
        const towerX = boatX + boatW * 0.44;
        const towerY = boatY + boatH * 0.06;
        const midX = (handX + towerX) * 0.5;
        const midY = (handY + towerY) * 0.5 + 3.5 + Math.sin(elapsed * 3.1) * 1.2;
        ctx.strokeStyle = "#f4e8b4";
        ctx.lineWidth = mobile ? 1.7 : 2.1;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(handX, handY);
        ctx.quadraticCurveTo(midX, midY, towerX, towerY);
        ctx.stroke();

        // Draw boat sprite with gentle swell bob & pitch
        if (boatImg) {
          ctx.save();
          ctx.translate(boatX + boatW * 0.5, boatY + boatH * 0.5);
          ctx.rotate(pitch);
          ctx.drawImage(boatImg, -boatW * 0.5, -boatH * 0.5, boatW, boatH);
          ctx.restore();
        }

        // Draw adaptive sit-skier sprite with smooth carving lean
        if (skierImg) {
          ctx.save();
          ctx.translate(skierX + skierW * 0.5, skierY + skierH * 0.65);
          ctx.rotate(skierTilt);
          ctx.drawImage(skierImg, -skierW * 0.5, -skierH * 0.65, skierW, skierH);
          ctx.restore();
        }
        ctx.restore();

        // 5. Ardia-style breeze-swaying foreground meadow grass & wildflowers
        const grassTop = toY(mobile ? 0.67 : 0.715);
        const grassBandH = Math.max(40, ch - grassTop);
        ctx.save();
        for (const b of blades) {
          const bx = b.u * cw;
          const by = grassTop + 14 + b.yOff * (grassBandH * 0.75);
          const bh = Math.min(grassBandH * 0.58, (mobile ? 46 : 62) * b.h);
          let sway =
            Math.sin(bx * 0.011 - elapsed * b.speed + b.phase) * (b.isFlower ? 7.5 : 5.5) +
            Math.sin(elapsed * 0.55 + b.phase) * 2.2;
          // Gentle pointer/touch breeze parting
          if (ptrActive > 0.01) {
            const dist = Math.hypot(bx - ptrX, by - ptrY);
            if (dist < 130) {
              const push = (1 - dist / 130) * ptrActive * 18;
              sway += bx < ptrX ? -push : push;
            }
          }
          ctx.fillStyle = b.color;
          ctx.globalAlpha = b.isFlower ? 0.88 : 0.55;
          ctx.beginPath();
          ctx.moveTo(bx - b.w * 0.5, by);
          ctx.quadraticCurveTo(bx + sway * 0.45 - b.w * 0.3, by - bh * 0.55, bx + sway, by - bh);
          ctx.quadraticCurveTo(bx + sway * 0.45 + b.w * 0.3, by - bh * 0.55, bx + b.w * 0.5, by);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        // 6. Soft dawn-to-morning light veil during the first 2.8s (zero ghosting!)
        if (elapsed < 3.0) {
          const dawnAlpha = Math.max(0, 1 - elapsed / 2.8);
          const ease = dawnAlpha * dawnAlpha;
          ctx.save();
          ctx.globalCompositeOperation = "multiply";
          ctx.fillStyle = `rgba(176, 172, 206, ${(ease * 0.52).toFixed(3)})`;
          ctx.fillRect(0, 0, cw, ch);
          ctx.restore();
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
        const r = heroCanvas.getBoundingClientRect();
        ptrX = e.clientX - r.left;
        ptrY = e.clientY - r.top;
        ptrActive = 1;
      };
      hero.addEventListener("pointermove", onPointer, { passive: true });
      hero.addEventListener("pointerdown", onPointer, { passive: true });

      new IntersectionObserver(
        ([e]) => {
          heroVisible = e.isIntersecting;
          if (heroVisible) start();
          else stop();
        },
        { rootMargin: "120px" },
      ).observe(hero);

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) stop();
        else start();
      });
      still.addEventListener("change", () => {
        if (still.matches) { stop(); hero.classList.remove("is-live"); }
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
        bgImg = bg;
        skierImg = sk;
        boatImg = bt;
        dockImg = dk;
        resize();
        ready = true;
        hero.classList.add("is-live");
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
