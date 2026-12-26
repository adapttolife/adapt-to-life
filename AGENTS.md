# Working on adapttolife.org

Notes for any agent (Claude, Codex or another) working in this repo. Read this first, then the
document it points to for the job at hand.

## Show your work

- Preview on the playground, never by pushing a branch or deploying staging. Build first, then
  publish the built site (the playground skill has the rules: one link, the newest variant):

  ```sh
  npm run build:app && node scripts/build-css.mjs && node scripts/version-assets.mjs
  play publish atl <round> <variant> "$PWD/public" --path /<page> --note "<plain words>"
  ```

- Hand it over so it opens on a phone. Start the message with the link as a markdown link,
  `[Open the sponsor page preview](https://...)`, because a bare URL is not tappable in the chat
  app the reviewer uses. Add phone screenshots from the playground skill's `shot.mjs`
  (`--selector` for just the part that changed). Repeat the link in every later message that asks
  for a look or a decision.
- Layout check: `TMPDIR=/tmp node scripts/check-layout.mjs <preview url> --engines chromium --pages /a,/b`
  (setting `TMPDIR=/tmp` avoids Unix socket path length failures in headless Chromium; same for
  `TMPDIR=/tmp cfrun npm run release`). Previews are static and walled off from production, so the
  fundraising total shows its fallback (`/api/raised` 404s) and the Givebutter form does not load
  there. The checker skips both on a playground host; staging and production are checked in full.

## Design standard for new pages

Every new adapttolife.org page (and any redesign) uses the three skills the blog upgrade and
`/us-open-2027` v2 used (Alec, Dec 17 2026), in this order:

1. **Evidence first (REA).** morluto's reverse-engineering workflow (https://github.com/morluto/rea,
   not installed here): measure a reference site's real DOM and computed CSS at phone 390 and
   desktop 1440 before designing, and write down the values and what you could not capture. In
   T3, measure with the `preview_*` tools (headless Chromium hits AppArmor on the agent box).
2. **Taste canvas (extract-taste, then refine-taste).** ibelick's ui-skills, installed as the
   agent skills `extract-taste` and `refine-taste`. Taste is input only: sizes, rhythm, hierarchy,
   states. Never copy a source's words, photos, logos or fonts. Canvases live in the T3 scratch
   folder (`taste/<slug>/`) and never enter this repo.
3. **Build on the site's own system**: the Court-Side Editorial v2 tokens in `src/css/site.css`
   (`--rule`, `--rule-strong`, `--fs-label` 12px floor, `--fs-meta`, neutral shadows, `.bp-crumb`,
   focus rings) and Laura's locked palette (Night & Orange, beige page, off-white cards).
4. **Impeccable** (Paul Bakaus, https://github.com/pbakaus/impeccable; the house copy is the
   `impeccable` skill in the agentos skills book): pick the mode (campaign and event pages are
   Persuade), read `reference/craft-floor.md` before editing, run critique and audit, then layout,
   typeset, polish and harden. Run its detector before and after and put the counts in the PR:
   the upstream CLI from npm, `npx impeccable detect --json public/<page>.html` for the file,
   plus `npx impeccable detect --json <preview url> --viewport 390x844` (and `1440x900`) for the
   rendered page. If its headless browser cannot start, point it at a running Chromium with
   `--cdp <port>`.
5. **Second look from another vendor** on the rendered pages and the diff (SHIPPING.md), read only.

Show the old page and the new one side by side on the playground (variant a = current, later
letters = the new version) with phone 390, iPad 768 and desktop 1440 screenshots. Never commit
`DESIGN.md`, `PRODUCT.md`, a taste canvas or a third-party skill folder.

## Before you hand it over

- `npm test`, `node scripts/smart-quotes.mjs --list` and `npm run icons -- --check` all pass.
- What the deploy builds matches what you commit. This must list only your intended changes:

  ```sh
  npm run build:app && node scripts/build-css.mjs && node scripts/version-assets.mjs \
    && npm run events && npm run guides && npm run blog && git status --porcelain
  ```

- A D1 table change is three things in one PR: the schema file (`schema/*.sql`, the fresh-database
  shape), a migration in `schema/migrations/` that takes the live table there, and
  `cfrun node scripts/check-d1-schema.mjs` passing after the migration is applied. Staging has its
  own databases (`atl-waivers-staging`, `agent-mail-staging`, `atl-intake-staging`): apply the
  migration there first, then to production. Production's runs `main` until the release, so a
  migration must work with the code on `main` and on `staging` at once: add (columns with
  defaults, new tables) before the code that uses them, remove only after no live code writes it. The release runs the same check and stops on any drift
  (the Nov 2026 waiver outage was a live column the schema file had dropped).
- Generated pages are rebuilt from their sources, never hand-edited: guides and `/links`
  (`npm run guides`), events (`npm run events`), the blog, its feed, `/llms.txt` and the
  "More from the blog" section on every page the blog collects (`npm run blog`, from
  `data/blog.mjs`), volunteer roles (`npm run volunteer`), the campaign
  module (`node scripts/build-module.mjs`).

## Ship

- How a change ships, who releases, and what gets a second look: one page,
  [SHIPPING.md](https://github.com/Tranel-Labs/agentos/blob/main/docs/SHIPPING.md). In short: one PR
  into `staging`; `cfrun npm run release` in the foreground only on the owner's "push live"; money,
  legal and checkout lines get one second look, on the final version.
- Staging is its own Worker, `adapt-to-life-staging`
  (https://adapt-to-life-staging.adapt-to-life.workers.dev), deployed only from the `staging`
  branch by its own Workers Build (`npm run deploy:staging`). Never set `env.staging.name` to the
  production name and never give staging a route or custom domain: on Nov 23 2026 a shared name
  let a production secret edit deploy the staging build to adapttolife.org.
- Staging never binds a production database, sends no mail and verifies Turnstile with
  Cloudflare's test keys (F-002; `npm test`, which every build runs, refuses anything else).
  Its URL is public, so production credentials stay off it apart from the Givebutter read key for
  the fundraising total and Google admin sign-in (README, Staging). Adding one needs the owner's
  yes. Both Workers keep `preview_urls: false`: an old version keeps its old bindings.
- Changed an outside system ahead of the site (Givebutter, email, social)? Ship the matching site
  change in the same step, or say exactly what is out of sync and until when.

## Measure

- What people read: `cfrun npm run traffic` (Cloudflare Web Analytics, no cookies: top pages,
  every page the blog lists, where visitors came from, countries; `-- --days 7` for a week).
- Search engines hear about changed pages from each release: `scripts/release.mjs` sends them to
  IndexNow (`scripts/lib/indexnow.mjs`, key file `public/<key>.txt`). To see or resend the list:
  `node scripts/indexnow.mjs --since <ref> --dry-run`.
- AI crawlers are allowed: Cloudflare's AI-bot block and its managed robots.txt are off for the
  zone (Alec, Nov 12 2026), so `public/robots.txt` is what crawlers read.

## Where the rules live

- Logos and brand assets: read `brand/README.md` first. ALWAYS use `brand/identity/`
  (`atl-primary.svg`, `atl-icon.svg`, `atl-secondary-badge.svg`) or `brand/atl-logo-2026*.svg`
  (matched byte-for-byte to Drive `Work/Adapt To Life/Marketing/Logos/FINAL Logo`). **NEVER use
  `public/images/atl-logo.svg`** — that file is the retired pre-2026 swoosh mark kept only at its
  old URL for cache compatibility (`test/site_logo.test.js`).
- How the site looks and how it got here (real people first, then paper, oil and clay; the three
  section edges; the photo rule; scoped colors; a dated timeline): `docs/BRAND-UNIVERSE.md`.
- Content standard, claims and page roles: `docs/CONTENT.md`.
- The athlete portal (`/crew`, unlisted, email sign-in): `docs/CREW-PORTAL.md`. Nothing private goes
  on it, and a video goes up only after our own post is live.
- Money: `public/data/campaigns.json` (campaigns, goals, the road's stops), `src/fund.js` (how the
  bar fills), `docs/sponsor-letter.md` (named sponsorships).
- No calculator needed: say what the money does, then one amount. Never make the reader add,
  multiply or convert (no "at $15 each", no "$129 a month, or $1,548 a year", no "52 nights × $225",
  no per-day figures). A simple contrast or an obvious relationship is fine. `npm test` guards the
  worst patterns ("no page asks the reader to do math").
- Video on the site has no play or pause buttons (Alec, Dec 5 2026). A decorative or storytelling
  clip is a muted autoplay loop (`public/js/clips.js`) that falls back to its full poster on
  reduced motion and Save-Data, or it is a still photo. Clips pause off screen and in a hidden tab.
  Lessons with sound (such as `/selkirk`) keep the browser's own controls, and the photo strip
  keeps its pause control (`.rb-pause`).
- Optimize for real speed on phone and desktop: the hero poster paints at once (LCP), nothing
  shifts (width and height or aspect-ratio on every image and video, so CLS is zero), video streams
  in when it comes into view, and assets are fingerprinted and edge cached. Never let a fixed KB
  cap block great media or animation; measure the page in a browser instead (`check-layout`).
  Page budgets catch accidents, they are not targets.
- Standing copy rules: Adapt To Life funds and supports the crew and does not run it; the crew is
  "Chicago Pickleball: Wheelie Big Dills" at first mention on a website page and "the Wheelie Big
  Dills" after (short social captions follow `adapt-to-life-brand-voice` and `adapt-to-life-instagram`
  and use "the crew" or first names, with zero emojis by default); no absolutes in money or partner copy ("every week" is a campaign name); every money
  button says Donate; frame court-time donations as "A $15 donation covers an athlete's night on
  court" (never "puts an athlete on court", which reads like an entry fee); partner clubs are Open
  Court clubs, never a "home court"; the US Open picks players by lottery, so never promise a place;
  never label site art or paintings as "made with AI" (Alec, Dec 18 2026).
- Scoped exclusions & dual-account access: a request to leave a partner out of a specific video or
  campaign post does not remove them from the website or `/links` unless explicitly asked. Whenever
  creating or sharing Adapt To Life Drive folders/files or private Cloudflare Access apps for the
  owner, grant access to both `alec@alecability.com` and `hello@adapttolife.org`.
- Video library & public watch hub: finished reels live on `https://videos.adapttolife.org` (backed
  by Cloudflare R2, linked from `/links`), and athlete clip metadata lives in the private repo
  `adapttolife/atl-video-library`. Never commit large raw MP4s into the website repo.
