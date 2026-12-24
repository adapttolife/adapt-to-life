# Brand universe: the website style reference

How adapttolife.org looks today, why, and how it got here. Written from what is live on the site
(release #541, Dec 17 2026), not from plans. Read it before you design or restyle a page. Logos
and icons have their own map in [`brand/README.md`](../brand/README.md); copy rules live in
[`CONTENT.md`](CONTENT.md); the steps for building a new page are in `AGENTS.md`, "Design
standard for new pages".

## The idea

The theme is "your place in adaptive sports". The home page hero is a mosaic of real athletes,
photos and short video loops, and it reads like a scrapbook. Everything else grows out of that
scrapbook. Real people come first, on every page. Around them the site uses things you could hold:
torn paper, a newspaper, a cork board with notes pinned to it, an old photo print with tape on it.
Behind the supporting sections of a few pages there are oil paintings, and here and there a piece
of clay. Most of the site is still clean: straight edges, plain boxes, quiet type. The paper and
paint are moments, and they work because the sections around them are calm. The goal is depth and
soul, so the site reads as made by people who love this sport and never as a template.

## The four layers and the restraint budget

| Layer | What it is | Cap per page | Never |
|---|---|---|---|
| 1. Real photos and video | Proof. Athletes, courts, tournaments, as they were shot | No cap | Filtered, or replaced by a drawing of that person |
| 2. Paper and print objects | Torn edges, newsprint, the cork board, post-its, tickets, flyers, taped photo prints | One per page | Stacked with another texture family |
| 3. Oil paintings | Unframed atmospheric scenes of a place or future we cannot photograph yet | One painted band | In a hero, framed, or one per list item |
| 4. Plaques and sport emblems | **Plaque:** one framed impasto keepsake object that stands for the page's whole idea (medal, jar, road map, court, chair). **Sport emblems:** monochrome vector marks in `public/images/asnm-emblems/` used either at small list scale or as oversized low-opacity (`~10–12%`) background watermarks behind editorial copy | **Plaque: one, hard cap.** Emblems: no cap | **Plaque:** a named person, a list, a grid, a hero, beside a form, or twice on a page. **Emblems:** multi-color, boxed in cards/shadows, high-opacity behind text, or mixed inline with Phosphor UI icons |

Rules that hold the layers together:

- A hero is a real person or real video. A painting or plaque never takes the first banner.
- The home page hero's content does not change: the mosaic, a headline and the mission line. No
  facts, stats, badges or buttons on it. Only its bottom edge is paper.
- Paintings use real colors (green and blue courts, white lines, a yellow ball), loose brushwork
  and faces of a few strokes, so nobody in a painting is a portrait of a real person.
- Never label paintings or site artwork as "made with AI" (or add AI creation notes or captions).
  The art stands on its own; `test/no_ai_labels.test.js` enforces it across `public/`.
- **When a page earns a plaque:** one keepsake object on a campaign or destination page whose whole
  idea is a thing (medal, jar, road, court, chair) when no real photo of it exists and the page has
  no paper object. Zero plaques on the home page, bios, lists, directories, forms, the blog (the
  newspaper is its object), or `/events` (the board is its object). Order of preference: a real
  photo of the thing, then a paper object, then a plaque.
- **Painting plus plaque on one page:** allowed as "one scene, one object" only when they sit in
  separate sections and never share a screen (as on `/us-open-2027`).
- Anything a person types into, pays through or reads a number from stays clean: forms, the
  donation card, sponsor tiers, tables, the nav and the footer.
- One special object per page is usually enough. Do not stack more than three texture families
  in one screen, and never put a plaque and fire together.

## The three section edges

| Edge | Use it for | Live on |
|---|---|---|
| Straight line | The default. Every ordinary section break | Everywhere |
| Paper tear | The home hero's bottom edge, and the blog (masthead and newsprint sheet) | `/`, `/blog`, every blog post |
| Burned edge | The hero of a secondary page, to add heat. Never the home page | `/events`, `/chicago-classic`, `/us-open-2027`, `/road` |

The owner's words on this: "too many paper tears and burn edges, it's too much... there are
moments where it works really well." So:

- One edge per page, at the hero. Nothing torn or burned below it, apart from the plain tears
  that already sit inside the painted pages.
- A new page gets a straight edge unless there is a reason. Adding a tear or a burn to another
  page is a design decision that gets shown on the playground first.
- The burned edge is a still image first: char, a line of embers and a soft glow. Sparks rise
  only when motion is allowed (see Motion).
- The edge takes no layout height, so nothing shifts when it loads.

## The objects

| Object | Page | What it is |
|---|---|---|
| The scrapbook mosaic | `/` | The home hero: black and white photos and video loops of the athletes, a headline and the mission line. The core of the brand |
| The community board | `/events` | "In the works" as a framed cork board: an entry ticket for the US Open lottery, a printed flyer for the Chicago Classic, a post-it, a taped crew photo, rendered thumbtacks. A way to show what is coming without needing a photo of it |
| The Adaptive Record | `/blog` and posts | The blog as a newspaper: a nameplate, an edition line, a section index, a lead story, columns with rules, a subscribe coupon, one folded corner, a torn bottom edge |
| Taped photo prints | `/about`, `/karen` | Old family photos (the water ski pictures) as prints with an off-white border, a slight tilt and a strip of tape |
| Living paintings | `/chicago-classic`, `/us-open-2027` | Oil paintings behind supporting sections. The still paints first; where motion is allowed a gentle depth effect, raking light and dust come in, and the painting brushes on the first time it is seen |
| The paint-in loader | `/chicago-classic` | Once per visit a painting paints itself in, then lifts away. Any key, tap or click skips it |
| Plaques | `/adaptive-sports-near-me`, `/chicago-classic`, `/donate`, `/us-open-2027` | Framed thick-impasto keepsake objects (court, gold medal, pickleball jar, Chicago-to-Naples road map). Hard cap of one per page, never a person or a multi-plaque grid |
| Sport emblems | `/adaptive-sports-near-me`, `/karen` | Monochrome vector sport marks derived from the Adapt To Life swoosh (`public/images/asnm-emblems/`), used at type scale to name sports in timelines and directory rows |
| Partner and event logos | Site wide band, partner pages | Official logos of the organizations the site names, each linked to its owner |

## The photo rule

Real photos are shown as they were taken: the original color, or the photographer's own black and
white. Never halftone, duotone, blend, multiply or filter a real photo for style. Texture goes
around a photo (a border, tape, the paper it sits on), never on it. The first newspaper preview
printed every photo as a black and white halftone and the owner called it straight away: "The pictures are so
powerful that I don't want to take away from them." Nothing decorative may cost readability.

Two standing choices sit beside that rule. The home hero wall and the photo bands at the top of
interior pages are black and white, and photos inside a page stay in color (the owner, Nov 6
2026: "It's okay to have the black and white vibe with the color pics").
Photographs belong on the hooks (home, landing, donate, campaign and story pages); the pages in
between use symbols from the icon dictionary and dense ruled lists.

## Palette

The core does not change. New looks come from design assets built in these colors, not from new
base colors.

| Role | Color | Notes |
|---|---|---|
| Night | `#171513` | Every dark surface. Raised cards on dark are `#23201D`; photo black is `#0F0E0D` |
| Orange | `#FF5C39` | The brand and the action color. On light, large type uses `#E64C2A` and small text, links and buttons use `#B9391E` |
| Page beige | `#EFE8DC` | Every page and every full width light section. The owner calls this "the off white" |
| Card off-white | `#F9F7F2` | Bounded cards, panels and form fields only, and all text on dark. Never pure white |
| Ink and gray | `#3B3B46`, `#6A675E` | Text on light, labels and captions |
| Yellow | `#F6BE00` | Wins and money already raised |

Colors with a meaning appear only as small labels, dots and data marks: green is money in or open
now, blue is court time or next, gray is not yet, yellow is a win. Every colored status also
carries a symbol, so the shape says what it is and the color says how it stands. Teal and purple
from the print palette are retired on the site.

Scoped colors, each allowed in one place only:

| Colors | Where | How the guard knows |
|---|---|---|
| Ember deep `#C2330F`, ember hot `#FF9A2E`, ember glow `#FFC94D` | The burned edge: sparks and glow. Never text, buttons or fills | `FILE_ART["paper-edge.css"]` |
| Newsprint `#F3EEE2`, its folded underside `#E4DCCB` | The blog's sheet | `FILE_ART["paper-news.css"]` |
| Cork `#B88A5A` and `#8F6238`, post-it `#F7DF7A`, print border `#F4F0E6` | The `/events` board | The art list, commented as board only |
| PER4MAX's frame paints (Royal Blue, Ruby Red and the rest of its order form) | The 3D chairs on `/per4max` and `/per4max-catalog` and the swatches that repaint them, nothing else | `PAINTS` in `public/js/chair-stage.js` and `public/js/per4max-catalog-stage.js`, never in CSS |
| A partner's own brand colors | That partner's page only (`/ace`, `/brickhouse`, `/picklr`, the Spooky Spokes pages) | The art list, one comment per partner |

`scripts/check-palette.mjs` fails on any color outside the system and on any near white that is
not one of the two light neutrals. `FILE_ART` in that script is the list of colors allowed in a
single stylesheet. A new scoped color goes there with a comment that says where it is allowed and
who asked for it. The deeper burn tones (soot, char, umber) are baked into the edge images in
`public/images/paper/`, so they never appear in CSS.

## Type

One family: Sofia Sans. Body and labels use Sofia Sans, display headlines use its heavy weights,
and the two narrow cuts do the loud jobs: Sofia Sans Extra Condensed for the newspaper nameplate
and big headlines, Sofia Sans Condensed for smaller headlines, labels and the board's flyer.
There is no serif and no handwriting or brush font, on paper objects included. Labels never go
below 12px (`--fs-label`), text on a paper object is 16px or larger, and body text is never
tilted even when the paper under it is. One accent headline per page (the orange italic), and no small label stacked
above a heading.

## Motion

- Still is the default. Every moving thing is a finished still image first, and motion is added
  on top only when the visitor allows it.
- Reduced motion or Save-Data: nothing moves. Clips show their poster, paintings stay paintings,
  the burned edge keeps its steady ember line, the loader does not run.
- Everything pauses off screen and in a hidden tab.
- Storytelling and decorative video is a muted autoplay loop with no play or pause button. Lessons
  with sound keep the browser's own controls. The photo strip keeps its pause control.
- A paper object moves at most a little on hover or focus: a note on the board straightens.
- Speed comes first: the hero poster paints at once, every image and video has its size set so
  nothing shifts, and edge art and paintings load after the hero, never before it.

## Copy rules that bind design

These decide what a layout may contain, so they belong here as well as in `CONTENT.md`:

- **Donate.** Every money button says Donate. No slogans on buttons. The donate page's own scroll
  button says "Choose an amount".
- **No calculator.** Say what the money does, then one amount. A layout never asks the reader to
  add, multiply or convert. One number per stat tile or button.
- **Funder, not operator.** Adapt To Life funds and supports the crew and does not run it. The
  crew's badge stays separate from the Adapt To Life mark, and board objects, flyers and captions
  follow the same wording.
- **Less is more.** One job per page. Hand off with a link instead of explaining again.
- **Partners.** Partner clubs are Open Court clubs. Use official logos only, each linked to its
  owner. An organization that is not a partner gets a plain text link, never a logo.

## Where each piece lives

| Piece | Files |
|---|---|
| Core tokens (colors, type, rules, shadows, focus rings) | `src/css/site.css` (built into `public/css` by `scripts/build-css.mjs`) |
| Home hero mosaic | `src/css/hero-mosaic.css`, `scripts/apply-hero.mjs`, guarded by `test/homepage_hero.test.js` |
| Paper edges, torn and burned | `src/css/paper-edge.css`, `public/js/paper-edge.js`, art in `public/images/paper/` |
| The Adaptive Record | `src/css/paper-news.css`, built by `scripts/build-blog.mjs` from `data/blog.mjs` (`npm run blog`) |
| The community board | The "Community board" block in `src/css/site.css`, built by `scripts/build-events.mjs` (`npm run events`), art in `public/images/paper/board/` |
| Taped photo prints | `figure.paper-print` in `src/css/site.css`; used in `public/about.html` and `scripts/build-karen.mjs` |
| Living paintings and the loader | `public/js/living-paint.js`, paintings and depth maps in `public/images/paint/` |
| Plaques and impasto | `public/images/clay/`, `src/css/asnm-paint.css`, `public/images/asnm-paint/` |
| Sport emblems | `public/images/asnm-emblems/*.svg` |
| Video loops | `public/js/clips.js` |
| Icons and symbols | `data/icons.mjs`, `npm run icons` |
| Logos | `brand/identity/` and `brand/atl-logo-2026*.svg` (see `brand/README.md`) |
| The palette guard | `scripts/check-palette.mjs` (`FILE_ART` for scoped colors), run by `test/offwhite.test.js` |
| The Donate and no calculator guards | `test/one_cta.test.js`, `test/campaign_module.test.js` |

Generated pages (`/blog`, `/events`, `/karen`) are rebuilt from their generators, never edited by
hand. Design sources that are not part of the site (edge generators, Blender scenes for the
tacks, image prompts, taste canvases) stay out of this repo.

## How we got here

One line per step, oldest first. PR numbers are pull requests into `staging`; a release is the
pull request that took `staging` to `main`.

| Date | What changed | Where |
|---|---|---|
| Jun 24 2026 | The first site. Black and orange from day one | PR #1 |
| Jun 25 2026 | A cinematic rebuild with a serif italic headline. The nav button says Donate | commit `c54491b0` |
| Jul 25 2026 | Share cards are generated so a link looks like the site | PR #59 |
| Sep 2 2026 | Laura Lian Creative Partners delivers the identity: the mark and the locked palette (orange, yellow, teal, purple, off-white, beige, black) | `brand/identity/`, added Sep 29 |
| Sep 8 2026 | The home hero becomes the photo mosaic: "the header is a photograph and five words". Sofia Sans replaces the serif everywhere | commits `4e20e0ad`, `37bc1677` |
| Sep 9 2026 | The page turns beige and cards turn off-white. Pure white leaves the site | `src/css/site.css` |
| Oct 29 2026 | Middle pages without photos: one symbol language from open source icon libraries. The custom icon set is retired | PRs #206, #207 |
| Nov 5 2026 | "Our design rules are holding us back." Colors, type and feel stay; layout rules loosen | PR #240 |
| Nov 6 2026 | Night & Orange: one warm near black, orange leads, one type family, and a guard that fails on any color outside the system | PR #240, release #241 |
| Nov 7 2026 | Colors with a meaning (green, blue, yellow, gray) and a symbol for every status | PR #247 |
| Nov 8 2026 | Facts and a button tried in the home hero and removed the same day: the images tell it | commit `ec4b18e` |
| Nov 10 to 12 2026 | Partner pages take their partner's own colors: ACE, Brick House, The Picklr | PR #300, release #301 |
| Nov 12 2026 | The blog launches | PR #293 |
| Nov 16 2026 | The home share card becomes the hero's photo wall with the full logo | PR #331, release #332 |
| Dec 2 2026 | The mosaic gets slow motion video loops. "Less is more" becomes a site rule | PR #474 |
| Dec 3 2026 | The Adaptive Sports Near Me page gets a sunlit impasto world and the clay court plaque | PR #476 |
| Dec 5 2026 | Video play and pause buttons leave the site. Speed rules are written down | PR #496 |
| Dec 15 2026 | Court-Side Editorial v2 across the site: hairline rules, a 12px label floor, neutral shadows, focus rings | PR #523, release #524 |
| Dec 17 2026 | `/us-open-2027`, and the design standard for new pages (evidence, taste, the site's own system, Impeccable, a second look) | PRs #526 to #529 |
| Dec 17 2026 | New base palettes are tried and turned down: "keep the color scheme as is". The level up is design assets, not colors | decision, no PR |
| Dec 17 2026 | Official partner and event logos site wide. Small labels above headings removed, one accent headline per page | PRs #533, #534, #536 |
| Dec 17 2026 | The painted layer: living oil paintings behind real people and real video on `/chicago-classic` and `/us-open-2027`, and the paint-in loader | PR #538, release #539 |
| Dec 17 2026 | The paper universe: the torn home edge, burned edges on secondary heroes, the community board, The Adaptive Record, taped photo prints. Blog photos go back to full color the same night | PR #540, release #541 |
| Dec 18 2026 | First impasto plaques ship live (gold medal on `/chicago-classic`, pickleball jar on `/donate`, road map on `/us-open-2027`). AI creation labels removed sitewide; restraint rule locked at max one plaque per page and ASNM sport emblems for multi-sport timelines | PRs #556 to #561 |
