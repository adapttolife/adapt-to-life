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
  if (calm.matches || (conn && conn.saveData)) return;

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

  var seen = new WeakMap();
  function sync(edge) {
    var on = seen.get(edge) && !document.hidden;
    if (on) edge.removeAttribute("data-pe-paused");
    else edge.setAttribute("data-pe-paused", "");
  }
  var io = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (e) {
        seen.set(e.target, e.isIntersecting);
        if (e.isIntersecting)
          light(e.target, Array.prototype.indexOf.call(edges, e.target));
        sync(e.target);
      });
    },
    { rootMargin: "120px 0px" },
  );
  Array.prototype.forEach.call(edges, function (edge) {
    edge.setAttribute("data-pe-paused", "");
    io.observe(edge);
  });
  document.addEventListener("visibilitychange", function () {
    Array.prototype.forEach.call(edges, sync);
  });
  // If the reader turns on reduced motion mid visit, go back to the still.
  var stop = function () {
    if (!calm.matches) return;
    Array.prototype.forEach.call(edges, function (edge) {
      edge.classList.remove("is-live");
      var box = edge.querySelector(".pe-sparks");
      if (box) box.textContent = "";
      io.unobserve(edge);
    });
  };
  if (calm.addEventListener) calm.addEventListener("change", stop);
})();
