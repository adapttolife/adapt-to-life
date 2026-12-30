# Adapt To Life content standard

This is the current editorial standard for adapttolife.org. It replaces the former two-barrier/two-program framing. Earlier versions are recoverable in git; they are not concurrent guidance.

## The shared story

**Your place in adaptive sports.**

**We expand access to adaptive sports so athletes can find their place.**

**We build more ways into adaptive sports.** Sport is also belonging, choice, a regular part of life, and something to work toward. ATL connects and supports an existing community; it does not claim to create or operate every program. Current initiatives demonstrate the mission but do not define its limits.

The directory, fund, shop, and future work serve that purpose.

**Two ways, one story (Alec, Dec 3 2026).** We do the work two ways. Funding: the Hustle & Heart Fund, which works through ambassadors, crews, and local programs (Juan Ortiz is the ambassador in this lane). Free tools: Adaptive Sports Near Me first, then what comes next (Karen Atkinson is the ambassador in this lane). Internally these are the capital deployment engine and the tools and infrastructure engine; on the site say "funding" and "free tools". They are one story, not two programs: funding helps athletes play, and free tools help them find a place. Each page tells it from its own angle, and a little repetition across pages is intended ("where it will do the most", "free tools", "each in their own lane"). Still do not write the mission as an inventory of initiatives or as a choice between access and finance.

**Ambassadors choose their own lane (Alec, Dec 3 2026).** Never write that each ambassador owns, starts, or invents an initiative. Some champion crews and the Hustle & Heart Fund (Juan), some help build free tools (Karen), and many join what is already working and help it grow. Ambassadors show us where support will do the most; they never hold money.

**Team names (Alec, Dec 3 2026).** The four groups, in this order everywhere: Board of Directors, Leadership Team, Ambassadors, Admin. "Admin" replaced "Operations Team" because operations is shared by volunteers, not a fixed two person label. The org chart lives on `/about`; other pages give a group one line and a link.

A first game, regular practice, and competition all belong in the story. Do not imply that participation must lead to elite achievement. Athletes have their own goals.

The progression in funding copy is always **equipment, training, and travel**. It explains getting equipped, developing skills, and reaching the next opportunity. The $50,000 goal for the year ahead covers training and travel. Equipment sits outside it: a sport chair runs $4,000 to $6,000 and is raised one athlete at a time, so a page that asks for a gift never says that gift buys a chair. It is not an eligibility sequence or a promise that every grant covers all three.

**The road (Alec, Nov 11 2026).** For Chicago Pickleball: Wheelie Big Dills, travel means The Road to the US Open (`/road`): a season of tournament travel for the crew, ending at the US Open in Naples in spring 2027. It pays for entry fees, travel and accessible rooms, and `/road` puts it this way: "About 21 tournament trips for the crew: $21,000 for the season." A trip is one athlete at one tournament. The US Open picks players by lottery, so write "if their names come up", never "when". Give the crew's scale as 10 to 15 athletes a night, never a head count of the crew. The road was first framed as Send 6, six athletes at about $3,500 each with six named seats; that framing was retired on Nov 11 2026, and `/send-6` now redirects to `/road`.

## Writing with the existing visuals

Keep the accepted imagery, crops, layout system, typography, and brand palette. Let the photographs show the people and the sport. Let text add meaning, useful details, evidence, and a next step.

- Use a concrete hook, a short explanation, and a useful action.
- Give each paragraph one thought. End when it has done its job.
- Prefer ordinary language over nonprofit jargon, startup positioning, or motivational slogans.
- Remove repeated explanations and self-description before cutting useful eligibility, consent, or process information.
- Use lists for practical steps, options, qualifications, and costs. Do not make the mission a list of products.
- Do not add decorative groups of three. Equipment, training, and travel is a deliberate content sequence, not a template for every sentence.
- Avoid pity, savior framing, claims that everyone experiences disability the same way, and language that makes ordinary participation heroic.
- Preserve direct quotes verbatim. Do not improve, paraphrase, or assign a quote to someone who did not say it.
- Do not assume a photograph depicts a selected grant recipient or an athlete whose trip the road pays for.

## Choose photos and video for the story

Alec, Nov 13 2026: introduce the person in a photograph before showing videos; the Juan prototype overcorrected toward motion. Stronger use of video does not mean more video on every page.

- People pages lead with a clear photograph and an introduction. On phones, show the person near their name, before a long biography or list of achievements.
- Put a clip beside the scene or achievement it documents. A rally shows play; a celebration shows a moment. A clip of a division is not automatically a portrait of the person whose page it appears on.
- Keep a photograph when it makes the person, place, or detail easier to see. Preserve the parts of an accepted page that already tell the story well.
- Give motion one focus at a time on a profile. A montage can fit an event or partner story when the grouping adds meaning; it is not a template for every hero.
- Check faces, chairs, paddles, captions, and controls at phone and desktop widths, throughout the clip. Preserve the full frame when a crop loses the subject. Posters and reduced-motion views must work as complete compositions too.

## Keep the original voice, not the overcorrection

Start with the live/original wording and preserve what works: concrete scenes, conversational rhythm, and a clear point. The chair shop, the court time, and a coach's tank of gas explain more than abstract statements about responsible participation. Correct inaccuracies without replacing every sentence.

The giving page explains the approach, not every application contingency. Keep direct payments and reimbursement in one short explanation. Safety remains a firm principle: clinic insurance, SafeSport certification, training and relevant safeguards are program costs, and programs must meet the safety standards their athletes need. Do not soften this into generic assurances or follow it with an unrelated funding disclaimer.

Put the general funding limitation and the past-expense answer beside the application. State each clearly, once; do not append a no-guarantee sentence to every FAQ or campaign paragraph. Keep the campaign target and cost variation together on the campaign page. About tells the human story and links to How Giving Works rather than restating payment mechanics.

Do not confuse less defensive copy with fewer safeguards. Preserve material donor terms, tax disclosures, unpaid volunteer status, and relevant professional qualifications/consent. Unpaid volunteer status is a fact about today, not the team's identity: state it in the present ("Today, everyone here serves as an unpaid volunteer") on `/about`, `/promise` and `/donate`, and let headlines say what the team does. Keep detailed grant procedures in the internal guidance. Tests should protect these meanings, not require the old defensive sentences word for word. Note: the `/donate` lead sentence is shared word for word with the donor thank-you email (`src/givebutter_webhook.js`), so changing one requires updating both and `test/givebutter_webhook.test.js`.

## Page responsibilities

| Page | Owns | Primary next step |
| --- | --- | --- |
| `/` | Enduring mission, belonging, human context, and current proof | Find a place to play, meet the team, or help an athlete |
| `/hustle-and-heart` | Fund purpose and equipment, training, and travel | Give or explore the application |
| `/apply` | Eligibility, review, limitations, payment methods, past-expense questions, the application, and the invitation to people growing a sport (never a condition of a grant) | Apply for support |
| `/donate` | Giving choices, checkout, donor administration details, and one line on how the fund works through ambassadors and crews | Give |
| `/promise` | How giving works and the relationship between support and sustainability | Understand the terms before giving |
| `/road` (`/send-6` redirects here since Nov 11 2026) | The Road to the US Open: a season of tournament travel, its stops with the US Open last, what it pays for, the lottery, and progress. No selection process and no seats | Give (every week first, then the road) |
| `/popcorn` | Drive status, vendor sales model, ordering, participation, and past results | Buy during a drive; otherwise give or subscribe |
| `/events` | The index of every dated event, from our fundraisers to the tournaments the athletes we support play (the road's included): upcoming (soonest featured) and past, each linking to its own page when it has one | Attend, or join the list for new dates |
| `/adaptive-sports-near-me` | Directory utility, the first step into a program, how free tools and people work together (one line per group, linking out), and the next tools as plans | Browse the directory |
| `/about` | People (board, leadership, ambassadors, admin, in that order), origins, shared purpose, and current work at `#our-work` | Meet the community and explore the work |
| `/adapt-body-shop` | Truthful coming-soon shop context within the same mission | Share an idea, get ATL updates, or find a role |
| `/tim` | Tim's story and why the fund carries his name | Explore or support the fund |
| `/karen` | Karen's role and connection to finding programs | Continue the conversation |
| `/sponsorship` (nav: Partners) | The mission for partners, our partners (one card each, linking to their page), what support makes possible, levels, recognition, and conditions | Start a conversation |
| `/brickhouse` (and each future partner page) | One partner's story: who they are, what we do together, their events | Visit, attend, or explore partnering |
| `/volunteer` | Ambassadors first (a band linking to `/ambassadors`), then roles and the terms of contributing | Explore a role or offer another idea |
| `/ambassadors` | The program: who ambassadors are, the lanes (crews and the fund, free tools, what is already working), what we give and ask, one card per ambassador linking to their page | Raise your hand (`/contact?rsn=ambassador`) |
| `/blog` | The hub for stories, tournament recaps, guides and building in public. It collects pages that live at their own URL (people pages, event stories, guides, `/numbers`) and the posts at `/blog/<slug>` | Read a story, or follow by email |
| `/blog/<slug>` | One post: the short version first ("In short"), the story, its sources, and more to read. Facts carry their source; quotes are verbatim and approved | Follow by email, or the post's one relevant action |
| `/juan` (and each future athlete or ambassador page) | One person's story in their own words, their role and their part of the road, and a share link | Give, or share |
| `/volunteer/<role>` | A bounded contribution, time, suitability, scope, and interest form | Express interest, not automatic placement |
| `/roadmap` | Current capability, ongoing work, and future direction | Follow or support the work |
| `/contact` | Route the visitor to the right conversation | Contact |
| `/subscribe` | What email updates cover and unsubscribe expectations | Subscribe |
| `/waiver` | The existing unsigned photo/media release and consent interface | Read the terms; signing stays off in staging |

`/ways-to-give` is a redirect to `/donate`, not a second giving page. Keep useful secondary text links, but do not give every section a competing primary action.

## Layout for the pages in between

Photographs belong to the hooks: the home page, landing pages, campaign and donate pages. The pages in between (indexes of roles, organizations, reels) carry meaning with symbols and spend their space on content. Alec, 2026-10-29: photographs there are "a little bit too much wasted space."

- Use the **index** (`.ix-*` in `src/css/site.css`). Each group opens with a compact header: a line icon in a dark tile, the group name and count, the heading, and one line. The items follow as a ruled two-column list, not a grid of cards.
- Icons are meanings from the symbol dictionary, `data/icons.mjs`. A page asks for `giving` or `place`, never for a library or a file. `npm run icons` pulls the drawings into `scripts/lib/icons.mjs` and redraws `brand/icons/sheet.html`; look at the sheet before shipping a new meaning. The rules for which library does what, and which style means what, are in `brand/README.md` under "Icons and symbols".
- A row's name is its one link, stretched over the row. Secondary links (the tools a role works in) sit beside it, never inside it.
- Where a list item uses a tool, link the tool (`TOOLS` and `ROLE_TOOLS` in `data/volunteer-roles.mjs`), with its official logo where Simple Icons has one. List only tools we actually run, our own sites, and official references. That helps the visitor and search.
- Lead with one. When one item matters most, give it a mark, not a photograph, and room above the list, as `/social` does for Brick House.
- A long index opens with a jump bar (`.jump`) naming each group and how many it holds.
- Avoid a centered heading over a grid of identical cards, repeated down the page. That is the pattern this replaces.

## Partner pages

Each partner gets its own page at a short root URL (`/brickhouse`), modeled on `/brickhouse`: the co-branded lockup, their place, the athletes we support there, and their events. The page owns the partner's story; `/sponsorship` carries one card per partner that links to it, and the nav lists Partners, not individual partners. Every partner page has its own share card (`public/images/og/<slug>-v<N>-<tag>.jpg`, usually the page's hero photo), a link back to `/sponsorship`, and a sitemap entry. `test/partners.test.js` enforces all four. Never publish deal terms, a partner's level, or background shared in conversation.

## People pages

Athletes and ambassadors get their own page at a short root URL (`/juan`). Their words are quoted verbatim (punctuation only), facts come from a source they or Alec approved, and the page has its own share card from a clean photo of them. `/ambassadors` carries one card per ambassador; `test/ambassadors.test.js` enforces that each card leads to a public page with its own card, a link back, and a sitemap entry. Being an ambassador never depends on receiving Hustle & Heart support, and support never depends on being an ambassador. An `/athletes` index waits until there are three profiles.

## Navigation and footer

Use the same navigation across pages. Keep Donate and Apply for support easy to find. The existing Our Work, Get Involved, and About groups provide orientation; they are not the story itself.

Each group answers one question with at most three links: Our Work is what we do, Get Involved is how to help, About is who we are. Individual partners, people, and events are reached through their index pages (`/sponsorship`, `/ambassadors` via the first band on `/volunteer`, `/events`), never their own menu item. The footer may list more. `test/nav.test.js` enforces all of this.

Descriptions must reflect what is available now. Adaptive Sports Near Me is in beta and free for athletes to search. Adapt Body Shop is coming soon, not a live store: use `/adapt-body-shop` for its current explanation, including in mobile navigation and the footer. `How Giving Works` leads to `/promise`. `Photo and media release` describes the signing link accurately; do not call it a sports-liability waiver.

The footer keeps the brand promise, useful routes, newsletter entry, social links, and legal disclosure. It does not need another mission essay. People pages and stories are reached through `/blog` (Alec, Nov 12 2026: the footer was getting long), not one footer link each; `test/blog.test.js` enforces it.

## Claims and source ownership

- Explain approved support through direct vendor/program payments or reimbursement for approved expenses. Payment method can vary with the request and athlete's circumstances. Do not turn it into a vendor-only promise or treat reimbursement as inherently less trustworthy.
- Prior expenses can be considered case by case, not automatically approved or automatically excluded. Keep detailed application guidance on `/apply`. Do not invent a fixed lookback period, a mandatory preapproval rule, or automatic reimbursement. Update the internal grant rubric whenever this public guidance changes.
- Do not use a payment channel as proof of a donation percentage. Do not restore `every dollar reaches an athlete`, `0% overhead`, or exact donation equivalences without a verified allocation and fee policy. An unpaid team is not an allocation claim either: never write that gifts go straight to athletes because nobody is paid. The goal (Alec, Dec 2 2026) is an organization that can pay the people who do the work; describe it as a plan, tied to building revenue, on `/promise` and `/roadmap` only.
- A target is not a quote, a reconciled expense, a guaranteed award, or a confirmed roster. Describe the road's budget as a fundraising target, in the `/road` wording: "About 21 tournament trips for the crew: $21,000 for the season." Never a price per trip beside that count, never $3,500 per athlete, six athletes, or a promise of a place at the US Open. The one exception is the Selkirk Six on `/selkirk-proposal` (Alec, Dec 29 2026: he asked for it at 9:43 PM CT and kept it as written at 9:55 PM CT): six athletes from the crew who carry a sponsor's name on the road, with no price per athlete, no seats and no promised place, while the money stays the road's $21,000 for about 21 trips for the crew. No other page uses it. One athlete's US Open (about $3,500 the last couple of years) appears only where the road's costs are explained and in the existing $3,500 gift line.
- Do not invent a balancing expense to make illustrative line items equal a fundraising goal.
- No calculator needed (the owner, Nov 12 2026: "If our audience doesn't understand it, they won't trust us. If they don't trust us, they won't donate."). Say what the money does, then one amount. Never make the reader add, multiply or convert: no unit prices next to totals ("at $15 each"), no monthly and yearly figures side by side, no multiplication rows, no per-day figures, no sums in parentheses. `/numbers` labels each line in words. A simple contrast or an obvious relationship is fine (a trip about $1,000; a US Open about $3,500). The test "no page asks the reader to do math" guards the worst patterns.
- `/road` owns the road's explanation (`/send-6` redirects there since Nov 11 2026). `/popcorn` links to it instead of maintaining another budget.
- `/public/data/campaigns.json` owns campaign and drive names, dates, relationships, and shared card copy. It is also the events calendar: every entry has a `type` (`fundraiser`, `tournament`, or `event`), and adding an event is appending one object. Only fundraisers feed a campaign or steer QR campaign-follow codes. A big event gets its own page (like `/brickhouse`) and its entry links there with `page`. Keep campaign and drive distinct: no open popcorn drive does not mean The Road to the US Open has ended.
- The public fundraising API is a displayed total, not independent financial reconciliation. Review-only snapshots must record their source and capture time.
- Double Good's published model returns 50% of popcorn sales to the fundraiser. Vendor prices, minimums, shipping, and availability belong at vendor checkout; do not hard-code them without a current reason.
- The directory's generated statistics come from its current API through `scripts/build-asnm.mjs`. Distinguish states from D.C. and do not describe the database as nationally complete or every listing as independently verified.
- The directory is a starting point. Readers confirm schedules, eligibility, equipment, and accessibility with providers.
- Adaptive Sports Near Me and Adapt Body Shop contribute to the organization's longer term sustainability story. Finding a program in the directory stays free for athletes, with planned revenue from directory sponsorships, partnerships, and ads alongside the upcoming store. Do not invent products already for sale, launch dates, a profit-transfer percentage, or purchase deductibility. Describe revenue development as a plan, not proof of current earnings.
- The next free tools (a deeper directory, a newsletter, grant resources and a grant helper, education and courses, videos made with partners) are plans. Name them as plans, without dates, prices, sponsors or counts, on `/adaptive-sports-near-me` and `/roadmap` only.
- Tax language, legal entity details, restricted gifts, and grant policy require evidence and the appropriate decision-maker. A staging copy edit is not authority to establish a new policy.
- Named sponsorships (the owner's decision, Nov 12 2026): a level that puts a sponsor's name on a part pays for that part (Captain court time, Train to Compete ten memberships, Champion the road, Founding Partner the year ahead), and each part carries one sponsor's name at a time, held by the first to sign. If a part is already paid for, in full or in part, the money it doesn't need goes to the rest of the goal, and the sponsor hears where before giving. Other sponsorships and gifts fill every week first, then the road. The `/sponsorship` fine print owns the wording, `docs/sponsor-letter.md` is the record for each deal, and `ROAD_NAMED` in `src/fund.js` puts a Champion's money on the road.

## Generated and connected content

Add an event by appending one object to `public/data/campaigns.json` (`slug`, `name`, `type` of `fundraiser`, `tournament`, or `event`, `relationship`, `summary` in one or two sentences, `starts_at`/`ends_at`, optional `time_start`/`time_end` with `tz`, `venue`, `address`, `city`, `state`, and the action: `page` for an event with its own page, otherwise `cta_url` and `cta_label`; `group_url` for a community group). Then run `npm run calendar`. The home card, the `/events` card, Add to calendar, the Event JSON-LD, and `/cal/<slug>.ics` all come from that one object, and the home section shows the next three. Bump `calendar_sequence` when a published time changes. `test/calendar.test.js` fails if a calendar file is stale.

Write blog posts in `data/blog.mjs` and run `npm run blog`, which writes the hub, each post, the RSS feed (`/blog/feed.xml`) and `/llms.txt`. A post states facts with their source beside them in a comment, opens with two or three "In short" points (search engines and AI answers quote the first clear answer), lists its sources, and follows every rule above: funder not operator, no calculator, no GLASA, no session days, Donate on money buttons. Never write a story for an athlete; collect their words, a voice note is enough, and get their OK. Every post is signed by a person, with their face (`AUTHORS` in `data/blog.mjs`; Alec, Nov 12 2026: "Give more authenticity"). A byline is a promise: the named person has read every word and stands behind it. Posts end with "Spot a mistake? Tell us" (`/contact?rsn=correction`). An existing page joins the blog as a `LISTED` entry and keeps its URL; it ends with "More from the blog" (three more to read, from `scripts/lib/blog-index.mjs`), which event stories and guides write themselves and other pages keep between `<!-- more-from-blog -->` markers. New posts need a share card (`node scripts/make-og.mjs blog-<slug>`) and a sitemap entry; `test/blog.test.js` checks both.

Edit volunteer content in `data/volunteer-roles.mjs` and its existing generator. Run `npm run volunteer`; never hand-edit the generated role pages as a parallel source.

Keep role-specific introductions short and practical. State the relevant work and boundaries. Do not claim a current deadline, missing policy, published rubric, or lack of prior work unless verified. Expressing interest does not confirm placement. Scope, qualifications, screening, consent, and supervision are agreed before relevant work begins.

Descriptions, social titles, image alt text, captions, form help, and client-generated messages are part of the copy pass. Check them alongside the visible page.

Share-card headlines match their pages. Keep the accepted photographs and treatment, change only the wording needed, generate new versioned assets, and wire the image URLs and accurate alt text. Do not leave an old promise embedded in a social preview after removing it from the page.

The separate adaptivesportsnearme.com directory and adaptbodyshop.com storefront remain outside this ATL-site staging pass. The new ATL `/adapt-body-shop` page explains its forthcoming role; it is not a storefront launch. Their voices and operating facts must be checked on those sites, not inferred from ATL copy.

## Review and release

Preview on the playground (see `AGENTS.md`), never by pushing a branch, creating another preview stack or deploying staging. When the change is going to ship, open one short-lived PR into `staging`; production changes only when the owner says "push live".

Alec removed the persistent content-staging banner. Do not bring it back, add page-bottom padding for it, or replace it with another persistent alert. Keep write refusal, disabled payment widgets, and submission safeguards behind the scenes. The absence of a banner does not make staging production or make its totals live.

Read back the deployed revision, exercise navigation and forms without sending real submissions, check phone and desktop layout, preserve image quality, and verify main/production stayed unchanged. A completed draft is not an approved production release. Track any remaining policy or evidence gates explicitly in the review record.
