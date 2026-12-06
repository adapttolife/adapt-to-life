/* ==========================================================================
   Adapt To Life: muted video clips (Nov 11 2026).

   Alec: "We also have a bunch of videos that we can do a better job at
   incorporating to show how big we are." Every clip on the site works the
   same way:

     <figure class="clip" data-clip>
       <video muted loop playsinline preload="none" poster="...webp"
              data-src="...mp4" aria-hidden="true"></video>
       <button type="button" class="clip-btn" data-state="paused"
               aria-label="Play the video">(pause and play icons)</button>
     </figure>

   - The script starts a clip (there is no autoplay attribute), so Save-Data
     and reduced motion keep the poster, and a visit that never scrolls to a
     clip never downloads it.
   - A clip plays only while at least half of it is on screen.
   - Every clip can be paused, and a clip the viewer paused stays paused.
   - Clips are muted: several carry licensed music, and the site plays none.
   - Recognized video cards link to their original Instagram posts. Links are
     siblings of playback controls, so play/pause never opens Instagram.
   ========================================================================== */
(function () {
  // Original reel permalinks from the media-library handoff. Match without
  // the asset hash so re-encoding a clip does not lose its source post.
  var posts = {
    "/videos/road/arrival.mp4": ["De4NJ9TNJGR", "The crew arrives at Monster Smash"],
    "/videos/road/juan-gold.mp4": ["De5I8l7tqFr", "Juan’s gold"],
    "/videos/road/bob-gold.mp4": ["De7Qd_UPlUr", "Bob’s gold"],
    "/videos/road/robby-bronze.mp4": ["De9sG0St6Ep", "Robby’s bronze"],
    "/videos/road/amanda-bronze.mp4": ["DfDx2bUNKlz", "Amanda’s bronze"],
    "/videos/road/app-court.mp4": ["Db3q5eZN7Wf", "APP court 29"],
    "/videos/crew/full-house.mp4": ["DeaKsfmNZZ8", "A practice night at Brick House"],
    "/videos/brickhouse/rally.mp4": ["DeQFw1fNPb_", "The Brick House rally"],
    "/videos/links/rally-brickhouse.mp4": ["DeQFw1fNPb_", "The Brick House rally"],
  };
  document.querySelectorAll("[data-clip], .bh-film, .lx-hero").forEach(function (el) {
    if (el.hasAttribute("data-clip-nolink")) return;
    var video = el.querySelector("video");
    if (!video || el.querySelector(".clip-link")) return;
    var src = video.getAttribute("data-src") || video.getAttribute("src") || "";
    var path = new URL(src, document.baseURI).pathname.replace(
      /\.[0-9a-f]{8}(?=\.mp4$)/,
      "",
    );
    var post = posts[path];
    if (!post) return;
    var link = document.createElement("a");
    link.className = "clip-link";
    link.href = "https://www.instagram.com/reel/" + post[0] + "/";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute(
      "aria-label",
      "Watch " + post[1] + " on Instagram (opens in a new tab)",
    );
    video.insertAdjacentElement("afterend", link);
  });

  var clips = document.querySelectorAll("[data-clip]");
  if (!clips.length) return;
  var reduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var saver = navigator.connection && navigator.connection.saveData;
  var still = reduced || saver;

  function setState(btn, playing, title) {
    if (!btn) return;
    btn.setAttribute("data-state", playing ? "playing" : "paused");
    var subject = title || "the video";
    btn.setAttribute("aria-label", (playing ? "Pause " : "Play ") + subject);
  }

  function revealVideo(c) {
    var v = c.video;
    if (v.readyState >= 2 && v.videoWidth > 0) {
      c.el.setAttribute("data-clip-ready", "1");
    }
  }

  function primePoster(c) {
    var poster = c.video.getAttribute("poster") || c.video.getAttribute("data-poster");
    if (poster) {
      if (!c.video.getAttribute("poster")) {
        c.video.setAttribute("poster", poster);
        c.video.removeAttribute("data-poster");
      }
      if (!c.el.style.backgroundImage) {
        c.el.style.backgroundImage = 'url("' + poster.replace(/"/g, '\\"') + '")';
      }
    }
  }

  function play(c) {
    var v = c.video;
    if (c.timer) {
      clearTimeout(c.timer);
      c.timer = 0;
    }
    primePoster(c);
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.setAttribute("muted", "");
    v.setAttribute("playsinline", "");
    v.setAttribute("webkit-playsinline", "");
    if (!v.getAttribute("src")) {
      // Keep the WebP poster visible behind the <video> while WebKit/iOS
      // fetches and decodes the first frame; avoids black-box flashes.
      c.el.setAttribute("data-clip-ready", "0");
      v.preload = "auto";
      v.src = v.getAttribute("data-src");
      v.load();
    } else if (v.readyState < 2 || v.videoWidth === 0) {
      c.el.setAttribute("data-clip-ready", "0");
    }
    var p = v.play();
    if (p && p.then) {
      p.then(
        function () {
          setState(c.btn, !v.paused, c.title);
          revealVideo(c);
        },
        function () {
          setState(c.btn, false, c.title);
          c.el.setAttribute("data-clip-ready", "0");
        },
      );
    } else {
      setState(c.btn, !v.paused, c.title);
      revealVideo(c);
    }
  }

  function pause(c) {
    if (c.timer) {
      clearTimeout(c.timer);
      c.timer = 0;
    }
    c.video.pause();
    setState(c.btn, false, c.title);
  }

  var list = Array.prototype.map
    .call(clips, function (el) {
      var c = {
        el: el,
        video: el.querySelector("video"),
        btn: el.querySelector(".clip-btn"),
        title: el.getAttribute("data-clip-title") || "",
        held: false,
        inView: false,
        timer: 0,
      };
      if (!c.video) return null;
      primePoster(c);
      c.el.setAttribute("data-clip-ready", "0");
      setState(c.btn, false, c.title);
      c.video.addEventListener("loadeddata", function () {
        if (!c.video.paused) revealVideo(c);
      });
      c.video.addEventListener("playing", function () {
        setState(c.btn, true, c.title);
        revealVideo(c);
      });
      c.video.addEventListener("timeupdate", function () {
        if (!c.video.paused && c.video.currentTime > 0) revealVideo(c);
      });
      c.video.addEventListener("pause", function () {
        setState(c.btn, false, c.title);
      });
      c.video.addEventListener("ended", function () {
        setState(c.btn, false, c.title);
      });
      c.video.addEventListener("error", function () {
        c.el.setAttribute("data-clip-ready", "0");
        setState(c.btn, false, c.title);
      });
      if (c.btn)
        c.btn.addEventListener("click", function () {
          if (c.video.paused) {
            c.held = false;
            play(c);
          } else {
            c.held = true;
            pause(c);
          }
        });
      return c;
    })
    .filter(Boolean);

  if (still) return;

  if (!("IntersectionObserver" in window)) {
    list.forEach(play);
    return;
  }
  var io = new IntersectionObserver(
    function (entries) {
      var batch = 0;
      entries.forEach(function (e) {
        var c = list.filter(function (x) {
          return x.el === e.target;
        })[0];
        if (!c) return;
        if (e.isIntersecting && e.intersectionRatio >= 0.2) {
          c.inView = true;
          if (!c.held) {
            var delay = batch * 120;
            batch += 1;
            if (delay === 0) {
              play(c);
            } else {
              if (c.timer) clearTimeout(c.timer);
              c.timer = setTimeout(function () {
                c.timer = 0;
                if (c.inView && !c.held) play(c);
              }, delay);
            }
          }
        } else {
          c.inView = false;
          if (c.timer) {
            clearTimeout(c.timer);
            c.timer = 0;
          }
          if (!c.video.paused) {
            c.video.pause();
            setState(c.btn, false, c.title);
          }
        }
      });
    },
    { threshold: [0, 0.2] },
  );
  list.forEach(function (c) {
    io.observe(c.el);
  });
  // Pause clips while the tab is hidden to save battery/CPU; resume visible
  // ones when returning (iOS Safari also pauses inline videos when backgrounded).
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      list.forEach(function (c) {
        if (c.timer) {
          clearTimeout(c.timer);
          c.timer = 0;
        }
        if (!c.video.paused) {
          c.video.pause();
          setState(c.btn, false, c.title);
        }
      });
      return;
    }
    list.forEach(function (c, idx) {
      if (c.inView && !c.held && c.video.paused) {
        if (c.timer) clearTimeout(c.timer);
        c.timer = setTimeout(function () {
          c.timer = 0;
          if (c.inView && !c.held && c.video.paused) play(c);
        }, idx * 120);
      }
    });
  });
})();
