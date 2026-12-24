// Counts clicks from our pages to a partner's site: a link with data-out tells
// /api/out which link it was, and the visit carries on as normal. The links are
// plain links with their own utm tags, so they work when this does not run.
//
// What is sent is the link's name and the page's path. No cookie, no visitor
// id. src/outbound.js stores it; `cfrun npm run traffic` reads it back.
(function () {
  function count(e) {
    // A middle click opens a tab too; a right click opens a menu.
    if (e.type === "auxclick" && e.button !== 1) return;
    var el = e.target.closest ? e.target : e.target.parentElement;
    var a = el && el.closest("a[data-out]");
    if (!a) return;
    var body = JSON.stringify({
      link: a.getAttribute("data-out"),
      page: location.pathname,
    });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon("/api/out", body)) return;
      fetch("/api/out", { method: "POST", body: body, keepalive: true }).catch(
        function () {},
      );
    } catch (err) {
      /* a counter never gets in the way of a link */
    }
  }
  document.addEventListener("click", count);
  document.addEventListener("auxclick", count);
})();
