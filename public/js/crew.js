// The athlete portal's page (public/crew.html). Everything a person sees after
// signing in comes from /api/crew/me; the page itself holds nothing private.
(function () {
  "use strict";
  var $ = function (id) {
    return document.getElementById(id);
  };
  var HANDLE = "@adapt_to_life_org";
  var OFFLINE = "We couldn’t reach the page. Check your connection and try again.";
  var signIn = $("crSignIn");
  var home = $("crHome");
  var form = $("crForm");
  var out = $("crOut");
  var sends = document.querySelectorAll("[data-send]");

  function api(action, body) {
    return fetch("/api/crew/" + action, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
      keepalive: !!body,
    }).then(function (res) {
      return res.json().then(function (data) {
        data.status = res.status;
        return data;
      });
    });
  }
  // Counting a tap is for us; it never gets in anyone's way.
  function count(kind, post) {
    api("tap", { kind: kind, post: post }).catch(function () {});
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function button(cls, text) {
    var b = el("button", cls, text);
    b.type = "button";
    return b;
  }
  function link(cls, text, href, newTab) {
    var a = el("a", cls, text);
    a.href = href;
    if (newTab) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
    return a;
  }
  // Until this runs the page holds still (.is-waiting in crew.css), so nothing
  // moves when the answer comes.
  function show(name) {
    signIn.hidden = name !== "sign-in";
    home.hidden = name !== "home";
    out.hidden = name !== "home";
    $("crWait").hidden = name !== "trouble";
    document.body.classList.remove("is-waiting");
  }

  /* ---- saving a file --------------------------------------------------- */

  // An iPhone or iPad saves to Photos through its share sheet, and Safari only
  // opens that from a fresh tap. A video takes longer to load than a tap lasts,
  // so it is two taps: get the file, then save it. Everything else downloads
  // it, which is also what puts a video in an Android phone's gallery.
  var sharing = false; // one save menu at a time, whichever button opened it
  function canSaveToPhotos(file) {
    // An iPad calls itself a Mac.
    var apple =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
    return apple && !!navigator.canShare && navigator.canShare({ files: [file] });
  }

  function load(url, type, onProgress) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      var total = Number(res.headers.get("Content-Length")) || 0;
      if (!res.body || !res.body.getReader || !total) return res.blob();
      var reader = res.body.getReader();
      var parts = [];
      var got = 0;
      return (function next() {
        return reader.read().then(function (r) {
          if (r.done) {
            if (got !== total) throw new Error("incomplete");
            var blob = new Blob(parts, { type: type });
            parts.length = 0; // a phone has no room for two copies
            return blob;
          }
          parts.push(r.value);
          got += r.value.length;
          onProgress(Math.floor((got / total) * 100));
          return next();
        });
      })();
    });
  }

  function saver(opts) {
    var b = opts.button;
    var status = opts.status;
    var toPhotos = "Save " + opts.what + " to Photos";
    var file = null;
    var photos = false; // decided once, when the file arrives
    var busy = false;

    function say(text, href) {
      status.textContent = text || "";
      if (href) {
        status.append(" ", link("cr-link", "Open the file instead", href, true));
      }
    }
    function done(text) {
      b.classList.add("is-done");
      b.textContent = "Save " + opts.what + " again";
      say(text);
      file = null; // free the memory; saving again gets it again
    }
    function save() {
      if (!photos) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () {
          URL.revokeObjectURL(a.href);
        }, 60000);
        done("The " + opts.what + " is in your downloads.");
        return Promise.resolve();
      }
      if (sharing) return Promise.resolve();
      sharing = true;
      return navigator.share({ files: [file] }).then(
        function () {
          sharing = false;
          done("Done. The " + opts.what + " should be in your Photos.");
        },
        function (err) {
          sharing = false;
          if (err && err.name === "AbortError") return; // they closed the menu
          if (err && err.name === "NotAllowedError")
            say("Ready. Tap " + toPhotos + ".");
          else say("Your phone didn’t open the save menu.", opts.fallback());
        },
      );
    }

    b.addEventListener("click", function () {
      if (busy) return;
      if (file) return void save();
      busy = true;
      b.classList.remove("is-done");
      b.setAttribute("aria-disabled", "true");
      b.textContent = "Getting it…";
      say("");
      opts
        .url()
        .then(function (url) {
          return load(url, opts.type, function (pct) {
            b.textContent = "Getting it… " + pct + "%";
          });
        })
        .then(function (blob) {
          file = new File([blob], opts.name, { type: opts.type });
          photos = canSaveToPhotos(file);
          if (!photos) return save();
          b.textContent = toPhotos;
          say("Ready. Tap " + toPhotos + ", then " + opts.menu + " in the menu.");
        })
        .catch(function (err) {
          b.textContent = opts.label;
          if (err && err.plain) say(err.message);
          else say("That didn’t finish loading. Tap to try again.", opts.fallback());
        })
        .then(function () {
          busy = false;
          b.removeAttribute("aria-disabled");
        });
    });
  }

  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText)
      return navigator.clipboard.writeText(text);
    return Promise.reject(new Error("no clipboard"));
  }
  function copier(b, status, text, label, onCopy) {
    var timer;
    b.addEventListener("click", function () {
      copy(text).then(
        function () {
          b.textContent = "Copied";
          b.classList.add("is-done");
          status.textContent = "";
          clearTimeout(timer);
          timer = setTimeout(function () {
            b.textContent = label;
            b.classList.remove("is-done");
          }, 2500);
          if (onCopy) onCopy();
        },
        function () {
          status.textContent =
            "Your browser blocked the copy. Press and hold the words to copy them.";
        },
      );
    });
  }

  /* ---- the page -------------------------------------------------------- */

  function step(list, n, title) {
    var li = el("li", "cr-step");
    var mark = el("span", "cr-n", String(n));
    mark.setAttribute("aria-hidden", "true");
    var box = el("div");
    box.append(el("h4", "", title));
    li.append(mark, box);
    list.append(li);
    return box;
  }
  function statusLine() {
    var p = el("p", "cr-status");
    p.setAttribute("role", "status");
    return p;
  }

  function pack(p, igAccount) {
    var card = el("article", "cr-pack");
    var heading = el("h3", "", p.title);
    heading.id = "pack-" + p.id;
    card.setAttribute("aria-labelledby", heading.id);

    var cover = link("cr-cover", "", p.watch_url, true);
    cover.setAttribute("aria-hidden", "true");
    cover.tabIndex = -1;
    var img = el("img");
    img.src = p.cover_url;
    img.alt = "";
    img.width = 1080;
    img.height = 1920;
    cover.append(img);

    var title = el("div", "cr-title");
    title.append(heading, link("cr-link", "Watch it first", p.watch_url, true));

    var steps = el("ol", "cr-steps");
    steps.setAttribute("role", "list");

    // 1. Save
    var one = step(steps, 1, "Save the video and its cover");
    var acts = el("div", "cr-acts");
    var size = p.bytes ? " (" + Math.max(1, Math.round(p.bytes / 1e6)) + " MB)" : "";
    var getVideo = button("btn", "Save video" + size);
    var getCover = button("btn ghost", "Save cover");
    var saveStatus = statusLine();
    acts.append(getVideo, getCover);
    one.append(acts, saveStatus);
    var download = p.watch_url;
    saver({
      button: getVideo,
      status: saveStatus,
      label: "Save video" + size,
      what: "video",
      menu: "Save Video",
      type: "video/mp4",
      name: p.slug + ".mp4",
      url: function () {
        return api("tap", { kind: "video", post: p.id }).then(function (r) {
          if (r.status === 401) {
            location.reload(); // signed out: the page asks for the email again
            return new Promise(function () {});
          }
          if (!r.ok) {
            var err = new Error(r.error);
            err.plain = true;
            throw err;
          }
          download = r.download_url;
          return r.video_url;
        });
      },
      fallback: function () {
        return download;
      },
    });
    saver({
      button: getCover,
      status: saveStatus,
      label: "Save cover",
      what: "cover",
      menu: "Save Image",
      type: "image/jpeg",
      name: p.slug + "-cover.jpg",
      url: function () {
        count("cover", p.id);
        return Promise.resolve(p.cover_url);
      },
      fallback: function () {
        return p.cover_url;
      },
    });

    // 2. Copy
    var two = step(steps, 2, "Copy the caption");
    var copyCaption = button("btn", "Copy caption");
    var captionStatus = statusLine();
    var captionActs = el("div", "cr-acts");
    captionActs.append(copyCaption);
    two.append(el("p", "cr-caption", p.caption), captionActs, captionStatus);
    copier(copyCaption, captionStatus, p.caption, "Copy caption", function () {
      count("caption", p.id);
    });

    // 3. Invite or tag
    var isPublic = igAccount === "public";
    var three = step(steps, 3, (isPublic ? "Invite " : "Tag ") + HANDLE);
    three.append(
      el(
        "p",
        "",
        isPublic
          ? "In Instagram, tap Tag people, then Invite collaborators, and pick us."
          : igAccount === "private"
            ? "Your account is private, so tag us instead of inviting us."
            : "If your account is public, invite us instead: tap Tag people, then Invite collaborators, and pick us.",
      ),
      el(
        "p",
        "",
        "On Facebook, write Adapt To Life. The @ name only works on Instagram.",
      ),
    );

    // 4. Cover and location
    var four = step(steps, 4, "Pick the cover, add the place");
    four.append(
      el(
        "p",
        "",
        "Choose the cover you saved. For the location, add " +
          (p.location_tip || "Chicago, Illinois") +
          ".",
      ),
      el("p", "", "Optional: turn on Upload at highest quality before you share."),
    );

    card.append(cover, title, steps);
    return card;
  }

  function render(data) {
    var first = data.member.name.trim().split(/\s+/)[0];
    $("crHello").textContent = "Hi, " + first + ".";
    var packs = $("crPacks");
    packs.replaceChildren();
    data.packs.forEach(function (p) {
      packs.append(pack(p, data.member.ig_account));
    });
    $("crNone").hidden = data.packs.length > 0;
    $("crLead").hidden = !data.packs.length;
    sends.forEach(function (a) {
      a.href = data.upload_url;
    });
    var list = $("crNext");
    list.replaceChildren();
    data.updates.forEach(function (u) {
      var li = el("li");
      li.append(el("h3", "", u.title));
      if (u.body) li.append(el("p", "", u.body));
      if (u.link) li.append(link("cr-link", u.link_label, u.link, true));
      list.append(li);
    });
    $("crNextSec").hidden = !data.updates.length;
    show("home");
  }

  // Instagram's and Facebook's own browsers cannot save a video to Photos.
  $("crInApp").hidden = !/Instagram|FBAN|FBAV|FB_IAB|Messenger/i.test(
    navigator.userAgent,
  );
  sends.forEach(function (a) {
    a.addEventListener("click", function () {
      count("upload");
    });
  });

  // The words wait a moment for our font, or they would jump when it lands (see
  // crew.html). On a slow connection they come in the phone's own font instead.
  var font = Promise.race([
    Promise.resolve(document.fonts && document.fonts.load("1em 'Sofia Sans'")),
    new Promise(function (done) {
      setTimeout(done, 700);
    }),
  ]).catch(function () {});

  function open() {
    return Promise.all([api("me"), font]).then(function (all) {
      var data = all[0];
      if (data.member) render(data);
      // During a release the version before can still answer, with a 401.
      else if (data.ok || data.status === 401) show("sign-in");
      else throw new Error(data.error);
    });
  }

  form.addEventListener("turnstile:waiting", function () {
    $("crMsg").textContent = "";
    form.querySelector("button[type=submit]").textContent = "One moment…";
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var b = form.querySelector("button[type=submit]");
    var msg = $("crMsg");
    var email = form.elements.email.value.trim();
    if (!email) {
      msg.textContent = "Please enter your email.";
      b.textContent = "Continue";
      form.elements.email.focus();
      return;
    }
    var token = form.querySelector('[name="cf-turnstile-response"]');
    b.disabled = true;
    b.textContent = "One moment…";
    msg.textContent = "";
    api("sign-in", {
      email: email,
      company: form.elements.company.value,
      cf_token: token ? token.value : "",
    })
      .then(function (data) {
        if (!data.ok) {
          msg.textContent = data.error;
          return;
        }
        return open().then(function () {
          if (signIn.hidden) {
            window.scrollTo(0, 0);
            $("crHello").focus();
          } else
            msg.textContent =
              "Your browser blocked the sign in. Allow cookies and try again.";
        });
      })
      .catch(function () {
        msg.textContent = OFFLINE;
      })
      .then(function () {
        b.disabled = false;
        b.textContent = "Continue";
        // A Turnstile token works once, so the next try needs a new one.
        if (window.turnstile) {
          try {
            window.turnstile.reset();
          } catch (_) {}
        }
      });
  });

  out.addEventListener("click", function () {
    api("sign-out", {}).then(
      function () {
        location.reload();
      },
      function () {
        out.textContent = "Try again";
      },
    );
  });

  open().catch(function () {
    $("crWait").textContent = OFFLINE;
    show("trouble");
  });
})();
