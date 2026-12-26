// Lesson shelves ask for their poster photos only when a reader gets near them.
//
// A <video poster> has no lazy loading of its own (loading="lazy" on video is
// Chrome only so far), so every lesson on /ace, /picklr and /selkirk asked for
// its poster as the page opened: about 0.8 to 1.2 MB, thousands of pixels below
// the first screen. The photo waits in data-lazy-poster until then.
//
// The shelf is watched, not each video: a shelf that scrolls sideways clips its
// own videos, so the ones off to the side never count as near.
(function () {
  var shelves = new Map();
  document.querySelectorAll("video[data-lazy-poster]").forEach(function (v) {
    var shelf = v.closest("ul") || v.parentElement;
    if (!shelves.has(shelf)) shelves.set(shelf, []);
    shelves.get(shelf).push(v);
  });

  function show(shelf) {
    shelves.get(shelf).forEach(function (v) {
      if (!v.hasAttribute("data-lazy-poster")) return; // already shown
      v.poster = v.getAttribute("data-lazy-poster");
      v.removeAttribute("data-lazy-poster");
    });
  }

  if (!("IntersectionObserver" in window)) {
    shelves.forEach(function (_, shelf) {
      show(shelf);
    });
    return;
  }
  var io = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        show(e.target);
      });
    },
    { rootMargin: "400px 0px" },
  );
  shelves.forEach(function (_, shelf) {
    io.observe(shelf);
  });
})();
