/* ==========================================================================
   Adapt To Life: living paintings (Dec 18 2026).

   Alec: the oil paintings are a second layer behind supporting sections, never
   the hero (real people and real video lead). This script gives each painting
   depth and a little life:

     <div class="lp" data-lp data-depth="/images/paint/x-depth.webp"
          [data-reveal-paint] [data-paper="#EFE8DC"] [data-motes=".8"]
          [data-focus=".5"] [data-pos=".5 .5"] [data-amt=".8"]>
       <img src="/images/paint/x-960.webp" ...>
     </div>

   - The <img> paints first and stays the fallback. A WebGL2 canvas fades in
     over it once the painting and its depth map are decoded.
   - Depth: a depth map of the painting moves near things more than far
     things as you scroll (and with the mouse on desktop).
   - The far layers (trees, crowd, water) breathe; people hold still.
   - Light rakes across the brushwork; gold dust drifts behind the players.
   - data-reveal-paint: the painting goes on in bristle strokes the first
     time it scrolls into view.
   - Reduced motion, Save-Data, no WebGL2: the <img> only, nothing runs.
   - Renders only while on screen and pauses in hidden tabs.

   The paint-in loader ([data-paint-loader]) shows once per visit: a painting
   paints itself in, then the paper lifts away to the page. Any key, tap or
   click skips it.
   ========================================================================== */
(function () {
  var reduceMq = matchMedia("(prefers-reduced-motion: reduce)"), reduce = reduceMq.matches, stopped = false;
  var save = navigator.connection && navigator.connection.saveData;
  var loaderEl = document.querySelector("[data-paint-loader]");
  if (reduce || save || !("WebGL2RenderingContext" in window)) {
    if (loaderEl) loaderEl.remove();
    return;
  }
  var fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  var DPR = Math.min(window.devicePixelRatio || 1, fine ? 1.75 : 2);

  var VS = "#version 300 es\nin vec2 p; out vec2 vUv;\nvoid main(){ vUv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }";
  var FS = [
    "#version 300 es",
    "precision highp float;",
    "uniform sampler2D uImg, uDepth, uImp;",
    "uniform vec4 uCover; uniform vec2 uPan, uRes, uTexel, uLight;",
    "uniform float uTime, uReveal, uAmt, uFocus, uMotes, uSway;",
    "uniform vec3 uPaper;",
    "in vec2 vUv; out vec4 o;",
    "float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }",
    "float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);",
    "  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }",
    "float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p*=2.03; a*=.5; } return s; }",
    "float lum(vec3 c){ return dot(c, vec3(.299,.587,.114)); }",
    "void main(){",
    "  vec2 uv0 = uCover.zw + vUv*uCover.xy;",
    "  vec2 sh = uPan*uAmt;",
    "  float d = texture(uDepth, uv0).r;",
    "  vec2 uv = uv0 + sh*(d-uFocus);",
    "  d = texture(uDepth, uv).r; uv = uv0 + sh*(d-uFocus);",
    "  d = texture(uDepth, uv).r; uv = uv0 + sh*(d-uFocus);",
    "  float far = 1. - smoothstep(.32, .7, d);",
    "  vec2 q = uv*vec2(4.5, 3.2);",
    "  vec2 sway = vec2(fbm(q + vec2(uTime*.06, 0.)), fbm(q + vec2(3.1, uTime*.045))) - .5;",
    "  uv += sway*uSway*far;",
    "  vec3 col = texture(uImg, uv).rgb;",
    "  vec2 tx = vec2(uTexel.x, 0.), ty = vec2(0., uTexel.y);",
    "  float hx = lum(texture(uImg, uv+tx).rgb) - lum(texture(uImg, uv-tx).rgb);",
    "  float hy = lum(texture(uImg, uv+ty).rgb) - lum(texture(uImg, uv-ty).rgb);",
    "  vec2 ip = gl_FragCoord.xy/380.;",
    "  float ix = texture(uImp, ip+vec2(.004,0.)).r - texture(uImp, ip-vec2(.004,0.)).r;",
    "  float iy = texture(uImp, ip+vec2(0.,.004)).r - texture(uImp, ip-vec2(0.,.004)).r;",
    "  vec3 n = normalize(vec3(-(hx*2.4 + ix*.7), (hy*2.4 - iy*.7), 1.));",
    "  vec3 L = normalize(vec3(uLight, .85));",
    "  float diff = dot(n, L) - L.z;",
    "  float spec = pow(max(dot(reflect(-L, n), vec3(0.,0.,1.)), 0.), 30.);",
    "  col *= 1. + diff*.42;",
    "  col += vec3(1., .93, .78)*spec*.11;",
    "  if (uMotes > 0.) {",
    "    for (int k=0; k<2; k++) {",
    "      float s = k==0 ? 7. : 12.;",
    "      vec2 mp = vec2(vUv.x*uRes.x/uRes.y, vUv.y)*s + uPan*(k==0 ? .5 : .25);",
    "      mp.y += uTime*(k==0 ? .05 : .035); mp.x += sin(uTime*.3 + mp.y*1.7)*.18;",
    "      vec2 id = floor(mp), f = fract(mp)-.5;",
    "      float h = hash(id + float(k)*17.);",
    "      if (h > .8) {",
    "        vec2 c = (vec2(hash(id+3.1), hash(id+7.7))-.5)*.6;",
    "        float r = length(f-c);",
    "        float tw = .5 + .5*sin(uTime*(1.1+h) + h*60.);",
    "        col += vec3(1., .86, .56)*smoothstep(k==0 ? .085 : .06, 0., r)*tw*(k==0 ? .5 : .32)*uMotes*far;",
    "      }",
    "    }",
    "  }",
    "  if (uReveal < 1.) {",
    "    float sweep = fbm(vec2(vUv.x*1.8, vUv.y*4.2));",
    "    float bristle = vnoise(vec2(vUv.x*3.8, vUv.y*38.));",
    "    float e = vUv.x*.78 + (1.-vUv.y)*.22 + sweep*.32 + bristle*.14;",
    "    float m = smoothstep(e-.035, e+.035, uReveal*1.55 - .12);",
    "    col = mix(uPaper, col, m);",
    "  }",
    "  o = vec4(col, 1.);",
    "}",
  ].join("\n");

  var UNIFORMS = ["uImg", "uDepth", "uImp", "uCover", "uPan", "uRes", "uTexel", "uLight", "uTime", "uReveal", "uAmt", "uFocus", "uMotes", "uSway", "uPaper"];
  var IMPASTO = "/images/asnm-paint/impasto-strong-v6.webp";

  function hex(h) { var n = parseInt(h.replace("#", ""), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
  function load(src) {
    return new Promise(function (res, rej) { var i = new Image(); i.decoding = "async"; i.onload = function () { res(i); }; i.onerror = rej; i.src = src; });
  }
  var impasto = null;
  function getImpasto() { return impasto || (impasto = load(IMPASTO)); }

  var items = [], visible = new Set();
  var mx = 0, my = 0, raf = 0, t0 = performance.now(), last = t0;

  function tex(gl, unit, img, wrap) {
    var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  }

  function imgReady(img) {
    if (img.complete && img.naturalWidth) return Promise.resolve();
    img.loading = "eager";
    return new Promise(function (r) { img.addEventListener("load", r, { once: true }); img.addEventListener("error", r, { once: true }); });
  }

  function setup(el, opts) {
    if (el._lp) return el._lp;
    opts = opts || {};
    var img = el.querySelector("img");
    el._lp = imgReady(img).then(function () {
      if (!img.naturalWidth) throw new Error("no image");
      var tall = /tall/.test(img.currentSrc);
      var depthSrc = tall && el.dataset.depthTall ? el.dataset.depthTall : el.dataset.depth;
      var src = new Image(); src.src = img.currentSrc || img.src;
      return Promise.all([load(depthSrc), getImpasto(), src.decode().then(function () { return src; })]);
    }).then(function (r) {
      var depth = r[0], imp = r[1], src = r[2];
      var c = document.createElement("canvas"); c.setAttribute("aria-hidden", "true");
      var gl = c.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
      if (!gl) throw new Error("no webgl2");
      function sh(type, s) { var x = gl.createShader(type); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; }
      var pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      gl.useProgram(pr);
      var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      tex(gl, 0, src, gl.CLAMP_TO_EDGE); tex(gl, 1, depth, gl.CLAMP_TO_EDGE); tex(gl, 2, imp, gl.REPEAT);
      var U = {}; UNIFORMS.forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
      gl.uniform1i(U.uImg, 0); gl.uniform1i(U.uDepth, 1); gl.uniform1i(U.uImp, 2);
      gl.uniform2f(U.uTexel, 1.4 / src.naturalWidth, 1.4 / src.naturalHeight);
      gl.uniform1f(U.uFocus, +(el.dataset.focus || .5));
      gl.uniform1f(U.uMotes, +(el.dataset.motes || 0));
      gl.uniform3fv(U.uPaper, hex(el.dataset.paper || "#EFE8DC"));
      if (!el.isConnected || stopped) { var lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext(); return; } /* the loader lifted before its painting arrived, or Reduce Motion stopped every painting: never draw */
      var pos = (el.dataset.pos || ".5 .5").split(" ").map(Number);
      var it = {
        el: el, c: c, gl: gl, U: U, iw: src.naturalWidth, ih: src.naturalHeight, px: pos[0], py: pos[1],
        pan: [0, 0], seed: Math.random() * 10, amt: +(el.dataset.amt || .8),
        reveal: "revealPaint" in el.dataset ? 0 : 1, revealing: !!opts.revealNow, revealMs: opts.revealMs || 1700, onRevealed: opts.onRevealed,
      };
      el.appendChild(c);
      if (it.reveal < 1) el.classList.add("pre");
      size(it);
      if ("ResizeObserver" in window) { it.ro = new ResizeObserver(function () { size(it); }); it.ro.observe(el); }
      items.push(it);
      requestAnimationFrame(function () { if (!stopped) el.classList.add("live"); });
      if (opts.always || isIn(el)) { visible.add(it); kick(); }
      if (!opts.always) watch.observe(el);
      return it;
    }).catch(function (err) { el.classList.remove("pre"); if (opts.onRevealed) opts.onRevealed(); });
    return el._lp;
  }

  function size(it) {
    var r = it.el.getBoundingClientRect();
    var w = Math.max(2, Math.round(Math.min(r.width * DPR, 2200))), h = Math.max(2, Math.round(r.height * w / Math.max(r.width, 1)));
    it.c.width = w; it.c.height = h; it.gl.viewport(0, 0, w, h);
    var ca = w / h, ia = it.iw / it.ih, zoom = .955, sx = 1, sy = 1;
    if (ca > ia) sy = ia / ca; else sx = ca / ia;
    sx *= zoom; sy *= zoom;
    it.gl.uniform4f(it.U.uCover, sx, sy, it.px * (1 - sx), it.py * (1 - sy));
    it.gl.uniform2f(it.U.uRes, w, h);
    it.gl.uniform1f(it.U.uSway, .0042 * (r.width < 700 ? .8 : 1));
  }
  function isIn(el) { var r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }
  function find(el) { for (var i = 0; i < items.length; i++) if (items[i].el === el) return items[i]; return null; }

  var watch = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      var it = find(e.target); if (!it) return;
      if (e.isIntersecting) { visible.add(it); if (it.reveal < 1 && e.intersectionRatio > .25) it.revealing = true; }
      else visible.delete(it);
    });
    kick();
  }, { threshold: [0, .25, .5] });

  var near = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { near.unobserve(e.target); setup(e.target); } });
  }, { rootMargin: "400px 0px" });

  if (fine) addEventListener("pointermove", function (e) { mx = e.clientX / innerWidth * 2 - 1; my = e.clientY / innerHeight * 2 - 1; kick(); }, { passive: true });
  document.addEventListener("visibilitychange", function () { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else kick(); });
  function kick() { if (!raf && !stopped && visible.size && !document.hidden) raf = requestAnimationFrame(frame); }

  /* Reduce Motion switched on mid-visit: stop for good and leave each <img> as it is. */
  function still() {
    if (stopped || !reduceMq.matches) return; stopped = true;
    cancelAnimationFrame(raf); raf = 0; near.disconnect(); watch.disconnect(); visible.clear();
    items.splice(0).forEach(function (it) {
      if (it.ro) it.ro.disconnect();
      var lose = it.gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext();
      if (it.c.parentNode) it.c.parentNode.removeChild(it.c);
      it.el.classList.remove("live", "pre");
      if (it.reveal < 1 && it.onRevealed) { it.reveal = 1; it.onRevealed(); }
    });
    if (loaderEl && loaderEl.isConnected) loaderEl.remove();
    document.documentElement.classList.remove("paint-in");
  }
  if (reduceMq.addEventListener) reduceMq.addEventListener("change", still);

  function frame(now) {
    raf = 0; var dt = Math.min(64, now - last); last = now; var t = (now - t0) / 1000;
    var k = 1 - Math.exp(-dt / (fine ? 260 : 420));
    visible.forEach(function (it) {
      var r = it.el.getBoundingClientRect();
      var scrollRel = Math.max(-1, Math.min(1, ((r.top + r.height / 2) - innerHeight / 2) / (innerHeight * .75)));
      var idleX = Math.sin(t * .23 + it.seed) * (fine ? .25 : .55), idleY = Math.cos(t * .17 + it.seed) * .18;
      var tx = (fine ? mx * .95 : 0) + idleX, ty = scrollRel * .85 + (fine ? my * .35 : 0) + idleY;
      it.pan[0] += (tx - it.pan[0]) * k; it.pan[1] += (ty - it.pan[1]) * k;
      if (it.revealing && it.reveal < 1) {
        it.reveal = Math.min(1, it.reveal + dt / it.revealMs);
        if (it.reveal >= 1) { it.el.classList.remove("pre"); if (it.onRevealed) it.onRevealed(); }
      }
      var g = it.gl, U = it.U;
      g.uniform2f(U.uPan, it.pan[0], -it.pan[1] * .6);
      g.uniform1f(U.uAmt, .022 * it.amt);
      g.uniform1f(U.uTime, t + it.seed);
      g.uniform1f(U.uReveal, it.reveal);
      g.uniform2f(U.uLight, Math.cos(t * .13 + it.seed) * .5 + (fine ? mx * .45 : 0), Math.sin(t * .11) * .35 - (fine ? my * .3 : 0) + .25);
      g.drawArrays(g.TRIANGLES, 0, 3);
    });
    kick();
  }

  /* The paint-in loader: once per visit, then the paper lifts away. */
  if (loaderEl) {
    var key = "atl-paint-in";
    var seen = false;
    try { seen = sessionStorage.getItem(key) === "1"; sessionStorage.setItem(key, "1"); } catch (e) {}
    if (seen || /[?&]shot\b/.test(location.search)) loaderEl.remove();
    else {
      var lp = loaderEl.querySelector("[data-lp]");
      var li = lp && lp.querySelector("img[data-src]");
      if (li) li.src = li.dataset.src;
      loaderEl.hidden = false;
      document.documentElement.classList.add("paint-in");
      var done = false;
      var lift = function () {
        if (done) return; done = true;
        loaderEl.classList.add("lift"); loaderEl.inert = true; /* focus never lands on Skip while it fades */
        document.documentElement.classList.remove("paint-in");
        setTimeout(function () { var it = find(lp); if (it) { visible.delete(it); items.splice(items.indexOf(it), 1); if (it.ro) it.ro.disconnect(); var lose = it.gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext(); } loaderEl.remove(); }, 900);
      };
      ["keydown", "pointerdown", "click", "wheel", "touchstart"].forEach(function (ev) { addEventListener(ev, lift, { once: true, passive: true }); });
      setTimeout(lift, 3200); /* never hold the page longer than this */
      setup(lp, { always: true, revealNow: true, revealMs: 1500, onRevealed: function () { setTimeout(lift, 350); } });
    }
  }

  document.querySelectorAll("[data-lp]").forEach(function (el) { if (!el.closest("[data-paint-loader]")) near.observe(el); });
})();
