// scripts/make-og.mjs — the share-card generator.
//
// WHY THIS IS CODE AND NOT A DESIGN FILE: an og:image is the one piece of the
// site nobody sees while building it. It is seen in a text thread, at half
// size, months later. A hand-exported JPEG drifts from the site the first time
// the brand moves (the June card still used Arial and the old orange). Cards
// live here so they re-render from the same tokens the site uses, and so every
// page can have its own without opening a design tool.
//
// Two gates run on every card, both taken from how the card is actually seen:
//   1. THUMBNAIL GATE — iMessage/Telegram render the card around 300px wide.
//      The headline must survive a 4x downscale, so its computed size must be
//      >= MIN_HEADLINE_PX and nothing may sit outside the 1200x630 frame.
//   2. SEAM GATE — in a split card the type must clear the photograph. A full
//      stop touching the photo is invisible at 1200px and obvious at 300px.
//   3. WEIGHT GATE — WhatsApp and some crawlers skip previews over ~300KB.
//      Every card ships under BUDGET_BYTES.
//   4. RESOLUTION GATE — the crop must not upscale the photograph. A card zooms
//      into a panel 1200 device pixels wide, so the web-sized copies in public/
//      are not enough source; masters live in assets/photos/.
//
// Usage:
//   node scripts/make-og.mjs                 # render every card in CARDS
//   node scripts/make-og.mjs home popcorn    # render named cards only
//   node scripts/make-og.mjs --out ~/scratch/stingel/og-candidate  # candidates
import { chromium } from "playwright";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ROLES } from "../data/volunteer-roles.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const W = 1200,
  H = 630;
const MIN_HEADLINE_PX = 62; // 62/4 ~= 15px in a chat thread — readable
const BUDGET_BYTES = 300 * 1024; // WhatsApp-class preview ceiling
const MIN_SEAM_CLEAR = 24; // gap the type must leave before the photo
const DSF = 2; // render scale; the card is supersampled from 2x
const MAX_UPSCALE = 1.0; // no upscaling, ever: it cannot be undone later
const MIN_LOGO_PX = 56; // a partner logo's height; 56/4 = 14px in a chat thread

// Photos are the site's own, of real athletes. `pos` is the CSS
// background-position that keeps the subject in frame after the 1.91:1 crop.
//
// SOURCES LIVE IN assets/, NOT public/. A card crops hard into a panel that is
// 1200 device pixels wide, so it needs far more source than the page does. The
// web-sized copies in public/ (1600px) were being UPSCALED by the crop, which is
// invisible at 1200px and mushy on a retina phone. assets/ is outside the
// deployed asset directory, so the masters cost the visitor nothing.
const PHOTOS = {
  karen: { file: "assets/photos/karen-waterskiing.jpg", pos: "52% 40%" },
  coaching: { file: "assets/photos/coaching.jpg", pos: "34% 44%" },
  // Adaptive pickleball, because the US Open in Naples is a PICKLEBALL
  // championship. Ruled out a warmer frame from the same set: another
  // organisation's logo was legible on it, and a partner's branding does not
  // belong on our card (the same call as the popcorn vendor's bag).
  pickle: { file: "assets/photos/pickleball-court.jpg", pos: "27% 58%" },
  // ---- the wall, at card size (added 2026-09-09) -------------------------
  // The same 45MP frames the homepage wall is built from, so a share card and
  // the page it opens are visibly the same shoot. `pos` is VERTICAL-ONLY here
  // and that is arithmetic, not preference: these masters are 1.5:1 going into
  // a 1.905:1 card, so `cover` scales by WIDTH and the full width is always
  // shown. There is ~170px of vertical slack to place a head in and no
  // horizontal slack at all — which is why every frame chosen has its subject
  // naturally right of centre, clear of the type. A left-sitting subject cannot
  // be slid out of the way.
  // `zoom` is what makes a small subject usable. At plain `cover` these frames
  // are wide gym shots and the athlete is a speck at 300px. auto-N% scales past
  // cover, which enlarges the subject AND opens horizontal slack so `pos` can
  // place a face clear of the type. The resolution gate has room to spare: even
  // 220% uses about half the master's height, so none of this upscales.
  "paddle-portrait": {
    file: "assets/photos/paddle-portrait.jpg",
    pos: "44% 36%",
    zoom: "auto 150%",
  },
  "chair-drive": {
    file: "assets/photos/chair-drive.jpg",
    pos: "62% 34%",
    zoom: "auto 145%",
  },
  // 190% took her head off. She is framed full-body mid-swing, so the zoom that
  // makes her big enough is also the zoom that crops her, and the answer is a
  // gentler scale with the window pulled UP rather than a tighter one centred.
  "court-swing": {
    file: "assets/photos/court-swing.jpg",
    pos: "36% 16%",
    zoom: "auto 158%",
  },
  "cap-profile": {
    file: "assets/photos/cap-profile.jpg",
    pos: "18% 40%",
    zoom: "auto 165%",
  },
  // Same frame for a split card: the photo panel is only the right half, so the
  // face has to sit in it rather than at the far edge.
  "cap-profile-split": {
    file: "assets/photos/cap-profile.jpg",
    pos: "62% 36%",
    zoom: "auto 118%",
  },
  // The one frame that stays in colour (see .card.athlete.color in card.html).
  // Chosen by Alec off the live card, 2026-09-10. He sits well right of centre
  // and side-on, so the type side stays empty wall at every zoom that keeps him
  // legible, and a gentler 138% is enough because he is already large in frame.
  // Brian Liss with his paddle: JLA_6045 from the ACE shoot (the home hero's
  // "big-brian" panel), master cut to 3900px from the 8256px original, for his
  // blog post's card (Nov 13 2026).
  "brian-slk": { file: "assets/photos/brian-slk.jpg", pos: "56% 40%" },
  "paddle-raise": {
    file: "assets/photos/paddle-raise.jpg",
    pos: "58% 40%",
    zoom: "auto 138%",
  },

  // Juan (Spec 191). The master is pre-cropped to card ratio with him RIGHT of
  // centre, because the athlete variant lays its type down the left. The source
  // frame is a 3495x7546 portrait, so a plain `cover` would have shown a
  // full-width sliver of gym and a very small athlete. Cropping the master is
  // the fix, not zooming the card. The crop keeps his shirt legible, which is
  // the only sport context a head-and-shoulders card gets to carry.
  "juan-portrait": { file: "assets/photos/juan-portrait.jpg", pos: "62% 46%" },
  // v2 (2026-10-02): JLA_5947, Juan serving in a plain black shirt. The v1
  // portrait showed another organization's shirt, which the site does not run.
  // Pre-cropped to card ratio with him right of centre, clear of the type.
  "juan-serve": { file: "assets/photos/juan-serve.jpg", pos: "60% 40%" },

  // Brick House (2026-10-02): the /brickhouse hero, from the 4K clip, already
  // graded black and white with the page's own recipe. A 2160px portrait cannot
  // fill a full-bleed card without upscaling, so it runs in the split variant's
  // photo panel, where it is sharp and he stays clear of the type.
  "brickhouse-hero": { file: "assets/photos/brickhouse-hero.jpg", pos: "58% 30%" },

  // /ace (Nov 10 2026, Alec): the fist bump at the net from the page's own
  // side-by-side strip, in colour. JLA_6040, the camera JPEG pulled from the
  // NEF on Drive, saved at 3600px.
  "ace-fistbump": { file: "assets/photos/ace-fistbump.jpg", pos: "46% 0%" },

  // Brand artwork, not a photograph: the mark rendered as an object. Both files
  // arrived with a Gemini sparkle in the corner and are cropped to exclude it.
  black: { file: "assets/art/mark-black.jpg", pos: "50% 42%" },
  fire: { file: "assets/art/mark-fire.jpg", pos: "50% 46%" },
  // PARKED, not forgotten: Alec's own water shot exists only as a 1600x1067
  // web copy, which the resolution gate rejects for any crop that fills a panel.
  // Its master (JNC02305.JPG, 6.8MB) is the one file the Drive connector will
  // not return. Give this a >=2200px-tall master and send-6 can use it again.
  alec: { file: "public/images/alec-waterskiing.jpg", pos: "50% 36%" },
  // ---- composed panels (Dec 2026) ----------------------------------------
  // A split card's photo panel is 600x630, so 1200x1260 device pixels. Some
  // pictures a page needs are smaller than that (the directory screenshots) or
  // are two people, not one (the ambassadors). These are not crops of one
  // master: COMPOSERS below builds each panel at render time, into the render
  // cache, from files already in the repo, and never upscales a source. The
  // built panel is 1320x1386 (the panel's own shape, ~10% over), so the same
  // resolution gate still checks it.
  // /about: a youth wheelchair basketball clinic on a gym floor. Zoomed and
  // pulled down so the gym's banner (another organization's name) stays out.
  "coaching-split": {
    file: "assets/photos/coaching.jpg",
    pos: "70% 78%",
    zoom: "auto 122%",
  },
  // /sponsorship: the fist bump at the net from the ACE shoot, a partner club,
  // zoomed in past the /ace card's crop. The window stops left of the chair
  // bag on the right, which carries a sponsor's name. (pickleball-court was
  // ruled out here: a prospect's logo is legible on a shirt and a paddle.)
  "ace-fistbump-split": {
    file: "assets/photos/ace-fistbump.jpg",
    pos: "38% 0%",
    zoom: "auto 118%",
  },
  "asnm-phone": { compose: "asnmPhone", pos: "50% 50%" },
  // The two PER4MAX cards: the site's own 3D chairs, rendered as the whole card
  // at 2400x1260 (assets/3d/share-card/build.sh), so nothing is scaled up.
  // `subject` is the card pixel where the chair starts at the headline's height:
  // the seam gate measures the type against it, because there is no panel edge.
  "per4max-court": {
    file: "assets/3d/share-card/court.webp",
    pos: "50% 50%",
    subject: 538,
  },
  "per4max-apart": {
    file: "assets/3d/share-card/apart.webp",
    pos: "50% 50%",
    subject: 532,
  },
  "rcos-desktop": { compose: "rcosDesktop", pos: "50% 50%" },
  "ambassadors-pair": { compose: "ambassadorsPair", pos: "50% 50%" },
  "ryan-forehand-graded": { compose: "ryanForehandGraded", pos: "50% 50%" },
  "paddle-raise-graded": { compose: "paddleRaiseGraded", pos: "50% 50%" },
};

const PANEL = { w: 1320, h: 1386 }; // a split card's photo panel, ~10% over 2x
const PANEL_BG = "#0C0C0E"; // the card's own ink (src/og/card.html)
const COMPOSE_DIR = join(ROOT, "node_modules", ".cache", "atl-og-render", "compose");
function im(args) {
  execFileSync("convert", args);
}
// A soft orange glow on the card's ink, the same accent the split card uses.
function panelBase(out) {
  im([
    "-size",
    `${PANEL.w}x${PANEL.h}`,
    `xc:${PANEL_BG}`,
    "(",
    "-size",
    `${PANEL.w}x${PANEL.h}`,
    "radial-gradient:rgba(255,92,57,0.30)-rgba(12,12,14,0)",
    ")",
    "-compose",
    "over",
    "-composite",
    out,
  ]);
}
// A picture with rounded corners and a drop shadow, centred on the panel.
// `w` is its drawn width in panel pixels; it must not exceed the source width.
function placeRounded(base, src, w, radius, out, { frame = null } = {}) {
  const { w: sw, h: sh } = intrinsic(src);
  if (w > sw) throw new Error(`${src} would be upscaled (${w} > ${sw})`);
  const b = frame ? frame.px : 0;
  const pw = w + 2 * b;
  const ph = Math.round((sh * w) / sw) + 2 * b;
  const tmp = join(COMPOSE_DIR, `tmp-${process.pid}-${Date.now()}.png`);
  im([
    join(ROOT, src) + "[0]",
    "-resize",
    `${w}x`,
    ...(frame ? ["-bordercolor", frame.color, "-border", `${b}`] : []),
    "-alpha",
    "set",
    "(",
    "-size",
    `${pw}x${ph}`,
    "xc:black",
    "-fill",
    "white",
    "-draw",
    `roundrectangle 0,0 ${pw - 1},${ph - 1} ${radius},${radius}`,
    ")",
    "-compose",
    "CopyOpacity",
    "-composite",
    "(",
    "+clone",
    "-background",
    "black",
    "-shadow",
    "70x26+0+24",
    ")",
    "+swap",
    "-background",
    "none",
    "-compose",
    "over",
    "-layers",
    "merge",
    "+repage",
    tmp,
  ]);
  im([
    base,
    tmp,
    "-gravity",
    "center",
    "-compose",
    "over",
    "-composite",
    "-flatten",
    out,
  ]);
  rmSync(tmp, { force: true });
}
// One master cropped to a window and fitted to a slot, never upscaled.
function cropTo(src, { cx, cy, w }, slot) {
  const { w: sw, h: sh } = intrinsic(src);
  const h = Math.round((w * slot.h) / slot.w);
  if (w < slot.w) throw new Error(`${src} crop ${w}px would upscale into ${slot.w}px`);
  const x = Math.max(0, Math.min(sw - w, Math.round(cx * sw - w / 2)));
  const y = Math.max(0, Math.min(sh - h, Math.round(cy * sh - h / 2)));
  return [
    join(ROOT, src),
    "-crop",
    `${w}x${h}+${x}+${y}`,
    "+repage",
    "-resize",
    `${slot.w}x${slot.h}!`,
  ];
}
const COMPOSERS = {
  // /adaptive-sports-near-me: the directory as it looks on a phone, the way
  // the page shows it (the .sk-phone frame), on the card's ink.
  asnmPhone(out) {
    panelBase(out);
    placeRounded(
      out,
      "public/images/asnm-directory-tall.37f6e7ecfb.webp",
      600,
      46,
      out,
      {
        frame: { color: "#1f1d1b", px: 14 },
      },
    );
  },
  // /rcos: the directory the students build, as a desktop window.
  rcosDesktop(out) {
    panelBase(out);
    placeRounded(out, "public/images/asnm-directory.f2c97ef83f.webp", 1200, 22, out, {
      frame: { color: "#1f1d1b", px: 10 },
    });
  },
  // /ambassadors: both ambassadors, one above the other. Juan serving (the
  // /juan master) and Karen on the water (the /karen master).
  ambassadorsPair(out) {
    const gap = 10;
    const slot = { w: PANEL.w, h: Math.floor((PANEL.h - gap) / 2) };
    im([
      "-size",
      `${PANEL.w}x${PANEL.h}`,
      `xc:${PANEL_BG}`,
      "(",
      ...cropTo("assets/photos/juan-serve.jpg", { cx: 0.6, cy: 0.36, w: 2500 }, slot),
      ")",
      "-geometry",
      "+0+0",
      "-composite",
      "(",
      ...cropTo(
        "assets/photos/karen-waterskiing.jpg",
        { cx: 0.52, cy: 0.5, w: 2500 },
        slot,
      ),
      ")",
      "-geometry",
      `+0+${PANEL.h - slot.h}`,
      "-composite",
      "-quality",
      "92",
      out,
    ]);
  },
  // /us-open-2027 (Dec 18 2026): Ryan Anthony's square monochrome hero photo,
  // pure grayscale luminance grade only (deepens flat fence shadows without
  // tinting the photo). 1400x1400 -> 630x630 at 2x DSF (0.90x, no upscaling).
  ryanForehandGraded(out) {
    im([
      join(ROOT, "public/images/ace/ryan-forehand.webp"),
      "-colorspace",
      "Gray",
      "-level",
      "9%,98%,0.92",
      "-sigmoidal-contrast",
      "2.5x52%",
      "-colorspace",
      "sRGB",
      out,
    ]);
  },
  // /chicago-classic (Dec 19 2026): Juan Ortiz raising his paddle on the dark
  // indoor court, cropped square so his wheel commits cleanly across the bottom
  // edge and graded pure monochrome with zero color cast. 2320x2320 -> 1400x1400
  // -> 630x630 at 2x DSF (0.90x, no upscaling).
  paddleRaiseGraded(out) {
    im([
      join(ROOT, "assets/photos/paddle-raise.jpg"),
      "-crop",
      "2320x2320+1400+110",
      "+repage",
      "-resize",
      "1400x1400",
      "-colorspace",
      "Gray",
      "-level",
      "10%,97%,0.92",
      "-sigmoidal-contrast",
      "3x50%",
      "-colorspace",
      "sRGB",
      "-quality",
      "94",
      out,
    ]);
  },
};
function resolvePhoto(name) {
  const photo = PHOTOS[name];
  if (!photo || !photo.compose || photo.file) return photo;
  mkdirSync(COMPOSE_DIR, { recursive: true });
  const out = join(COMPOSE_DIR, `${name}.jpg`);
  COMPOSERS[photo.compose](out);
  photo.file = out.slice(ROOT.length + 1);
  return photo;
}

// ---- the home header's wall, at card size (Nov 16 2026) --------------------
// Alec: the card should take "what we've done so well with the main header on
// the landing page". So the home card is that header: the wall's own panel files
// (public/images/hero/panels, already graded black and white and dimmed by
// depth, so the card and the page are the same pictures) at the same places.
//
// The numbers are COPIED from the hero's inline <style> in public/index.html
// rather than read from it. A card is a versioned picture: if the page's wall
// changes, this card must not quietly change at the same URL. Change it here,
// on a new filename, when the card should follow.
//
// The page's desktop video panels (whitecap, dink, smile-close, grin) show their
// stills here: a share card does not move, and the stills are the faces.
const HERO_PANELS = JSON.parse(
  readFileSync(join(ROOT, "public/images/hero/panels/hashes.json"), "utf8"),
);
function heroPanel(name) {
  const file = HERO_PANELS[`${name}.webp`];
  if (!file) throw new Error(`hero panel not found: ${name}`);
  return `public/images/hero/panels/${file}`;
}
const HOME_WALL = {
  // On the page the wall is 1.7 times as wide as the hero is tall, pinned right.
  // The card is 630 tall, so the same box is 1071 wide from x = 129.
  box: { left: 129, top: 0, width: 1071, height: 630 },
  // [panel, depth (1 back, 2 mid, 3 front), left %, top %, width %, rotation deg]
  panels: [
    ["serve", 1, 2, 58, 15, -0.7],
    ["rally", 1, 19, 76, 16, 0.6],
    ["court", 1, 76, 26, 15, -0.5],
    ["shout", 1, 51, 22, 10, 0.9],
    ["close-dink", 1, 66, 36, 11, -0.8],
    ["paddle", 1, 62, 80, 11, 0.7],
    ["lobby", 1, 34, 64, 11, -0.6],
    ["bench", 1, 27, 30, 14, 0.5],
    ["fence", 1, -27, 40, 15, 0.6],
    ["drive", 1, -17, 60, 15, -0.5],
    ["profile", 1, 47, 38, 10, -0.8],
    ["toss", 2, 69, 0, 17, 0.5],
    ["whitecap", 2, 44, 4, 12, -0.9],
    ["laugh", 2, 5, 74, 13, 0.8],
    ["reach", 2, 90, 40, 14, -0.6],
    ["swing", 2, 54, 56, 11, 0.9],
    ["seated", 2, 87, 70, 13, 0.6],
    ["grin", 3, 77, 42, 11.5, -0.5],
    ["lanyard", 2, 88, 14, 11, 0.6],
    // The page has net at 53%; here the lockup sits above the headline, so the
    // type block runs lower and net drops to clear the descenders of "sports."
    ["net", 3, 17, 63, 17, -0.7],
    ["smile-close", 3, 82, 4, 16, 0.7],
    ["dink", 3, 57, 10, 19, -0.6],
    ["brian", 3, 41, 55, 16, 0.5],
    ["forehand", 3, 62, 69.7, 27, -0.4],
  ],
};

// THE CARDS. `headline` takes one <em> for the italic orange accent.
//
// Every headline is the page's OWN h1, not new copy. A share card is the page's
// first impression, so inventing a line for it would put an unapproved promise
// in front of people before they ever reach the page, and would drift the day
// the page is edited. docs/CONTENT.md owns these words.
//
// Only the pages people actually send to each other get their own card. Every
// other page falls back to the default, which is now worth falling back to.
const MONO = { variant: "mono", size: 74, measure: "13ch" };
// The photo-led default. See the .athlete block in src/og/card.html for why this
// replaced MONO as the house style on 2026-09-09.
const ATHLETE = { variant: "athlete", size: 76, measure: "13ch" };
const CARDS = {
  // NEW FILENAMES, NOT NEW CONTENT AT THE OLD PATHS. Assets ship with a 30-day
  // cache header, so a card that changes design at the same URL keeps serving
  // the old picture to every platform and thread that already scraped it — the
  // most-shared link would be the last one to update. Same rule the v2 cards
  // followed; -v3-athlete is theirs.
  // The home card moves on its own path for the same cache reason the -v3
  // rename was made: a card that changes picture at an old URL keeps serving the
  // old picture to every thread that scraped it. v4 (2026-09-10) was one colour
  // photo; v5 (Nov 16 2026) is the home header as a card, with the primary
  // lockup. The full stop sits inside the accent, as it does on the page.
  home: {
    variant: "wall",
    wall: HOME_WALL,
    size: 84,
    measure: "11ch",
    logo: 96,
    gap: 44,
    out: "public/images/og/home-v5-wall.jpg",
    page: "index.html",
    headline: "Your place in <em>adaptive sports.</em>",
  },
  donate: {
    ...ATHLETE,
    photo: "court-swing",
    out: "public/images/og/donate-v3-athlete.jpg",
    page: "donate.html",
    headline: "Put an athlete <em>in the game</em>.",
  },
  road: {
    ...ATHLETE,
    photo: "chair-drive",
    size: 66,
    measure: "15ch",
    out: "public/images/og/road-v5-season.jpg",
    page: "road.html",
    headline: "The Road to the <em>US Open</em>.",
  },
  popcorn: {
    ...ATHLETE,
    photo: "chair-drive",
    size: 62,
    measure: "16ch",
    out: "public/images/og/popcorn-v4-content.jpg",
    page: "popcorn.html",
    headline: "Popcorn that helps <em>athletes play</em>.",
  },
  "hustle-and-heart": {
    ...ATHLETE,
    photo: "paddle-portrait",
    size: 70,
    measure: "14ch",
    out: "public/images/og/hustle-and-heart-v5-check.jpg",
    page: "hustle-and-heart.html",
    headline: "More than <em>a check</em>.",
  },
  // An athlete profile card is the page's h1 and nothing else (GATE 0), and for
  // a profile that is exactly right: the card is a poster with his name on it,
  // sent by him, to people who know him.
  juan: {
    ...ATHLETE,
    photo: "juan-serve",
    size: 104,
    measure: "7ch",
    out: "public/images/og/juan-v2-serve.jpg",
    page: "juan.html",
    headline: "Juan <em>Ortiz</em>",
  },
  // Karen's profile (Nov 8 2026): her name, on the AMP water-skiing frame.
  karen: {
    ...ATHLETE,
    photo: "karen",
    size: 104,
    measure: "8ch",
    out: "public/images/og/karen-v1-water.jpg",
    page: "karen.html",
    headline: "Karen <em>Atkinson</em>",
  },
  // Juan's Bread & Butter page (Nov 8 2026): Juan with his paddle up, so the
  // card is about the paddle without carrying the brand's own art.
  // v2 (Nov 11 2026): the page's h1 became "Help his crew compete." when the
  // road became the crew's season of tournament travel, so the card moves to a
  // new path and threads that scraped v1 fetch the new line.
  "bread-and-butter": {
    ...ATHLETE,
    photo: "paddle-raise",
    size: 64,
    measure: "14ch",
    out: "public/images/og/bread-and-butter-v4-medals.jpg",
    page: "bread-and-butter.html",
    headline: "Three Locos. <em>Four medals.</em>",
  },
  // /selkirk: an unlisted page for one reader (noindex, not in the sitemap).
  // A card still matters: the link gets pasted into a chat. v2 (Alec, Nov 13
  // 2026: "Can the open graph image be ATL logo and Selkirk logo?"): the chat
  // preview prints "A proposal for Selkirk Sport" under it, so the card is the
  // two logos. Selkirk's light lockup is its own file from selkirk.com. v3
  // stacks them, one per row, so both read in a chat thumbnail. v4 uses our
  // primary lockup, so ADAPT TO LIFE is as bold as SELKIRK. v5 (Alec, Nov 18
  // 2026: "What if we add a yellow glowing X"): the x between them is the
  // optic yellow partner mark the page uses, glowing.
  selkirk: {
    variant: "logos",
    logos: { partner: "assets/logos/selkirk-primary-light.png", alt: "Selkirk" },
    out: "public/images/og/selkirk-v5-x.jpg",
    page: "selkirk.html",
  },
  // /spooky-spokes: public spotlight for Spooky Spokes in Cincinnati.
  "spooky-spokes": {
    ...ATHLETE,
    photo: "chair-drive",
    size: 68,
    measure: "13ch",
    out: "public/images/og/spooky-spokes-v1-cincy.jpg",
    page: "spooky-spokes.html",
    headline: "Spooky <em>Spokes</em>",
  },
  // /spooky-spokes-proposal: unlisted proposal for Tom Crutchfield & Spooky Spokes.
  "spooky-spokes-proposal": {
    variant: "logos",
    logos: { partner: "assets/logos/spooky-spokes-light.png", alt: "Spooky Spokes" },
    out: "public/images/og/spooky-spokes-proposal-v1-x.jpg",
    page: "spooky-spokes-proposal.html",
  },
  // Guides (scripts/build-guides.mjs): each card is the guide's h1.
  "sport-wheelchair-cost": {
    ...ATHLETE,
    photo: "chair-drive",
    size: 64,
    measure: "13ch",
    out: "public/images/og/guide-sport-wheelchair-cost-v1-card.jpg",
    page: "sport-wheelchair-cost.html",
    headline: "What a sport wheelchair <em>really costs.</em>",
  },
  "sponsor-adaptive-athletes": {
    ...ATHLETE,
    photo: "cap-profile",
    size: 70,
    measure: "12ch",
    out: "public/images/og/guide-sponsor-adaptive-athletes-v1-card.jpg",
    page: "sponsor-adaptive-athletes.html",
    headline: "Sponsor an athlete <em>in Chicago.</em>",
  },
  "corporate-matching": {
    ...ATHLETE,
    photo: "paddle-portrait",
    size: 64,
    measure: "13ch",
    out: "public/images/og/guide-corporate-matching-v1-card.jpg",
    page: "corporate-matching.html",
    headline: "Double your gift with <em>an employer match.</em>",
  },
  // The blog (scripts/build-blog.mjs reads the post card paths from
  // data/blog.mjs): the hub, then one card per post, each its page's h1.
  blog: {
    ...ATHLETE,
    photo: "paddle-portrait",
    size: 66,
    measure: "12ch",
    out: "public/images/og/blog-v1-card.jpg",
    page: "blog.html",
    headline: "Building adaptive sports, <em>in public.</em>",
  },
  "blog-juan-ortiz-rolling-forward": {
    ...ATHLETE,
    photo: "paddle-raise",
    size: 62,
    measure: "13ch",
    out: "public/images/og/blog-juan-ortiz-rolling-forward-v1-card.jpg",
    page: "blog/juan-ortiz-rolling-forward.html",
    headline: "&ldquo;When life challenges you, <em>take the challenge.</em>&rdquo;",
  },
  "blog-juan-ortiz-miracle-shots": {
    ...ATHLETE,
    photo: "juan-serve",
    size: 72,
    measure: "11ch",
    out: "public/images/og/blog-juan-ortiz-miracle-shots-v1-card.jpg",
    page: "blog/juan-ortiz-miracle-shots.html",
    headline: "&ldquo;Sport opened doors <em>for me.</em>&rdquo;",
  },
  "blog-brian-liss": {
    ...ATHLETE,
    photo: "brian-slk",
    size: 72,
    measure: "11ch",
    out: "public/images/og/blog-brian-liss-v1-card.jpg",
    page: "blog/brian-liss.html",
    headline: "&ldquo;The chair didn&rsquo;t <em>fix me.</em>&rdquo;",
  },
  // Event stories (scripts/build-event-pages.mjs reads these paths from
  // data/event-stories.mjs). Amanda mid-swing for Monster Smash, where she
  // medaled; Juan serving for the division he asked for.
  "monster-smash-2026": {
    ...ATHLETE,
    photo: "court-swing",
    size: 72,
    measure: "12ch",
    out: "public/images/og/event-monster-smash-2026-v1-card.jpg",
    page: "events/monster-smash-2026.html",
    headline: "Six medals at <em>Monster Smash.</em>",
  },
  "app-vlasic-classic-2026": {
    ...ATHLETE,
    photo: "juan-serve",
    size: 66,
    measure: "13ch",
    out: "public/images/og/event-app-vlasic-classic-2026-v1-card.jpg",
    page: "events/app-vlasic-classic-2026.html",
    headline: "The APP Tour&rsquo;s first <em>wheelchair division.</em>",
  },
  // Brick House card (Open Court wording, Nov 11 2026). Split, not athlete: see "brickhouse-hero" above.
  // Same photograph and split treatment. v2 because the headline changed after
  // the reopening, and an old URL would keep serving the old line.
  brickhouse: {
    variant: "split",
    photo: "brickhouse-hero",
    size: 66,
    measure: "11ch",
    out: "public/images/og/brickhouse-v4-open.jpg",
    page: "brickhouse.html",
    headline: "Brick House keeps <em>the court open.</em>",
  },
  // The Chicago Classic (v2, Dec 19 2026): sibling to /us-open-2027. Wheelie
  // Big Dills badge + "First Annual Tournament" up top, bold 82px headline and
  // "Wheelchair Pickleball", partner logos (The Picklr Mount Prospect & APA
  // Tournaments) at bottom, beside Juan Ortiz in pure monochrome.
  "chicago-classic": {
    variant: "event",
    photo: "paddle-raise-graded",
    badge: {
      file: "brand/wheelie-big-dills/wheelie-big-dills-badge-transparent.png",
      alt: "Wheelie Big Dills",
      top: "First Annual",
      sub: "Tournament",
    },
    partners: {
      label: "With our partners",
      items: [
        {
          file: "public/images/partners/picklr-mount-prospect-white.png",
          alt: "The Picklr Mount Prospect",
          height: 54,
        },
        {
          file: "public/images/brands/apa-tournaments.webp",
          alt: "APA Tournaments",
          height: 64,
        },
      ],
    },
    meta: ["Wheelchair Pickleball"],
    scrimW: 72,
    padY: 52,
    midGap: 32,
    metaGap: 20,
    metaSize: 24,
    size: 82,
    measure: "466px",
    out: "public/images/og/chicago-classic-v2-partners.jpg",
    page: "chicago-classic.html",
    headline: "The Chicago <em>Classic.</em>",
  },
  // The 2027 US Open Player Lottery (v2, Dec 18 2026): Ryan Anthony's square
  // hero photo on the right with the official US Open logo, bold 82px headline,
  // dates, and Adapt To Life's primary lockup (no partner "X": they run the
  // lottery, we share the guide).
  "us-open-2027": {
    variant: "event",
    photo: "ryan-forehand-graded",
    eventLogo: {
      file: "public/images/brands/us-open-pickleball-white.svg",
      alt: "Franklin US Open Pickleball Championships",
    },
    logoSupplies: "US Open",
    meta: ["Jan 13 to 19", "Free to enter"],
    size: 82,
    measure: "466px",
    out: "public/images/og/us-open-2027-v2-ryan.jpg",
    page: "us-open-2027.html",
    headline: "2027 <em>Player Lottery.</em>",
  },
  // The crew's page: Juan serving, in the split treatment. v5 (2026-11-07)
  // because the crew's title became "Chicago Pickleball: Wheelie Big Dills",
  // and an old URL would keep serving the old name. v4 was drawn outside this
  // script (badge, kicker line, system type); this one is the house card, and
  // gate 0 keeps it equal to the page's h1.
  pickleball: {
    variant: "split",
    photo: "juan-serve",
    size: 66,
    measure: "9ch",
    out: "public/images/og/pickleball-v5-name.jpg",
    page: "pickleball.html",
    headline: "Chicago Pickleball: <em>Wheelie Big Dills</em>",
  },
  // Partner pages: the same split treatment.
  picklr: {
    variant: "split",
    photo: "court-swing",
    size: 72,
    measure: "9ch",
    out: "public/images/og/picklr-v1-partner.jpg",
    page: "picklr.html",
    headline: "Open play, <em>open doors</em>.",
  },
  "chicago-adaptive-sports": {
    variant: "split",
    photo: "juan-portrait",
    size: 76,
    measure: "8ch",
    out: "public/images/og/chicago-adaptive-sports-v1-partner.jpg",
    page: "chicago-adaptive-sports.html",
    headline: "Push. Play. <em>Persist</em>.",
  },
  // AMP Adaptive Sports, partner nonprofit (Nov 6 2026). Karen on the water
  // at Lauderdale Lakes, from the same master the /karen card uses; the line
  // is AMP's own, from their gear.
  amp: {
    variant: "split",
    photo: "karen",
    size: 76,
    measure: "8ch",
    out: "public/images/og/amp-v1-partner.jpg",
    page: "amp.html",
    headline: "Active. Mobile. <em>Proud</em>.",
  },
  // PER4MAX, our partner wheelchair maker (v2, Dec 24 2026). Alec: put the 3D
  // model and the PER4MAX logo on the card. The line is still the page's h1; the
  // chair is the page's own Thunder Pickleball. The logo is PER4MAX's artwork
  // redrawn as a vector, because their published file is only 301px wide.
  per4max: {
    variant: "studio",
    photo: "per4max-court",
    eventLogo: { file: "assets/logos/per4max-light.svg", alt: "PER4MAX" },
    size: 100,
    measure: "480px",
    out: "public/images/og/per4max-v2-3d.jpg",
    page: "per4max.html",
    headline: "The chair is half <em>the game.</em>",
  },
  // The 3D catalog (v3, Dec 24 2026): exploded blueprint/schematic view of the
  // Thunder Basketball — wider spread, luminous CAD wireframe edges, dashed
  // assembly trajectories, anchor reticles, and concentric HUD calibration rings.
  "per4max-catalog": {
    variant: "studio",
    photo: "per4max-apart",
    eventLogo: { file: "assets/logos/per4max-light.svg", alt: "PER4MAX" },
    size: 92,
    measure: "430px",
    out: "public/images/og/per4max-catalog-v3-blueprint.jpg",
    page: "per4max-catalog.html",
    headline: "What is a <em>sports chair?</em>",
  },
  // Rensselaer Center for Open Source, our technology partner (Dec 2026).
  // The line is the page's h1. The panel is the directory the students build,
  // as a desktop window, so the card no longer repeats Karen's water frame
  // from /karen and /amp.
  rcos: {
    variant: "split",
    photo: "rcos-desktop",
    size: 76,
    measure: "8ch",
    out: "public/images/og/rcos-v1-partner.jpg",
    page: "rcos.html",
    headline: "It started over <em>lunch.</em>",
  },
  // Partner club card, same split treatment as Brick House.
  ace: {
    variant: "split",
    photo: "ace-fistbump",
    size: 66,
    measure: "11ch",
    out: "public/images/og/ace-v4-partner.jpg",
    page: "ace.html",
    headline: "Something Chicago <em>hasn&rsquo;t seen</em>.",
  },
  // ---- the team, the partners, the directory, the ambassadors (Dec 2026) --
  // Four pages people send to each other that still shared the home card.
  // Each line is its page's h1, like every card here.
  about: {
    variant: "split",
    photo: "coaching-split",
    size: 70,
    measure: "9ch",
    out: "public/images/og/about-v1-team.jpg",
    page: "about.html",
    headline: "Built by the community <em>it serves.</em>",
  },
  sponsorship: {
    variant: "split",
    photo: "ace-fistbump-split",
    size: 80,
    measure: "10ch",
    out: "public/images/og/sponsorship-v1-partners.jpg",
    page: "sponsorship.html",
    headline: "Grow adaptive sports <em>with us.</em>",
  },
  asnm: {
    variant: "split",
    photo: "asnm-phone",
    size: 76,
    measure: "8ch",
    out: "public/images/og/asnm-v1-directory.jpg",
    page: "adaptive-sports-near-me.html",
    headline: "Find a program <em>near you.</em>",
  },
  ambassadors: {
    variant: "split",
    photo: "ambassadors-pair",
    size: 70,
    measure: "11ch",
    out: "public/images/og/ambassadors-v1-program.jpg",
    page: "ambassadors.html",
    headline: "Bring the next athlete <em>into the game.</em>",
  },
  volunteer: {
    ...ATHLETE,
    photo: "cap-profile",
    out: "public/images/og/volunteer-v3-athlete.jpg",
    page: "volunteer.html",
    headline: "Your place on <em>this team</em>.",
  },
};

// One card per volunteer role, derived from data/volunteer-roles.mjs rather than
// listed here. Twenty-seven hand-maintained rows would drift from the board the
// first time a role was renamed, and the whole point of these cards is that a
// post about ONE role shows that role's name in the preview.
//
// The <em> around the last word is what gives the card its orange accent, and it
// costs nothing against GATE 0: that gate strips tags from the card headline and
// the page h1 before comparing, so the markup is free.
//
// Wider measure than the editorial cards because a role title is a noun phrase
// rather than a sentence, and "Sponsorship and partnership lead" needs the room.
for (const r of ROLES) {
  const words = r.name.split(" ");
  const accented =
    words.length > 1
      ? `${words.slice(0, -1).join(" ")} <em>${words[words.length - 1]}</em>`
      : `<em>${r.name}</em>`;
  CARDS[`role-${r.slug}`] = {
    // The roles are children of /volunteer, so they carry /volunteer's athlete.
    // One shared frame across 27 cards is right here in a way it was NOT right
    // across the six editorial cards: those are six different propositions and
    // needed to look different in a feed; these are one proposition with 27
    // job titles, and the title is the thing that has to change.
    ...ATHLETE,
    size: 68,
    measure: "16ch",
    photo: "cap-profile",
    out: `public/images/og/role-${r.slug}-v3-athlete.jpg`,
    page: `volunteer/${r.slug}.html`,
    headline: accented,
  };
}

// ---- candidate sets: same content, three treatments, for a design review ----
const LINE = "Your place in <em>adaptive sports</em>.";
// The photo panel in a split card is ~150px wide in a chat thread, so the
// subject is zoomed until she holds it at that size.
const SPLIT = {
  variant: "split",
  photo: "karen",
  headline: LINE,
  size: 74,
  measure: "12ch",
  zoom: "auto 168%",
  pos: "56% 34%",
};
const CANDIDATES = {
  "m1-home-black": {
    out: "m1-home-black.jpg",
    variant: "mono",
    photo: "black",
    headline: "Your place in <em>adaptive sports</em>.",
    size: 76,
    measure: "13ch",
  },
  "m3-donate-black": {
    out: "m3-donate-black.jpg",
    variant: "mono",
    photo: "black",
    headline: "Put an athlete <em>in the game</em>.",
    size: 76,
    measure: "13ch",
  },
  "m4-home-fire": {
    out: "m4-home-fire.jpg",
    variant: "mono",
    photo: "fire",
    headline: "Your place in <em>adaptive sports</em>.",
    size: 76,
    measure: "13ch",
  },
  // ---- athlete set, 2026-09-09 -------------------------------------------
  "a-home-paddle": {
    out: "a-home-paddle.jpg",
    variant: "athlete",
    photo: "paddle-portrait",
    headline: "Your place in <em>adaptive sports</em>.",
    size: 76,
    measure: "13ch",
  },
  "a-home-cap": {
    out: "a-home-cap.jpg",
    variant: "athlete",
    photo: "cap-profile",
    headline: "Your place in <em>adaptive sports</em>.",
    size: 76,
    measure: "13ch",
  },
  "a-donate-swing": {
    out: "a-donate-swing.jpg",
    variant: "athlete",
    photo: "court-swing",
    headline: "Put an athlete <em>in the game</em>.",
    size: 76,
    measure: "13ch",
  },
  "a-donate-drive": {
    out: "a-donate-drive.jpg",
    variant: "athlete",
    photo: "chair-drive",
    headline: "Put an athlete <em>in the game</em>.",
    size: 76,
    measure: "13ch",
  },
  "a-volunteer": {
    out: "a-volunteer.jpg",
    variant: "athlete",
    photo: "paddle-portrait",
    headline: "Your place on <em>this team</em>.",
    size: 76,
    measure: "13ch",
  },
  "a-hustle": {
    out: "a-hustle.jpg",
    variant: "athlete",
    photo: "court-swing",
    headline: "Keep your game <em>going</em>.",
    size: 70,
    measure: "14ch",
  },

  "b-paper": {
    out: "b-paper.jpg",
    variant: "light",
    headline: LINE,
    size: 96,
    measure: "13ch",
  },
  "c-split": { ...SPLIT, out: "c-split.jpg" },
  "d-split-light": { ...SPLIT, out: "d-split-light.jpg", variant: "split light" },
};

const args = process.argv.slice(2);
const outIdx = args.indexOf("--out");
const outDir = outIdx >= 0 ? args[outIdx + 1] : null;
// guard the -1 case: without --out, outIdx+1 is 0 and would eat the first name
const names = args.filter(
  (a, i) => !a.startsWith("--") && !(outIdx >= 0 && i === outIdx + 1),
);
const set = outDir ? CANDIDATES : CARDS;
const todo = names.length ? names : Object.keys(set);

// The mark is the site's own SVG, recoloured per variant. Inlined so the
// headless render never depends on a file:// image resolving.
const logoSrc = readFileSync(join(ROOT, "brand/atl-logo-v2-option2-ui.svg"), "utf8");
function mark(variant) {
  const body = (variant || "").includes("light") ? "#1C1A15" : "#F7F4EE";
  return logoSrc.replace(/currentColor/g, body);
}

// The identity set's primary lockup (the mark with ADAPT TO LIFE beside it),
// reversed for a dark card: its near black becomes the palette's off-white.
// Used where our name stands beside a partner's, so it must read as large.
const primaryReversed =
  "data:image/svg+xml;base64," +
  Buffer.from(
    readFileSync(join(ROOT, "brand/identity/atl-primary.svg"), "utf8").replace(
      /#3b3b46/gi,
      "#F9F7F2",
    ),
  ).toString("base64");

function dataUri(rel) {
  const buf = readFileSync(join(ROOT, rel));
  const mime = rel.endsWith(".svg")
    ? "image/svg+xml"
    : rel.endsWith(".webp")
      ? "image/webp"
      : rel.endsWith(".png")
        ? "image/png"
        : "image/jpeg";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

function intrinsic(rel) {
  const [w, h] = execFileSync(
    "identify",
    ["-format", "%w %h", join(ROOT, rel) + "[0]"],
    { encoding: "utf8" },
  )
    .trim()
    .split(" ")
    .map(Number);
  return { w, h };
}

// A wall's panels with their files inlined and their intrinsic sizes, which set
// each panel's aspect ratio exactly as the page's markup does.
function resolveWall(wall) {
  return {
    box: wall.box,
    scrim: wall.scrim,
    panels: wall.panels.map(([name, depth, left, top, width, r, pos]) => {
      const file = heroPanel(name);
      return {
        name,
        depth,
        left,
        top,
        width,
        r,
        pos,
        ...intrinsic(file),
        uri: dataUri(file),
      };
    }),
  };
}

// How much the crop stretches the source. The card renders at deviceScaleFactor
// DSF, so the photo element's device-pixel box is its CSS box times DSF; the
// two background-size modes we use resolve as below. >1 means upscaling, which
// reads as mush on a retina screen and cannot be recovered later.
function sourceScale({ box, src, zoom }) {
  let renderedH;
  const m = /auto\s+([\d.]+)%/.exec(zoom || "");
  if (m) renderedH = box.h * (parseFloat(m[1]) / 100);
  else renderedH = box.h * Math.max(box.w / box.h / (src.w / src.h), 1); // cover
  return (renderedH * DSF) / src.h;
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
});
const page = await browser.newPage({
  viewport: { width: W, height: H },
  deviceScaleFactor: 2,
});
await page.goto(`file://${join(ROOT, "src/og/card.html")}`);
await page.waitForFunction(() => document.fonts.ready.then(() => true));

let failed = false;
for (const name of todo) {
  const card = set[name];
  if (!card) {
    console.error(`unknown card: ${name}`);
    failed = true;
    continue;
  }
  const photo = card.photo ? resolvePhoto(card.photo) : null;

  // GATE 0 — the headline IS the page's h1 (or an element marked
  // data-og-headline when a hero mark holds the event name). Without this the
  // two drift the first time the page is edited, and the drift is invisible on
  // the site. A logos card has no headline (the chat preview prints the title).
  if (card.page && card.headline) {
    const decode = (s) =>
      s
        ?.replace(/<[^>]*>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&rsquo;/g, "\u2019")
        .replace(/&lsquo;/g, "\u2018")
        .replace(/&rdquo;/g, "\u201D")
        .replace(/&ldquo;/g, "\u201C")
        .replace(/&nbsp;/g, " ")
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
        .replace(/\s+/g, " ")
        .trim();
    const pageHtml = readFileSync(join(ROOT, "public", card.page), "utf8");
    const marked = pageHtml.match(
      /<[^>]*\bdata-og-headline\b[^>]*>([\s\S]*?)<\/[a-z0-9]+>/i,
    )?.[1];
    const h1 = decode(marked ?? pageHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1]);
    const line = decode(card.headline);
    // Explicit logo-supplied-words exception (Opus, Dec 18 2026): when an
    // official event logo sits directly above the headline, avoid repeating
    // the event's name in the headline, while still enforcing exact h1 match.
    const expected =
      card.eventLogo && card.logoSupplies
        ? h1?.replace(card.logoSupplies, "").replace(/\s+/g, " ").trim()
        : h1;
    const normMarked = (s) =>
      s
        ?.replace(/^The\s+/i, "")
        .replace(/\.$/, "")
        .trim();
    const matches = marked
      ? normMarked(expected) === normMarked(line)
      : expected === line;
    if (!matches) {
      failed = true;
      console.log(
        `FAIL ${name.padEnd(18)} headline does not match ${card.page} ${marked ? "data-og-headline" : "h1"}\n` +
          `       card: ${line}\n       page: ${h1}`,
      );
      continue;
    }
  }

  await page.evaluate(
    async ({
      card,
      markSvg,
      photoUri,
      pos,
      zoom,
      logoUri,
      eventLogoUri,
      badgeUri,
      partnerItems,
      atlUri,
      wall,
    }) => {
      const el = document.getElementById("card");
      el.className = `card${card.variant ? " " + card.variant : ""}`;
      document.getElementById("mark").innerHTML = markSvg;
      document.getElementById("headline").innerHTML = card.headline || "";
      const evLogo = document.getElementById("eventLogo");
      const evBadgeRow = document.getElementById("eventBadgeRow");
      const evBadge = document.getElementById("eventBadge");
      const evKicker = document.getElementById("eventKicker");
      const evMeta = document.getElementById("eventMeta");
      const evAtl = document.getElementById("eventAtl");
      const evPartners = document.getElementById("eventPartners");
      const evPartnersLabel = document.getElementById("eventPartnersLabel");
      const evPartnersRow = document.getElementById("eventPartnersRow");
      const decodes = [];
      if (eventLogoUri) {
        evLogo.src = eventLogoUri;
        evLogo.alt = card.eventLogo.alt || "";
        evLogo.hidden = false;
        decodes.push(evLogo.decode());
      } else {
        evLogo.hidden = true;
        evLogo.removeAttribute("src");
      }
      if (badgeUri) {
        evBadge.src = badgeUri;
        evBadge.alt = card.badge.alt || "";
        evKicker.innerHTML = `${card.badge.top || ""}<b>${card.badge.sub || ""}</b>`;
        evBadgeRow.hidden = false;
        decodes.push(evBadge.decode());
      } else {
        evBadgeRow.hidden = true;
        evBadge.removeAttribute("src");
        evKicker.innerHTML = "";
      }
      if (
        atlUri &&
        ["event", "studio"].includes(card.variant) &&
        !partnerItems?.length
      ) {
        evAtl.src = atlUri;
        evAtl.hidden = false;
        decodes.push(evAtl.decode());
      } else {
        evAtl.hidden = true;
        evAtl.removeAttribute("src");
      }
      if (partnerItems?.length) {
        evPartnersLabel.textContent = card.partners.label || "";
        evPartnersRow.innerHTML = "";
        for (const item of partnerItems) {
          const img = document.createElement("img");
          img.src = item.uri;
          img.alt = item.alt || "";
          img.style.height = `${item.height}px`;
          evPartnersRow.append(img);
          decodes.push(img.decode());
        }
        evPartners.hidden = false;
      } else {
        evPartners.hidden = true;
        evPartnersLabel.textContent = "";
        evPartnersRow.innerHTML = "";
      }
      if (decodes.length) await Promise.all(decodes);
      if (card.meta?.length) {
        evMeta.innerHTML = card.meta
          .map((t) => `<span>${t}</span>`)
          .join('<span class="event-dot" aria-hidden="true"></span>');
        evMeta.hidden = false;
      } else {
        evMeta.hidden = true;
        evMeta.innerHTML = "";
      }
      el.style.setProperty("--size", `${card.size}px`);
      el.style.setProperty("--measure", card.measure);
      for (const [prop, val] of [
        ["--logo", card.logo && `${card.logo}px`],
        ["--gap", card.gap && `${card.gap}px`],
        ["--scrim-w", card.scrimW && `${card.scrimW}px`],
        ["--pad-y", card.padY && `${card.padY}px`],
        ["--mid-gap", card.midGap && `${card.midGap}px`],
        ["--meta-gap", card.metaGap && `${card.metaGap}px`],
        ["--meta-size", card.metaSize && `${card.metaSize}px`],
        ["--scrim", wall?.scrim],
      ])
        if (val) el.style.setProperty(prop, val);
        else el.style.removeProperty(prop);

      // The wall: built fresh per card, in the page's own layer order.
      const stage = document.getElementById("wall");
      stage.innerHTML = "";
      const primary = document.getElementById("primary");
      primary.removeAttribute("src");
      if (wall) {
        const layer = (cls) => {
          const d = document.createElement("div");
          d.className = cls;
          return d;
        };
        const box = layer("w-box");
        Object.assign(box.style, {
          left: `${wall.box.left}px`,
          top: `${wall.box.top}px`,
          width: `${wall.box.width}px`,
          height: `${wall.box.height}px`,
        });
        for (const p of wall.panels) {
          const fig = document.createElement("figure");
          fig.className = `w-p d${p.depth}`;
          fig.dataset.name = p.name;
          fig.style.cssText =
            `left:${p.left}%; top:${p.top}%; width:${p.width}%;` +
            ` aspect-ratio:${p.w}/${p.h}; --r:${p.r}deg;` +
            (p.pos ? ` --pos:${p.pos};` : "");
          const img = document.createElement("img");
          img.alt = "";
          img.src = p.uri;
          fig.append(img);
          box.append(fig);
        }
        box.append(layer("w-haze h1"), layer("w-haze h2"));
        stage.append(
          layer("w-sky"),
          box,
          layer("w-scrim"),
          layer("w-grain"),
          layer("w-vig"),
        );
        await Promise.all([...box.querySelectorAll("img")].map((i) => i.decode()));
        primary.src = atlUri;
        await primary.decode();
      }
      const p = document.getElementById("photo");
      const s = document.getElementById("scrim");
      const w = document.getElementById("watermark");
      if (photoUri) {
        p.style.backgroundImage = `url("${photoUri}")`;
        p.style.setProperty("--pos", pos);
        p.style.setProperty("--zoom", zoom || "cover");
        p.hidden = false;
        s.hidden = false;
        w.hidden = true;
        w.innerHTML = "";
      } else {
        p.hidden = true;
        s.hidden = true;
        w.hidden = false;
        w.innerHTML = markSvg;
      }
      const row = document.getElementById("logos");
      if (logoUri) {
        row.innerHTML =
          `<img class="atl" alt="Adapt To Life">` +
          `<svg class="x" viewBox="0 0 100 100" aria-hidden="true"><path d="M17 15 Q48 46 84 86"/><path d="M83 14 Q52 47 15 85"/></svg>` +
          `<img class="partner" alt="${card.logos.alt}">`;
        const atl = row.querySelector("img.atl");
        const img = row.querySelector("img.partner");
        atl.src = atlUri;
        img.src = logoUri;
        await Promise.all([atl.decode(), img.decode()]);
        row.hidden = false;
        w.hidden = true;
        w.innerHTML = "";
      } else {
        row.hidden = true;
        row.innerHTML = "";
      }
    },
    {
      card,
      markSvg: mark(card.variant),
      photoUri: photo ? dataUri(photo.file) : null,
      pos: card.pos || photo?.pos,
      zoom: card.zoom || photo?.zoom,
      logoUri: card.logos ? dataUri(card.logos.partner) : null,
      eventLogoUri: card.eventLogo ? dataUri(card.eventLogo.file) : null,
      badgeUri: card.badge ? dataUri(card.badge.file) : null,
      partnerItems: card.partners?.items?.map((item) => ({
        uri: dataUri(item.file),
        alt: item.alt,
        height: item.height,
      })),
      atlUri: card.logos || card.wall || card.eventLogo ? primaryReversed : null,
      wall: card.wall ? resolveWall(card.wall) : null,
    },
  );

  await page.waitForTimeout(160);

  // GATE 1 — thumbnail legibility + nothing outside the frame
  const probe = await page.evaluate(
    ({ W, H, subject }) => {
      const h1 = document.getElementById("headline");
      const size = parseFloat(getComputedStyle(h1).fontSize);
      const over = [];
      document.querySelectorAll(".inner *, #logos:not([hidden]) *").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (
          r.width > 0 &&
          (r.right > W + 1 || r.left < -1 || r.bottom > H + 1 || r.top < -1)
        ) {
          over.push(
            `${el.tagName}${el.id ? "#" + el.id : ""} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.right)}x${Math.round(r.bottom)}`,
          );
        }
      });
      // In a split card the type must clear the photo seam. A full stop landing
      // on the photograph is invisible at 1200px and obvious at 300px.
      const card = document.getElementById("card");
      const photo = document.getElementById("photo");
      const seam =
        (card.classList.contains("split") || card.classList.contains("event")) &&
        !photo.hidden
          ? photo.getBoundingClientRect().left
          : card.classList.contains("studio")
            ? subject // no panel: the chair itself is the edge
            : null;
      let clear = null;
      if (seam !== null) {
        // measure the inked width of each line, not the block's max-width box
        const r = document.createRange();
        let right = 0;
        h1.childNodes.forEach((n) => {
          r.selectNodeContents(n);
          for (const rect of r.getClientRects()) right = Math.max(right, rect.right);
        });
        clear = Math.round(seam - right);
      }
      const pb = photo.hidden ? null : photo.getBoundingClientRect();
      const img = document.querySelector(
        "#logos:not([hidden]) img.partner, .studio .event-logo:not([hidden])",
      );
      const lb = img ? img.getBoundingClientRect() : null;
      // Wall panels: the layout box (before rotation) against the file, as
      // object-fit: cover scales it.
      const wall = [...document.querySelectorAll("#wall .w-p")].map((f) => {
        const i = f.querySelector("img");
        return {
          name: f.dataset.name,
          scale: Math.max(
            f.offsetWidth / i.naturalWidth,
            f.offsetHeight / i.naturalHeight,
          ),
        };
      });
      return {
        wall,
        logo: lb ? { w: lb.width, h: lb.height, nw: img.naturalWidth } : null,
        size,
        lines: Math.round(h1.getBoundingClientRect().height / (size * 1.02)),
        over,
        clear,
        box: pb ? { w: pb.width, h: pb.height } : null,
      };
    },
    { W, H, subject: photo?.subject ?? null },
  );

  const out = outDir ? join(outDir, card.out) : join(ROOT, card.out);
  mkdirSync(dirname(out), { recursive: true });
  // Render at 2x (2400x1260) and supersample down to 1200x630: serif type at
  // 90px has thin strokes that alias badly when rasterised once at 1x.
  const scratchRoot = join(ROOT, "node_modules", ".cache", "atl-og-render");
  mkdirSync(scratchRoot, { recursive: true });
  const scratch = mkdtempSync(join(scratchRoot, "atl-og-render-"));
  const tmp = join(scratch, `og-2x-${name}.png`);
  try {
    writeFileSync(
      tmp,
      await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: W, height: H } }),
    );
    execFileSync("convert", [
      tmp,
      "-filter",
      "Lanczos",
      "-resize",
      `${W}x${H}`,
      "-strip",
      "-interlace",
      "Plane",
      "-sampling-factor",
      "4:2:0",
      "-quality",
      "86",
      out,
    ]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  const kb = Math.round(statSync(out).size / 1024);
  // A studio card has a partner logo AND a headline, so it answers for both.
  const okLogoSize = !probe.logo || probe.logo.h >= MIN_LOGO_PX;
  const okHeadline = card.logos || probe.size >= MIN_HEADLINE_PX;
  const okSize = okLogoSize && okHeadline;
  const okFrame = probe.over.length === 0;
  const okWeight = statSync(out).size <= BUDGET_BYTES;
  const okSeam = probe.clear === null || probe.clear >= MIN_SEAM_CLEAR;
  // GATE 4 — the crop must not upscale the photograph past MAX_UPSCALE
  const scale =
    photo && probe.box
      ? sourceScale({
          box: probe.box,
          src: intrinsic(photo.file),
          zoom: card.zoom || photo.zoom,
        })
      : null;
  const okScale = scale === null || scale <= MAX_UPSCALE;
  // The partner logo obeys the same no upscaling rule as a photo, measured
  // against the delivered 1200px card: a flat logo is drawn once into it.
  const logoScale = probe.logo ? probe.logo.w / probe.logo.nw : null;
  const okLogo = logoScale === null || logoScale <= MAX_UPSCALE;
  // The same no upscaling rule for every panel of a wall, at render scale.
  const soft = probe.wall
    .map((p) => ({ ...p, scale: p.scale * DSF }))
    .filter((p) => p.scale > MAX_UPSCALE);
  const okWall = soft.length === 0;
  const ok = okSize && okFrame && okWeight && okSeam && okScale && okLogo && okWall;
  if (!ok) failed = true;
  console.log(
    `${ok ? "PASS" : "FAIL"} ${name.padEnd(18)} ${String(kb).padStart(3)}KB  ` +
      [
        probe.logo &&
          `logo ${Math.round(probe.logo.h)}px tall, ${logoScale <= 1 ? "sharp" : logoScale.toFixed(2) + "x upscaled"}`,
        !card.logos && `headline ${Math.round(probe.size)}px/${probe.lines} lines`,
      ]
        .filter(Boolean)
        .join("  ") +
      (probe.clear === null ? "" : `  seam clear ${probe.clear}px`) +
      (scale === null
        ? ""
        : `  photo ${scale <= 1 ? "sharp" : scale.toFixed(2) + "x upscaled"}`) +
      (probe.wall.length
        ? `  wall of ${probe.wall.length}${okWall ? " sharp" : ""}`
        : "") +
      (okWall
        ? ""
        : `  [wall panels upscaled: ${soft.map((p) => `${p.name} ${p.scale.toFixed(2)}x`).join(", ")}]`) +
      `  ${out}` +
      (okLogoSize
        ? ""
        : `  [logo < ${MIN_LOGO_PX}px tall: unreadable in a chat thread]`) +
      (okHeadline
        ? ""
        : `  [headline < ${MIN_HEADLINE_PX}px: unreadable in a chat thread]`) +
      (okLogo
        ? ""
        : `  [partner logo upscaled ${logoScale.toFixed(2)}x: needs a larger file]`) +
      (okFrame ? "" : `  [outside frame: ${probe.over.join("; ")}]`) +
      (okSeam ? "" : `  [type within ${MIN_SEAM_CLEAR}px of the photo seam]`) +
      (okScale
        ? ""
        : `  [source too small: crop upscales ${scale.toFixed(2)}x, needs a ~${Math.ceil((intrinsic(photo.file).h * scale) / 100) * 100}px-tall master]`) +
      (okWeight ? "" : `  [over ${BUDGET_BYTES / 1024}KB preview budget]`),
  );
}

await browser.close();
process.exit(failed ? 1 : 0);
