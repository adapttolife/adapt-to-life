/* Paper edge: brings a burned hero edge to life (ember breath + rising sparks).
   The still is the default in CSS. This only ADDS motion, and only when the
   reader has not asked for less: no prefers-reduced-motion, no Save-Data.
   Motion holds while the edge is off screen or the tab is hidden.
   Only transform and opacity animate; there is no per-frame script. */
(function () {
  "use strict";
  var edges = document.querySelectorAll(".paper-edge.pe-burn");
  if (!edges.length || !("IntersectionObserver" in window)) return;
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  var conn =
    navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  // One check for both: asked for less motion, or for less data.
  function still() {
    return calm.matches || !!(conn && conn.saveData);
  }
  if (still()) return;

  // A small seeded generator, so a page looks the same on every visit.
  function rng(seed) {
    return function () {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function light(edge, n) {
    var box = edge.querySelector(".pe-sparks");
    if (!box || box.childElementCount) return;
    var w = window.innerWidth;
    var count = w < 600 ? 7 : w < 1200 ? 10 : 14;
    var tall = box.clientHeight || 200;
    var r = rng(7919 * (n + 1));
    var frag = document.createDocumentFragment();
    for (var i = 0; i < count; i++) {
      var s = document.createElement("span");
      var star = i % 5 === 3;
      var dot = star ? 5 + r() * 3 : 1.5 + r() * 2;
      var dur = 4.5 + r() * 4.5;
      var rise = tall * (0.38 + r() * 0.54);
      s.className = "pe-spark" + (star ? " pe-star" : r() < 0.3 ? " pe-cool" : "");
      // spread evenly with jitter, so sparks never bunch in one corner
      s.style.setProperty(
        "--x",
        (((i + 0.15 + r() * 0.7) / count) * 100).toFixed(2) + "%",
      );
      s.style.setProperty("--y", (r() * 16).toFixed(1) + "px");
      s.style.setProperty("--s", (star ? dot : dot * 3).toFixed(1) + "px");
      s.style.setProperty("--d", dur.toFixed(2) + "s");
      s.style.setProperty("--dl", (-r() * dur).toFixed(2) + "s");
      s.style.setProperty("--r", rise.toFixed(0) + "px");
      s.style.setProperty(
        "--dx",
        ((r() < 0.5 ? -1 : 1) * (12 + r() * 34)).toFixed(0) + "px",
      );
      s.style.setProperty("--w", (6 + r() * 8).toFixed(1) + "px");
      s.style.setProperty("--sw", (1.6 + r() * 1.8).toFixed(2) + "s");
      var i1 = document.createElement("i");
      i1.appendChild(document.createElement("b"));
      s.appendChild(i1);
      frag.appendChild(s);
    }
    box.appendChild(frag);
    edge.classList.add("is-live");
  }

  // Visible = the painted strip or its spark column is on screen, with no
  // margin. The zero height anchor itself never counts.
  var shown = new WeakMap();
  function sync(edge) {
    var on = (shown.get(edge) || 0) > 0 && !document.hidden;
    if (on) edge.removeAttribute("data-pe-paused");
    else edge.setAttribute("data-pe-paused", "");
  }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      var edge = e.target.closest(".paper-edge");
      var was = e.target.__peIn === true;
      if (was !== e.isIntersecting) {
        e.target.__peIn = e.isIntersecting;
        shown.set(edge, (shown.get(edge) || 0) + (e.isIntersecting ? 1 : -1));
      }
      if (e.isIntersecting)
        light(edge, Array.prototype.indexOf.call(edges, edge));
      sync(edge);
    });
  });
  Array.prototype.forEach.call(edges, function (edge) {
    edge.setAttribute("data-pe-paused", "");
    var strip = edge.querySelector(".pe-strip");
    var sparks = edge.querySelector(".pe-sparks");
    if (strip) io.observe(strip);
    if (sparks) io.observe(sparks);
  });
  document.addEventListener("visibilitychange", function () {
    Array.prototype.forEach.call(edges, sync);
  });
  // If the reader turns on reduced motion or Save-Data mid visit, go back
  // to the still for good.
  var stop = function () {
    if (!still()) return;
    io.disconnect();
    Array.prototype.forEach.call(edges, function (edge) {
      edge.classList.remove("is-live");
      edge.setAttribute("data-pe-paused", "");
      var box = edge.querySelector(".pe-sparks");
      if (box) box.textContent = "";
    });
  };
  if (calm.addEventListener) calm.addEventListener("change", stop);
  if (conn && conn.addEventListener) conn.addEventListener("change", stop);
})();
