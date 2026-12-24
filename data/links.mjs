// /links: the page behind the Instagram bio and the Facebook Page website field.
//
// Alec, Nov 8 2026: "Can we make the links better? I want this to help convert
// social media to website. We can do even better than linktree bc we can create
// our own website custom with pictures and videos and go above and beyond."
//
// Why it is a page and not a list: a reel viewer taps through to find out who
// these athletes are. So the page opens on the same court they just watched,
// then a visual gift studio, the reels, the people, the medals, and one field
// to follow along. Every internal button carries utm tags (public/js/attribution.js
// carries them into a Givebutter gift). A post can link /links?from=<key> to
// open on its own section and tag what follows with that post.
//
// Built by scripts/build-guides.mjs (npm run guides) through
// scripts/lib/links-page.mjs. Facts here repeat what /pickleball and the event
// stories already say; change them there first.

// Dec 6 2026: 720x1280 10-shot 16.5s flagship highlight reel (Astra + Opus +
// Fable + Neon council cut & delivery pass), encoded from native 4K camera
// originals spanning Aug-Dec 2026 across Brick House, Monster Smash, and ACE
// (zero proxy upscaling, zero concat glitches, zero cans, zero GLASA):
// Bob arms-wide celebration (Frame 0 poster, 50% slow-mo from 60fps), Robby
// drop serve, Alec's favorite Brick House full-house sweep, August doubles
// (Ken & Brian), Brick House net applause, Amanda forehand -> bronze-medal
// smile, Samir net paddle rip, 5-chair Brick House net talk & thumbs-up, and
// Dave's low forehand lunge into the lens looping straight back to Bob.
export const HERO = {
  video: "/videos/links/crew-reel.62cbf13c.mp4",
  poster: "/videos/links/crew-reel.bc1654d1.webp",
  label: "Wheelchair pickleball athletes from Chicago Pickleball: Wheelie Big Dills playing, congratulating each other at the net, and celebrating across Brick House, Monster Smash, and ACE",
  sub: "Chicago Pickleball: Wheelie Big Dills. A $15 donation covers an athlete’s night on court.",
  gift: 15,
};

// "Right now" cards at the top of /links (above #give) so a viewer tapping
// "link in bio" from a live Reel lands straight on the active event page.
// The primary item also appears as the first jump pill above the fold in the hero.
export const FEATURED_NOW = [
  {
    key: "us-open-2027",
    href: "/us-open-2027",
    pill: "2027 US Open lottery",
    tag: "Jan 13 to 19",
    title: "2027 US Open Player Lottery",
    line: "Free to enter. Every date, how to get ready and a calendar invite.",
    primary: true,
  },
  {
    key: "picklr-hybrid",
    href: "/picklr#hybrid",
    tag: "Sat, Jan 30",
    title: "Learn to Play Hybrid at The Picklr",
    line: "Free wheelchair and standing clinic in Mount Prospect, 1 to 3 p.m.",
    primary: false,
  },
];

// Mini Impact Studio scenes inside #give: every gift offered on /links covers
// court nights, so every scene stays strictly on court-night play (zero
// sidelines or tournament mismatch). Videos load lazily when visible and fall
// back cleanly to the crisp still image on reduced motion or Save-Data.
export const GIVE_SCENES = [
  {
    key: "night",
    amounts: [15],
    img: "/images/links/court-swing.c9c6d061.webp",
    w: 900,
    h: 600,
    pos: "58% 50%",
    alt: "A wheelchair pickleball athlete reaching wide for a forehand on an indoor court",
    tag: "One night on court",
  },
  {
    key: "rally",
    amounts: [60],
    img: "/videos/brickhouse/rally.b2aaa4e5.webp",
    w: 720,
    h: 1280,
    video: "/videos/brickhouse/rally.40af1f04.mp4",
    pos: "50% 62%",
    alt: "Wheelchair pickleball athletes rallying on court at Brick House Pickleball",
    tag: "Brick House Open Court",
  },
  {
    key: "compete",
    amounts: [129],
    img: "/images/links/hero-fistbump.c4ee797a.webp",
    w: 900,
    h: 600,
    pos: "56% 42%",
    alt: "A wheelchair athlete and a standing player bumping fists across the pickleball net",
    tag: "Open Court nights",
  },
  {
    key: "gym",
    amounts: [225, 900],
    img: "/videos/crew/full-house.298ca1a8.webp",
    w: 720,
    h: 1280,
    video: "/videos/crew/full-house.3c1fb1b0.mp4",
    pos: "50% 60%",
    alt: "A full house of wheelchair pickleball athletes playing at Brick House Pickleball",
    tag: "10 to 15 athletes a night",
  },
];

// "Watch the reels": vertical cuts on our own video hub (videos.adapttolife.org,
// served from Cloudflare). [watch slug, title, line, duration, poster]
export const VIDEO_HUB = "https://videos.adapttolife.org";
export const REELS = [
  ["giving-tuesday-2026", "Giving Tuesday 2026", "The crew across Chicago’s Open Court clubs", "0:48", "/images/links/reel-gt-2026.bae662bc.webp"],
  ["bob-giving-tuesday-24s", "Bob Swanson", "Doubles gold at Monster Smash", "0:29", "/images/links/reel-bob-gt.9e1d2481.webp"],
  ["crew-hype-15s", "Wheelie Big Dills", "A quick one to share", "0:15", "/images/links/reel-crew-15s.5e3f5eb1.webp"],
];

// Same people, order and facts as the crew cards on /pickleball.
// Dec 6 2026: upgraded from cutouts to 4K-sourced editorial 4:5 court portraits
// (public/images/crew/*.webp) and expanded to include Ben, Dave, Samir and Kurt.
export const CREW = [
  {
    slug: "juan",
    name: "Juan",
    tag: "Ambassador",
    img: "/images/crew/juan.webp",
    w: 720,
    h: 900,
    fact: "Singles gold at Monster Smash. He asked the APP Tour for its first wheelchair division, and got it.",
    href: "/juan",
    cta: "Read his story",
    share: "/juan",
  },
  {
    slug: "brian",
    name: "Brian",
    img: "/images/crew/brian.webp",
    w: 720,
    h: 900,
    fact: "US Open silver and bronze. Six medals in all, two of them gold.",
    href: "/blog/brian-liss",
    cta: "Read his story",
    share: "/blog/brian-liss",
  },
  {
    slug: "bob",
    name: "Bob",
    img: "/images/crew/bob.webp",
    w: 720,
    h: 900,
    fact: "Doubles gold at Monster Smash, with Kenneth Holman.",
    href: "/pickleball#bob",
    cta: "See more",
    share: "/pickleball#bob",
  },
  {
    slug: "robby",
    name: "Robby",
    img: "/images/crew/robby.webp",
    w: 720,
    h: 900,
    fact: "Two US Opens, plus singles bronze and doubles silver at Monster Smash.",
    href: "/pickleball#robby",
    cta: "See more",
    share: "/pickleball#robby",
  },
  {
    slug: "ken",
    name: "Ken",
    img: "/images/crew/ken.webp",
    w: 720,
    h: 900,
    fact: "Doubles silver at Monster Smash, with Robby.",
    href: "/pickleball#ken",
    cta: "See more",
    share: "/pickleball#ken",
  },
  {
    slug: "amanda",
    name: "Amanda",
    img: "/images/crew/amanda.webp",
    w: 720,
    h: 900,
    fact: "Doubles bronze at Monster Smash, with Kasey Stelter.",
    href: "/pickleball#amanda",
    cta: "See more",
    share: "/pickleball#amanda",
  },
  {
    slug: "ben",
    name: "Ben",
    img: "/images/crew/ben.webp",
    w: 720,
    h: 900,
    fact: "Wheelie Big Dills regular at Brick House and ACE Pickleball Club.",
    href: "/pickleball#ben",
    cta: "See more",
    share: "/pickleball#ben",
  },
  {
    slug: "dave",
    name: "Dave",
    img: "/images/crew/dave.webp",
    w: 720,
    h: 900,
    fact: "On court with the Wheelie Big Dills at ACE Pickleball Club.",
    href: "/pickleball#dave",
    cta: "See more",
    share: "/pickleball#dave",
  },
  {
    slug: "samir",
    name: "Samir",
    img: "/images/crew/samir.webp",
    w: 720,
    h: 900,
    fact: "Plays wheelchair doubles with the crew at ACE Pickleball Club.",
    href: "/pickleball#samir",
    cta: "See more",
    share: "/pickleball#samir",
  },
  {
    slug: "kurt",
    name: "Kurt",
    img: "/images/crew/kurt.webp",
    w: 720,
    h: 900,
    fact: "Plays wheelchair doubles with the crew at ACE Pickleball Club.",
    href: "/pickleball#kurt",
    cta: "See more",
    share: "/pickleball#kurt",
  },
];

// The Monster Smash results cards, with the alt text the story page uses.
export const MEDALS = [
  ["0-cover", "Six athletes, six medals: 2 gold, 2 silver, 2 bronze. Monster Smash results card with The Pickle Lodge and Adapt To Life logos."],
  ["2-juan", "Juan Ortiz, gold, singles."],
  ["4-bob", "Bob Swanson, gold, doubles with Kenneth Holman."],
  ["5b-robby-silver", "Robby Wolf, silver, doubles with Ken Carwell."],
  ["6-ken", "Ken Carwell, silver, doubles with Robby Wolf."],
  ["5a-robby-bronze", "Robby Wolf, bronze, singles."],
  ["1-amanda", "Amanda Tworek, bronze, doubles with Kasey Stelter."],
];

// Featured lead story in #stories (looping Court 29 video) + sharp 352x352 rows.
export const LEAD_STORY = {
  href: "/events/app-vlasic-classic-2026",
  title: "The APP Tour’s first wheelchair division",
  line: "How Juan got the APP to say yes, live from Court 29 in Highland Park.",
  img: "/videos/road/app-court.0625e898.webp",
  video: "/videos/road/app-court.ccb1dddd.mp4",
  w: 540,
  h: 960,
  alt: "Wheelchair pickleball players competing on APP Tour Court 29 in Highland Park",
};

// [href, title, line, thumbnail, w, h, darkTile?]
export const STORIES = [
  ["/juan", "Juan Ortiz, on CBS News Chicago", "Selkirk Advocate Team, his press and his road to the US Open", "/images/links/juan-celebrate.f467454d.webp", 352, 352, false],
  ["/bread-and-butter", "Bread & Butter, part of the Selkirk family", "Three Locos, four medals at Monster Smash, and crew favorites", "/images/links/bnb-loco.dbb155df.webp", 352, 352, false],
  ["/brickhouse", "Brick House Pickleball, Lake Forest", "An Open Court club, where the crew trains", "/images/links/brickhouse-net.6da91f42.webp", 352, 352, false],
  ["/ace", "ACE Pickleball Club, Des Plaines", "Open Court club, Try Adaptive Night and 18 hybrid lessons", "/images/links/ace-adaptive.48cbd772.webp", 352, 352, false],
  ["/picklr", "The Picklr, Mount Prospect", "Learn to Play Hybrid Jan 30, 18 hybrid lessons and the Chicago Classic", "/images/partners/picklr-mount-prospect-white.png", 723, 236, true],
  ["/sponsor-adaptive-athletes", "Sponsor an athlete", "Court time, training and tournament travel", "/images/links/sponsor-reach.7bfeed45.webp", 352, 352, false],
];

// /links?from=<key>: the section a post's link opens on. Rose's captions and
// Story stickers use these keys; anything else falls back to the normal order.
export const FROM = {
  "monster-smash": "medals",
  medals: "medals",
  crew: "crew",
  juan: "crew",
  app: "stories",
  bnb: "stories",
  "bread-and-butter": "stories",
  road: "give",
  "giving-tuesday": "give",
  gt: "give",
  now: "now",
  lottery: "now",
  "us-open": "now",
  "us-open-2027": "now",
  give: "give",
  donate: "give",
  play: "play",
  rules: "play",
  sponsor: "partners",
  brickhouse: "partners",
  picklr: "partners",
  ace: "partners",
  hybrid: "now",
  "picklr-hybrid": "now",
  classic: "stories",
  bob: "reels",
  reels: "reels",
  video: "reels",
};

// ?from=<key> that also picks a gift: the Giving Tuesday posts ask for $15.
export const FROM_GIFT = { "giving-tuesday": 15, gt: 15 };
