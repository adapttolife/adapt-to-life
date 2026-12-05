// Post-gift experience on /thank-you:
// 1. Personalizes greeting if ?name= or ?amount= params are present.
// 2. Ambient Night & Orange court-light canvas in the hero (reduced-motion safe).
// 3. Inline court clip that reveals cleanly once playback begins.
// 4. Live <canvas> Supporter Card generator (9:16 Story & 16:9 Feed) using the
//    official 2026 Adapt To Life mark and live /api/raised?c=wbd progress.
// 5. 1-tap Share (Web Share API with image file when supported), PNG download,
//    Copy link, SMS, Facebook, LinkedIn, and 1-tap EIN / legal name copy.
(function (global) {
  var SHARE_URL = "https://adapttolife.org/donate";
  var SHARE_TEXT =
    "I just supported Chicago Pickleball: Wheelie Big Dills through Adapt To Life. A $15 donation covers an athlete\u2019s night on court.";

  // Official 2026 Adapt To Life icon mark paths (brand/identity/atl-icon.svg, viewBox 0 0 216 196.92).
  var MARK_INK = [
    "M148.86,47.86s-.07.18-.31.05c-2.07-1.18-15.76-10.72-28.27,3.95-.45.53-.94,1.19-.95,1.19-.04.08-.21.02-.22,0-.01-.02-.04-.07-.05-.1-.01-.02-9.12-20.19-9.76-22.01-.14-.39-.49-.64-.9-.65-.93-.01-.15-.02-1.08,0-.41,0-.76.26-.9.64-.94,2.58-13.16,29.9-14,32.04-3.31,8.46-4.7,6.32-14.34,13.95-7.12,5.62-13.53,11.03-17.23,20.97-2.91,7.84-3.53,15.35-2.48,24.09.83,6.97,1.97,11.21.02,15.67-12.78,29.32-23.99,55.89-23.99,55.89-.6,2-2.01,2.99-4.21,2.99H3.49c-2.59,0-3.59-1.28-3.01-3.85,0-.02.01-.05.02-.07L87.11,3.07c.6-1.8,1.9-2.7,3.91-2.7h33.64c2.01,0,3.31.9,3.91,2.7,0,0,19.54,43.22,20.29,44.79Z",
    "M148.86,62.69c0,7.25-5.88,13.13-13.13,13.13s-13.13-5.88-13.13-13.13c0-2.49.69-4.81,1.89-6.79.07-.11.14-.22.21-.33,2.34-3.62,6.41-6.02,11.03-6.02,3.24,0,6.21,1.17,8.5,3.13.54.46,1.04.96,1.5,1.5h0c1.95,2.3,3.12,5.27,3.12,8.5Z",
    "M126.74,77.88c-.79-.93-1.71-1.78-2.88-2.58-.78-.54-19.2-13.11-46.47,9.58-3.79,3.15-7.03,6.78-10.03,12.56-3.33,6.41-4.67,16.59-3.2,23.39.06.29.46.34.59.07l3.64-7.47c2.67-5.48,6.43-10.39,11.16-14.22.6-.49,1.21-.96,1.83-1.4,1.11-.8,2.3-1.41,3.44-2.09,9.77-5.76,20.1-3.43,20.29-3.39-.69,5.29-3.57,14.04.78,21.55,2.23,3.85,6.85,4.16,7.08,4.2,3.76.61,7.52-.97,7.41-1.1.07-.07-.16-.29-.33-.48-1.84-2.15-1.67-3.56-1.72-4.18-.25-3.39,7.46-15.48,8.87-18.53.37-.79,5.2-9.28-.45-15.93Z",
    "M148.48,147.77c-.59-1.31-1.66-2.78-2.68-3.58-1.14-.89-2.38-1.33-3.73-1.72-1.54-.45-6.75-1.07-9.78,1.22-.09.07-.11.19-.07.29,1.36,3.29,1.9,4.81,1.9,8.66,0,.3,0,.6-.01.89-.47,15.53-13.6,27.66-29.24,27.66-10.42,0-18.46-4.41-23.53-12.69,0,0-.55-.86-.55-.86-2.68-4.38-4.47-9.31-4.47-14.82,0-8.88,2.82-15.11,9.11-20.4.08-.07.13-.17.11-.28-1.24-10.95.55-15.38,1.61-18.21.09-.23-.12-.43-.35-.34q-1.8.73-3.28,1.5c-13.53,7.06-22.13,21.39-22.13,37.74,0,19.23,12.41,35.56,29.66,41.42.02,0,.03,0,.04.01,4.4,1.49,9.12,2.3,14.03,2.3.37,0,.74,0,1.11-.01.23,0,.46-.01.68-.02.59-.02,1.18-.06,1.76-.11.01,0,.03,0,.04,0,2.21-.18,4.38-.53,6.48-1.02,19.29-4.55,32.38-21.09,33.97-41.71.2-2.63-.22-4.83-.7-5.9Z",
  ];
  var MARK_ORANGE =
    "M212.58,194.89c-1.94-.81-3.37-1.58-6.6-3.47-3.24-1.89-4.87-3.17-9.21-7.22-.78-.73-4-4.36-5.02-5.67-1.16-1.48-5.28-7.87-6.49-10.05-1.58-2.84-4.58-9.14-5.96-12.51-2.18-5.31-2.54-6.2-3.71-9.28-.68-1.79-1.74-4.39-2.33-5.79-.61-1.41-4.34-8.68-5.47-10.62-1.62-2.79-2.67-4.24-4.51-6.2-1.84-1.94-3.76-3.46-5.36-4.22-1.68-.8-6.14-2.99-11.14-3.03-3.61-.03-6.69.12-9.25.66-2.2.46-8.97,2.49-11.49,3.42-1.12.41-3.08,1.07-4.34,1.46-1.26.39-2.57.82-2.91.95s-1.5.41-2.55.61c-4.99.95-9.63.03-12.79-3.24-6.76-7.01-4.59-19.3-4.54-19.82.04-.43-.08-.49-.19-.33-.05.08-.12.17-.18.27-1.26,2.03-3.68,7.29-4.92,10.68-1.11,2.98-2.23,7.73-2.59,10.85-.48,4.17.51,9.94,2.16,12.74,1.82,3.08,4.27,5.82,7.93,7.22,2.54.97,3.63,1.13,7.54,1.19,3.58.05,6.67-.79,9.55-1.59,2.89-.82,6.57-1.78,9.02-2.71,6.76-2.56,12.16-3.75,16.43-2.47,1.78.53,3.34,1.21,5.07,2.52,2.74,2.09,4.09,4.05,8.24,11.95,2.16,4.1,2.61,4.92,3.12,5.79.29.51,1.06,1.86,1.69,2.98.63,1.12,1.62,2.79,2.2,3.69.58.92,1.6,2.5,2.25,3.54,5.52,8.7,12.72,16.43,19.63,21.05,1.31.88,2.64,1.69,4,2.42,4.85,2.62,10.03,4.33,15.77,5.22.23.04.49.07.76.1,3.2.37,8.91.41,9.29.03.01-.01.02-.03.02-.04,0-.14-1.84-.57-3.1-1.09Z";

  function money(n) {
    return "$" + Math.round(Number(n) || 0).toLocaleString("en-US");
  }

  function cleanName(raw) {
    var s = String(raw || "")
      .replace(/[^a-zA-Z0-9' .-]/g, "")
      .trim()
      .split(/\s+/)[0];
    return s && s.length <= 24 ? s : "";
  }

  function personalizeHero() {
    var params = new URLSearchParams(global.location.search || "");
    var first = cleanName(params.get("name") || params.get("first_name"));
    var amt = Math.round(Number(params.get("amount")) || 0);
    var freq = (params.get("frequency") || "").toLowerCase();

    // Strip donor details from the URL bar and browser history right after reading.
    if (global.location.search && global.history && global.history.replaceState) {
      try {
        global.history.replaceState(null, "", global.location.pathname + (global.location.hash || ""));
      } catch (e) {}
    }

    var title = document.getElementById("tyTitle");
    if (title && first) {
      title.innerHTML =
        "Thank you, " +
        first.replace(/&/g, "&amp;").replace(/</g, "&lt;") +
        ". <em class=\"italic\" style=\"color:var(--orange)\">You kept the crew on court.</em>";
    }
    var lead = document.getElementById("tyLead");
    if (lead && amt > 0) {
      var kind = freq === "monthly" ? " a month" : "";
      lead.textContent =
        "Your " +
        money(amt) +
        kind +
        " gift goes straight to the Hustle & Heart Fund, backing Chicago Pickleball: Wheelie Big Dills on court every week and on the road to the US Open.";
    }
    return first;
  }

  // Warm ambient stadium-light bokeh drift over Night background.
  function startAmbientGlow() {
    var canvas = document.getElementById("tyGlow");
    if (!canvas || !canvas.getContext) return;
    if (global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var ctx = canvas.getContext("2d");
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    var w = 0;
    var h = 0;
    var particles = [];

    function resize() {
      var rect = canvas.getBoundingClientRect();
      w = Math.max(300, rect.width);
      h = Math.max(300, rect.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function seed() {
      particles = [];
      for (var i = 0; i < 24; i++) {
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: 2 + Math.random() * 5,
          vy: 0.16 + Math.random() * 0.32,
          vx: (Math.random() - 0.5) * 0.18,
          phase: Math.random() * Math.PI * 2,
          gold: i % 3 === 0,
        });
      }
    }

    resize();
    seed();
    global.addEventListener("resize", resize);

    var running = true;
    document.addEventListener("visibilitychange", function () {
      running = !document.hidden;
      if (running) requestAnimationFrame(tick);
    });

    function tick(t) {
      if (!running) return;
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        p.y -= p.vy;
        p.x += p.vx + Math.sin(t * 0.0005 + p.phase) * 0.12;
        if (p.y < -20) {
          p.y = h + 20;
          p.x = Math.random() * w;
        }
        var alpha = 0.16 + 0.16 * Math.sin(t * 0.0014 + p.phase);
        var grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4.5);
        grad.addColorStop(0, p.gold ? "rgba(246,190,0," + alpha.toFixed(3) + ")" : "rgba(255,92,57," + alpha.toFixed(3) + ")");
        grad.addColorStop(1, "rgba(15,14,13,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function wireVideo() {
    var vid = document.getElementById("tyVideo");
    if (!vid) return;
    if (global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    vid.addEventListener("playing", function () {
      vid.classList.add("is-playing");
    });
    var p = vid.play && vid.play();
    if (p && p.catch) p.catch(function () {});
  }

  // Supporter Share Card generator (<canvas> 9:16 Story or 16:9 Feed).
  function initSupporterCard(initialName) {
    var canvas = document.getElementById("supporterCard");
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext("2d");

    var state = {
      format: "story", // "story" (1080x1920) | "feed" (1600x900)
      raised: 0,
      goal: 50000,
      donors: 0,
      name: initialName || "",
    };

    function drawRoundedRect(x, y, rw, rh, rad) {
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.lineTo(x + rw - rad, y);
      ctx.quadraticCurveTo(x + rw, y, x + rw, y + rad);
      ctx.lineTo(x + rw, y + rh - rad);
      ctx.quadraticCurveTo(x + rw, y + rh, x + rw - rad, y + rh);
      ctx.lineTo(x + rad, y + rh);
      ctx.quadraticCurveTo(x, y + rh, x, y + rh - rad);
      ctx.lineTo(x, y + rad);
      ctx.quadraticCurveTo(x, y, x + rad, y);
      ctx.closePath();
    }

    function drawLogoMark(x, y, size) {
      if (typeof Path2D === "undefined") return;
      ctx.save();
      ctx.translate(x, y);
      var scale = size / 216;
      ctx.scale(scale, scale);
      ctx.fillStyle = "#F9F7F2";
      for (var i = 0; i < MARK_INK.length; i++) {
        ctx.fill(new Path2D(MARK_INK[i]));
      }
      ctx.fillStyle = "#FF5C39";
      ctx.fill(new Path2D(MARK_ORANGE));
      ctx.restore();
    }

    function render() {
      var story = state.format === "story";
      var W = story ? 1080 : 1600;
      var H = story ? 1920 : 900;
      canvas.width = W;
      canvas.height = H;
      canvas.classList.toggle("is-feed", !story);

      // Night base
      ctx.fillStyle = "#0F0E0D";
      ctx.fillRect(0, 0, W, H);

      // Warm Night & Orange court glow
      var g1 = ctx.createRadialGradient(W * 0.16, H * 0.14, 10, W * 0.16, H * 0.14, W * 0.85);
      g1.addColorStop(0, "rgba(255, 92, 57, 0.28)");
      g1.addColorStop(0.55, "rgba(255, 92, 57, 0.06)");
      g1.addColorStop(1, "rgba(15, 14, 13, 0)");
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, W, H);

      var g2 = ctx.createRadialGradient(W * 0.86, H * 0.84, 10, W * 0.86, H * 0.84, W * 0.65);
      g2.addColorStop(0, "rgba(246, 190, 0, 0.18)");
      g2.addColorStop(1, "rgba(15, 14, 13, 0)");
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, W, H);

      // Subtle architectural pickleball court lines
      ctx.save();
      ctx.strokeStyle = "rgba(249, 247, 242, 0.08)";
      ctx.lineWidth = story ? 3 : 2.5;
      var pad = story ? 56 : 48;
      ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
      ctx.beginPath();
      if (story) {
        ctx.moveTo(pad, H * 0.63);
        ctx.lineTo(W - pad, H * 0.63);
      } else {
        ctx.moveTo(W * 0.6, pad);
        ctx.lineTo(W * 0.6, H - pad);
      }
      ctx.stroke();
      ctx.restore();

      // Top brand lockup
      var left = story ? 96 : 92;
      var topY = story ? 120 : 88;
      drawLogoMark(left, topY, story ? 96 : 74);

      ctx.fillStyle = "#F9F7F2";
      ctx.font = "900 " + (story ? 44 : 34) + "px 'Sofia Sans', system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText("ADAPT TO LIFE", left + (story ? 124 : 96), topY + (story ? 36 : 26));
      ctx.fillStyle = "rgba(249, 247, 242, 0.68)";
      ctx.font = "700 " + (story ? 24 : 20) + "px 'Sofia Sans', system-ui, sans-serif";
      ctx.fillText("HUSTLE & HEART FUND", left + (story ? 124 : 96), topY + (story ? 74 : 56));

      // Main headline
      ctx.textBaseline = "alphabetic";
      var headY = story ? 515 : 342;
      ctx.fillStyle = "#FF5C39";
      ctx.font = "800 " + (story ? 30 : 24) + "px 'Sofia Sans', system-ui, sans-serif";
      ctx.fillText(
        state.name ? state.name.toUpperCase() + " BACKED THE CREW" : "I BACKED THE CREW",
        left,
        headY - (story ? 116 : 86),
      );

      ctx.fillStyle = "#F9F7F2";
      ctx.font = "italic 900 " + (story ? 114 : 84) + "px 'Sofia Sans', system-ui, sans-serif";
      var lh = story ? 118 : 88;
      ctx.fillText("Put an athlete", left, headY);
      ctx.fillStyle = "#F6BE00";
      ctx.fillText("in the game.", left, headY + lh);

      // Supporting line
      ctx.fillStyle = "rgba(249, 247, 242, 0.84)";
      ctx.font = "500 " + (story ? 40 : 30) + "px 'Sofia Sans', system-ui, sans-serif";
      var bodyY = headY + lh + (story ? 92 : 68);
      if (story) {
        ctx.fillText("Keeping Chicago Pickleball:", left, bodyY);
        ctx.fillText("Wheelie Big Dills on court", left, bodyY + 54);
        ctx.fillText("every week and on the road", left, bodyY + 108);
        ctx.fillText("to the US Open.", left, bodyY + 162);
      } else {
        ctx.fillText("Keeping Chicago Pickleball: Wheelie Big Dills", left, bodyY);
        ctx.fillText("on court every week and on the road to the US Open.", left, bodyY + 42);
      }

      // Live progress panel
      var panelX = story ? left : W * 0.635;
      var panelY = story ? 1180 : 176;
      var panelW = story ? W - left * 2 : W - panelX - 88;
      var panelH = story ? 390 : 510;

      drawRoundedRect(panelX, panelY, panelW, panelH, 28);
      ctx.fillStyle = "#171513";
      ctx.fill();
      ctx.strokeStyle = "rgba(249, 247, 242, 0.14)";
      ctx.lineWidth = 2;
      ctx.stroke();

      var px = panelX + (story ? 52 : 42);
      var py = panelY + (story ? 74 : 68);

      // Green live indicator
      ctx.fillStyle = "#4CC38A";
      ctx.beginPath();
      ctx.arc(px + 9, py - 9, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "800 " + (story ? 26 : 22) + "px 'Sofia Sans', system-ui, sans-serif";
      ctx.fillText("RAISING NOW", px + 30, py);

      var hasLive = state.raised > 0;
      var bigNum = hasLive ? money(state.raised) : money(state.goal);
      var subText = hasLive
        ? "toward our " + money(state.goal) + " goal"
        : "goal for the year ahead";
      var pct = hasLive ? Math.max(4, Math.min(100, (state.raised / state.goal) * 100)) : 22;

      ctx.fillStyle = "#F6BE00";
      ctx.font = "italic 900 " + (story ? 104 : 84) + "px 'Sofia Sans', system-ui, sans-serif";
      ctx.fillText(bigNum, px, py + (story ? 114 : 106));

      ctx.fillStyle = "rgba(249, 247, 242, 0.78)";
      ctx.font = "600 " + (story ? 32 : 26) + "px 'Sofia Sans', system-ui, sans-serif";
      ctx.fillText(subText, px, py + (story ? 164 : 152));

      // Progress track + fill
      var barY = py + (story ? 204 : 196);
      var barW = panelW - (story ? 104 : 84);
      var barH = story ? 24 : 20;
      drawRoundedRect(px, barY, barW, barH, barH / 2);
      ctx.fillStyle = "rgba(249, 247, 242, 0.14)";
      ctx.fill();

      drawRoundedRect(px, barY, Math.max(barH, (barW * pct) / 100), barH, barH / 2);
      ctx.fillStyle = "#008300";
      ctx.fill();

      ctx.fillStyle = "rgba(249, 247, 242, 0.72)";
      ctx.font = "600 " + (story ? 28 : 22) + "px 'Sofia Sans', system-ui, sans-serif";
      ctx.fillText(
        "A $15 donation covers an athlete\u2019s night on court.",
        px,
        barY + (story ? 74 : 68),
      );
      if (!story) {
        ctx.fillStyle = "#FF5C39";
        ctx.font = "800 24px 'Sofia Sans', system-ui, sans-serif";
        ctx.fillText("JOIN US AT ADAPTTOLIFE.ORG/DONATE", px, panelY + panelH - 52);
      }

      // Footer CTA strip
      var footY = story ? H - 150 : H - 96;
      ctx.fillStyle = "#FF5C39";
      ctx.fillRect(left, footY - (story ? 58 : 42), story ? 92 : 68, 6);
      ctx.fillStyle = "#F9F7F2";
      ctx.font = "800 " + (story ? 42 : 30) + "px 'Sofia Sans', system-ui, sans-serif";
      ctx.fillText("adapttolife.org/donate", left, footY);
      ctx.fillStyle = "rgba(249, 247, 242, 0.56)";
      ctx.font = "600 " + (story ? 26 : 20) + "px 'Sofia Sans', system-ui, sans-serif";
      ctx.fillText("501(c)(3) Nonprofit  \u00b7  Chicago, IL", left, footY + (story ? 44 : 34));
    }

    // Pull live campaign totals if available.
    if (global.ATLCampaigns && global.ATLCampaigns.raised) {
      global.ATLCampaigns.raised(function (d) {
        if (d && d.raised) {
          state.raised = (Number(d.raised) || 0) + (Number(d.inkind) || 0);
          state.goal = Number(d.goal) || 50000;
          state.donors = Number(d.donors) || 0;
          render();
        }
      }, "wbd");
    }

    // Format toggle
    document.querySelectorAll("[data-card-fmt]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.format = btn.getAttribute("data-card-fmt");
        document.querySelectorAll("[data-card-fmt]").forEach(function (b) {
          b.setAttribute("aria-pressed", b === btn ? "true" : "false");
        });
        render();
      });
    });

    // Optional first-name input
    var nameInput = document.getElementById("cardNameInput");
    if (nameInput) {
      if (state.name) nameInput.value = state.name;
      nameInput.addEventListener("input", function () {
        state.name = cleanName(nameInput.value);
        render();
      });
    }

    function exportBlob(cb) {
      if (canvas.toBlob) {
        canvas.toBlob(cb, "image/png");
      } else {
        cb(null);
      }
    }

    function downloadPng() {
      var a = document.createElement("a");
      a.download = "adapt-to-life-" + state.format + ".png";
      a.href = canvas.toDataURL("image/png");
      a.click();
    }

    var shareStatus = document.getElementById("shareStatus");
    function setShareStatus(msg) {
      if (!shareStatus) return;
      shareStatus.textContent = msg;
    }

    var shareBtn = document.getElementById("shareCardBtn");
    if (shareBtn) {
      shareBtn.addEventListener("click", function () {
        exportBlob(function (blob) {
          var file =
            blob && typeof File !== "undefined"
              ? new File([blob], "adapt-to-life-" + state.format + ".png", {
                  type: "image/png",
                })
              : null;
          if (
            file &&
            navigator.share &&
            navigator.canShare &&
            navigator.canShare({ files: [file] })
          ) {
            navigator
              .share({
                files: [file],
                title: "Adapt To Life",
                text: SHARE_TEXT + " " + SHARE_URL,
              })
              .then(function () {
                setShareStatus("Shared. Thank you for spreading the word.");
              })
              .catch(function () {});
            return;
          }
          if (navigator.share) {
            navigator
              .share({
                title: "Adapt To Life",
                text: SHARE_TEXT,
                url: SHARE_URL,
              })
              .catch(function () {});
            return;
          }
          downloadPng();
          setShareStatus("Card saved. Ready to post to your story or feed.");
        });
      });
    }

    var dlBtn = document.getElementById("downloadCardBtn");
    if (dlBtn) {
      dlBtn.addEventListener("click", function () {
        downloadPng();
        setShareStatus("Card saved to your device.");
      });
    }

    // Re-render once webfont loads so Sofia Sans renders sharply on canvas.
    render();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(render);
    }
  }

  function wireQuickShares() {
    var sms = document.getElementById("shareSms");
    if (sms) {
      sms.href = "sms:?&body=" + encodeURIComponent(SHARE_TEXT + " " + SHARE_URL);
    }
    var fb = document.getElementById("shareFb");
    if (fb) {
      fb.href =
        "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(SHARE_URL);
    }
    var li = document.getElementById("shareLi");
    if (li) {
      li.href =
        "https://www.linkedin.com/sharing/share-offsite/?url=" +
        encodeURIComponent(SHARE_URL);
    }

    document.querySelectorAll("[data-copy-text]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var val = btn.getAttribute("data-copy-text");
        var orig = btn.getAttribute("data-orig-label") || btn.textContent;
        btn.setAttribute("data-orig-label", orig);
        function confirmCopy() {
          btn.textContent = "Copied";
          btn.classList.add("is-copied");
          setTimeout(function () {
            btn.textContent = orig;
            btn.classList.remove("is-copied");
          }, 1800);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(val).then(confirmCopy).catch(confirmCopy);
        } else {
          confirmCopy();
        }
      });
    });
  }

  var first = personalizeHero();
  startAmbientGlow();
  wireVideo();
  initSupporterCard(first);
  wireQuickShares();
})(window);
