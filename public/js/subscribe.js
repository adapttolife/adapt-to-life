// Shared handler for inline subscribe forms (e.g. the footer field).
// Targets any <form class="js-subscribe" data-source="..."> with an email input
// named "em" and a hidden honeypot named "company". Posts to /api/subscribe.
(function () {
  function init(f) {
    var statusEl = f.querySelector(".foot-sub-msg") || f.querySelector(".form-status");
    var btn = f.querySelector('button[type="submit"]');
    var emEl = f.querySelector('input[name="em"]');
    var hp = f.querySelector('input[name="company"]');
    var source = f.getAttribute("data-source") || "website";
    function setStatus(msg, ok) {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.classList.toggle("is-ok", Boolean(ok && msg));
      statusEl.classList.toggle("is-err", Boolean(!ok && msg));
      if (!f.classList.contains("bp-sub")) {
        statusEl.style.color = ok ? "#7CCF8F" : "#ff9b8a";
      }
    }
    if (emEl) {
      emEl.addEventListener("input", function () {
        if (emEl.getAttribute("aria-invalid") === "true") emEl.removeAttribute("aria-invalid");
      });
    }
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (hp && hp.value) return; // honeypot
      var em = emEl ? emEl.value.trim() : "";
      if (!em) {
        if (emEl) {
          emEl.setAttribute("aria-invalid", "true");
          emEl.focus();
        }
        setStatus("Please enter your email.", false);
        return;
      }
      if (emEl) emEl.removeAttribute("aria-invalid");
      var tokenEl = f.querySelector('[name="cf-turnstile-response"]');
      var token = tokenEl ? tokenEl.value : "";
      if (btn) btn.disabled = true;
      setStatus("", true);
      fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ em: em, source: source, cf_token: token }),
      })
        .then(function (r) {
          return r.json().catch(function () {
            return { ok: r.ok };
          });
        })
        .then(function (d) {
          if (d && d.ok) {
            f.reset();
            setStatus(
              d.confirm
                ? "Almost done. Check your inbox and tap the button in our email to confirm."
                : d.existing
                  ? "You’re already on the list. Thanks for being here."
                  : "You’re in. Watch your inbox.",
              true,
            );
          } else {
            setStatus(
              (d && d.error) || "Something went wrong. Email hello@adapttolife.org.",
              false,
            );
          }
        })
        .catch(function () {
          setStatus("Network error. Email hello@adapttolife.org.", false);
        })
        .then(function () {
          if (btn) btn.disabled = false;
        });
    });
  }
  document.querySelectorAll("form.js-subscribe").forEach(init);
})();
