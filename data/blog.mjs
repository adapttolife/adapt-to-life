// data/blog.mjs: the Adapt To Life blog at /blog.
//
// Alec, Nov 12 2026: "I think we're ready to create a blog for
// adapttolife.org ... We have story pages for parts of our team and community
// (and many more to come) ... we can throw a collection of these pages into
// the blog and build a popular content machine for SEO and ai search ... How
// to build a program? The numbers don't lie, build in public and share the
// story of what it takes to be in adaptive sports."
//
// scripts/build-blog.mjs (npm run blog) reads this file and writes:
//   public/blog.html              the hub: every entry below, by section
//   public/blog/<slug>.html       one page per post in POSTS
//   public/blog/feed.xml          RSS for every entry
//   public/llms.txt               a plain map of the site for AI search
//
// Two kinds of entry:
//   LISTED  pages that already exist at their own URL (people pages, event
//           stories, guides, /numbers). The blog collects them; it never moves
//           them, because their URLs are on share cards, QR codes and posts.
//   POSTS   new writing that lives at /blog/<slug>.
//
// Rules for every post (the same ones the rest of the site follows):
//   - Facts only. Every number names its source in a comment beside it.
//   - Quotes are verbatim, from the person, with their OK. Never write a story
//     for an athlete: collect their words (a voice note is enough).
//   - Adapt To Life funds and supports; clubs host and run the play. "Athletes
//     we support", never "our athletes", "our program" or "our sessions".
//   - No calculator: one amount per idea, never add, multiply or convert.
//   - Never name GLASA, in words or in a photo. Look at every image.
//   - No session days or schedules; athletes looking to play go to
//     adaptivesportsnearme.com.
//   - Every money button says Donate.
//   - A post names its author, a person in AUTHORS, with their face. A byline
//     is a promise: that person has read every word and stands behind it.
//     Never put a name on words its owner hasn't seen.
//
// Adding a post: add it to POSTS, run `npm run blog`, then
// `node scripts/make-og.mjs blog-<slug>` for its share card, then
// `npm run blog` again, and add /blog/<slug> to public/sitemap.xml.

// The four sections, in the order of the hub's tabs. The blurb shows under
// the tabs when a reader picks one.
export const SECTIONS = {
  stories: { name: "Stories", blurb: "Athletes, ambassadors and the people behind the fund." },
  road: { name: "On the road", blurb: "Where the athletes we support played, what happened, and who made it possible." },
  guides: { name: "Guides", blurb: "Plain answers for donors and sponsors." },
  public: { name: "Building in public", blurb: "The numbers behind the work, in the open." },
};

// The people who write here (Alec, Nov 12 2026, looking at a post signed
// "Adapt To Life" under the logo: "Should the author be me? A person? Use my
// profile picture more? Give more authenticity"). Every post's `author` is a
// key below. `photo` is a square region of a photo already on the site, cut
// to a 160px round avatar; `url` is the person's bio, which is also their id
// in structured data; `bio` uses facts already published there.
export const AUTHORS = {
  alec: {
    name: "Alec Tranel",
    role: "Founder and executive director, Adapt To Life",
    jobTitle: "Founder & Executive Director", // as on /about
    url: "/about#alec",
    photo: { src: "public/images/founder.webp", x: 490, y: 76, w: 880, h: 880 }, // the /about portrait, head and shoulders (Alec: "zoom out more")
    bio: "In a wheelchair since he was six, Alec spent more than twenty years in adaptive sports as an athlete and a coach.", // /about
    // His own profiles (Instagram, LinkedIn): shown in the "Written by" box and
    // given to search engines as the same person (sameAs). Add them when he
    // sends them; never guess a handle.
    sameAs: [],
  },
};

// Authors appear on posts only. The blog page and the pages it collects carry
// no author: they are the organization's own pages. Alec, Nov 12 2026: "I
// don't think we need my name there ... Eventually Karen will write something
// and we'll invite different ppl from the community ... Maybe for now we just
// have nothing?"

// One photograph per entry, the same shape everywhere (Alec, Nov 12 2026:
// "Should we have pictures or icons? It feels sloppy"). Pictures, never icon
// tiles. Each is a 3:2 region (x, y, w, h in the source's pixels) of a photo
// the site already uses; build-blog.mjs cuts it to public/images/blog/
// <key>-<width>.<hash>.webp, where the hash comes from this spec, so changing
// a crop writes new files and drops the old ones. Look at every new photo
// before it ships: no GLASA or "Great Lakes Games" shirts.
const PHOTO = {
  // Juan mid-swing in color with Brian in an Adapt To Life shirt behind him
  // (matches the upgraded /juan page and /links crew rail).
  juan: {
    src: "public/images/crew/juan-action.webp",
    x: 0,
    y: 155,
    w: 720,
    h: 480,
    alt: "Juan Ortiz swinging through a forehand in his sport wheelchair on an indoor pickleball court with Brian Liss behind him",
  },
  // Karen's profile photo, as on /karen and /about. Alec, Nov 12 2026: "For
  // Karen, use her profile image" (it replaced a water-skiing crop).
  karen: {
    src: "public/images/karen.jpg",
    x: 0,
    y: 0,
    w: 900,
    h: 600,
    alt: "Portrait of Karen Atkinson, Adapt To Life board member, ambassador, and cofounder of Adaptive Sports Near Me",
  },
  // Tim's own photo, as on /tim and the fund page. It shows another
  // organization's jersey; Alec kept it on Nov 5 ("the rule covers words we
  // write, not this historical photo of the fund's namesake"). Full frame.
  tim: {
    src: "public/images/tim.webp",
    x: 11,
    y: 0,
    w: 1057,
    h: 705,
    alt: "Tim Gruensfelder competing on court in his sport wheelchair",
  },
  // Ryan reaching low for the ball, in black and white (Brick House shoot).
  // Alec, Nov 12 2026, replacing the 720px reel frame of the crew at the
  // Lodge: "Can we pick a better picture?", then sent this frame as the one.
  // (Amanda mid-swing, assets/photos/court-swing.jpg full frame, was the
  // other choice: she took bronze there and it is the event's share card.)
  smash: {
    src: "public/images/athletes/ryan-reach.webp",
    x: 0,
    y: 162,
    w: 960,
    h: 640,
    alt: "Wheelchair pickleball athlete reaching low for a shot during indoor tournament play",
  },
  // A player mid-swing, ball in the air (ACE shoot), in place of the 720px
  // reel frame from court 29. Alec, Nov 12 2026: "Let's update the APP
  // image". The ACE shoot's group photos are out: one shows a Great Lakes
  // Games shirt (see the no-GLASA rule).
  app: {
    src: "public/images/athletes/wheelie-4.webp",
    x: 0,
    y: 0,
    w: 1500,
    h: 1000,
    alt: "Wheelchair pickleball player mid-swing on an indoor court with the ball in the air",
  },
  chair: {
    src: "public/images/athletes/juan-chair.webp",
    x: 0,
    y: 139,
    w: 1600,
    h: 1067,
    alt: "Close-up of a lightweight aluminum sport wheelchair on an indoor pickleball court",
  },
  sponsor: {
    src: "assets/photos/cap-profile.jpg",
    x: 0,
    y: 0,
    w: 3900,
    h: 2600,
    alt: "Wheelchair pickleball athlete lining up a return during an indoor practice session",
  },
  matching: {
    src: "assets/photos/paddle-portrait.jpg",
    x: 0,
    y: 0,
    w: 3900,
    h: 2600,
    alt: "Wheelchair pickleball player holding a paddle courtside during an indoor session",
  },
  numbers: {
    src: "assets/photos/pickleball-court.jpg",
    x: 0,
    y: 145,
    w: 3467,
    h: 2311,
    alt: "Athletes gathered together on an indoor pickleball court with paddles in hand",
  },
  rcos: {
    src: "public/images/asnm-directory.f2c97ef83f.webp",
    x: 26,
    y: 0,
    w: 1388,
    h: 925,
    alt: "Adaptive Sports Near Me free directory showing search by city and sport across 2,231 programs",
  },
  roadmap: {
    src: "public/images/athletes/wheelie-58.webp",
    x: 0,
    y: 0,
    w: 1500,
    h: 1000,
    alt: "Wheelchair pickleball players tapping paddles at the net after a match",
  },
};

// Pages that already exist. `label` replaces the date for evergreen pages.
// `published` sorts the feed (first publish, from git history or the page's
// own data). Titles and lines here are short on purpose; each page keeps its
// own longer title and description.
export const LISTED = [
  {
    href: "/juan",
    section: "stories",
    title: "Juan Ortiz",
    dek: "Paralyzed at 14, Hall of Famer in wheelchair softball, dad of three, and Adapt To Life’s first ambassador.",
    label: "Ambassador",
    published: "2026-09-19",
    photo: PHOTO.juan,
  },
  {
    href: "/karen",
    section: "stories",
    title: "Karen Atkinson",
    dek: "A retired Army captain, Adapt To Life board member and ambassador, and cofounder of Adaptive Sports Near Me.",
    label: "Board member · Ambassador",
    published: "2026-06-25",
    photo: PHOTO.karen,
  },
  {
    href: "/tim",
    section: "stories",
    title: "Tim Gruensfelder",
    dek: "The wheelchair basketball athlete whose love of the game lives on through the Hustle & Heart Fund.",
    label: "In memory",
    published: "2026-06-24",
    photo: PHOTO.tim,
  },
  {
    href: "/events/monster-smash-2026",
    section: "road",
    story: "monster-smash-2026", // title, line and date come from data/event-stories.mjs
    dek: "A Halloween tournament weekend at The Pickle Lodge in Cincinnati. The host made it free for wheelchair athletes, and the athletes we support came home with six medals.",
    photo: PHOTO.smash,
  },
  {
    href: "/events/app-vlasic-classic-2026",
    section: "road",
    story: "app-vlasic-classic-2026",
    dek: "Juan Ortiz asked the APP Tour for a wheelchair division in Highland Park. Five full teams played the APP’s first.",
    photo: PHOTO.app,
  },
  {
    href: "/sport-wheelchair-cost",
    section: "guides",
    guide: "sport-wheelchair-cost", // title and date come from data/guides.mjs
    dek: "A sport wheelchair runs $4,000 to $6,000, and insurance doesn’t cover it.",
    photo: PHOTO.chair,
  },
  {
    href: "/sponsor-adaptive-athletes",
    section: "guides",
    guide: "sponsor-adaptive-athletes",
    dek: "What sponsoring a wheelchair pickleball athlete pays for, and what a sponsor gets back.",
    photo: PHOTO.sponsor,
  },
  {
    href: "/corporate-matching",
    section: "guides",
    guide: "corporate-matching",
    dek: "Many employers match gifts to 501(c)(3) nonprofits. How to get yours matched, with our legal name, EIN and IRS letter.",
    photo: PHOTO.matching,
  },
  {
    href: "/numbers",
    section: "public",
    title: "The numbers",
    dek: "Every number in our goal for the year ahead, and what each one pays for.",
    label: "Updated live",
    published: "2026-11-06",
    photo: PHOTO.numbers,
  },
  {
    href: "/rcos",
    section: "public",
    title: "Building Adaptive Sports Near Me with RCOS at RPI",
    dek: "How a lunch at Move United turned into two semesters of open source university engineering and a directory of 2,231 programs.",
    label: "Technology partner",
    published: "2026-12-02",
    photo: PHOTO.rcos,
  },
  {
    href: "/roadmap",
    section: "public",
    title: "Our roadmap",
    dek: "What Adapt To Life runs today, the shared tools we are building next, and where this work is headed.",
    label: "Roadmap",
    published: "2026-12-01",
    photo: PHOTO.roadmap,
  },
];

// New writing, at /blog/<slug>, each signed by its author (AUTHORS). The
// newest entry, post or page, leads the hub. Empty for now: Alec, Nov 12
// 2026, on the first draft (a viral reel's numbers): "Don't post the viral
// reel post." The next post starts from the author's own words.
//
//   "<slug>": {
//     section, title, short, h1, description, dek, lead, published,
//     author: "alec", keyPoints: [...], body: `<h2>...</h2><p>...</p>`,
//     sources: [[name, note, href]], og: { file, alt }, photo: { src, x, y, w, h, alt },
//   },
export const POSTS = {
  // Juan in the CBS News Chicago special (Alec, Dec 25 2026: put the video on
  // Juan's page and write a post from its transcript). Every quote is from the
  // special (youtube.com/watch?v=gKrbWLZ5zNo), word for word, and each speaker
  // was matched to the picture, because the captions name nobody. The captions
  // also misspell names: "Marlon English" and "Kalisha Pettus" are CBS's own
  // spellings (cbsnews.com/chicago/miracleshots), "Jorge Alfaro" is The
  // Trace's; on air he goes by George. Anything not said in the special has
  // its source beside it.
  "juan-ortiz-miracle-shots": {
    section: "stories",
    title: "Juan Ortiz and the Chicago Hornets in CBS Chicago’s Miracle Shots",
    short: "Juan Ortiz in Miracle Shots",
    h1: "&ldquo;Sport opened doors for me.&rdquo;",
    description:
      "Juan Ortiz and three more Chicago gunshot survivors watch their stories together in the CBS News Chicago special Miracle Shots. What they said about sport, recovery and each other.",
    dek: "Four Chicago gunshot survivors, one room, and what wheelchair basketball gave Juan Ortiz.",
    lead: "In a new CBS News Chicago special, Juan Ortiz and three more gunshot survivors watch their stories together and talk about what came after.",
    published: "2026-12-26",
    author: "alec",
    keyPoints: [
      "Miracle Shots is a CBS News Chicago series, made with The Trace, about Chicagoans who were shot and survived.", // cbsnews.com/chicago/miracleshots
      "The new special brings four of them together for the first time: Juan Ortiz, Jorge Alfaro, Kalisha Pettus and Marlon English.", // the video's description
      "Juan plays wheelchair basketball for the Chicago Hornets and is Adapt To Life&rsquo;s first ambassador.",
    ],
    video: {
      id: "gKrbWLZ5zNo",
      name: "Four Chicago shooting survivors share their raw stories of recovery in \"Miracle Shots\" special",
      description:
        "Four Chicago gun violence survivors come together in one room for the first time to meet each other, watch their Miracle Shots episodes, and reflect on their recovery.",
      uploadDate: "2026-12-25T16:33:38-08:00",
      duration: "PT51M24S",
      publisher: "CBS Chicago",
      // Chapter times are YouTube's; Juan says his name at 40:03.
      caption:
        'Miracle Shots, CBS Chicago, 51 minutes. <a href="https://www.youtube.com/watch?v=gKrbWLZ5zNo&amp;t=2057s" target="_blank" rel="noopener">The Hornets begin at 34:17</a>, and <a href="https://www.youtube.com/watch?v=gKrbWLZ5zNo&amp;t=2403s" target="_blank" rel="noopener">Juan introduces himself at 40:03</a>. It includes police video, and survivors describe being shot.',
    },
    body: `
      <p>When someone is shot in Chicago, the news usually tells us that night. We rarely hear from that person again. Miracle Shots goes back and asks. The CBS News Chicago series, made with the nonprofit newsroom The Trace, lets survivors tell the story in their own voices.</p>
      <p>The new special puts four of them in one room for the first time. They watch each other&rsquo;s episodes, and then they talk. One of them is Juan Ortiz, a Chicago Hornets player and Adapt To Life&rsquo;s first ambassador.</p>
      {{video}}
      <h2>&ldquo;That&rsquo;s my family&rdquo;</h2>
      <p>Juan grew up around Humboldt Park. He was 14 when he was shot, and he has used a wheelchair ever since. In the special he remembers what he promised God in the moments after: &ldquo;I&rsquo;ll change the person that I am.&rdquo;</p>
      <p>Then he found wheelchair basketball. Jorge Alfaro, George to his players, coached Juan in high school and coaches the Hornets now. Jorge was 10 when a gun that kids were playing with went off and hit him in the back. He has played wheelchair sports since he was 16.</p>
      <blockquote>
        <p>&ldquo;Sport opened doors for me that taught me how to live the rest of my life.&rdquo;</p>
        <cite>Juan Ortiz, in Miracle Shots</cite>
      </blockquote>
      <p>The Trace <a href="https://www.thetrace.org/2026/06/chicago-hornets-shooting-adaptive-sports/" target="_blank" rel="noopener">filled in the years between</a>. Juan left high school, earned his GED at 22 and enrolled in college, then went on to study for a master&rsquo;s degree. Today he is an IT director, married, with three kids. He told The Trace that nearly three quarters of the Hornets started using wheelchairs because they were shot.</p>
      <p>&ldquo;That&rsquo;s my family,&rdquo; he says of the team. &ldquo;Those are the people that know me most.&rdquo;</p>
      <h2>&ldquo;More of a chess game&rdquo;</h2>
      <p>Juan knows some people see wheelchair basketball and think it&rsquo;s cute. He hopes the footage shows them how competitive it is. He calls the pick and roll &ldquo;a deadly move,&rdquo; and says the sport &ldquo;becomes more of a chess game and a positioning game.&rdquo;</p>
      <p>The cameras followed the Hornets as they chased nationals, which the team hadn&rsquo;t reached in a decade. They qualified. Then injuries and work schedules caught up with the roster, and The Trace reports that they had to withdraw. Jorge isn&rsquo;t done. &ldquo;We&rsquo;re coming back,&rdquo; he says in the episode.</p>
      <h2>The wins and the losses</h2>
      <p>Nobody in the room pretends this is easy. Juan talks about his kids learning to ride a bike, and the grief of not being able to help them. He says he hates having to use his chair, and in the same breath he says it &ldquo;opens up the world.&rdquo; Both are true for him, and he says so to people who understand.</p>
      <p>Then there is Jorge, talking about the teenager he used to coach. &ldquo;I&rsquo;m just proud of you,&rdquo; he tells Juan. &ldquo;I love you, bro.&rdquo;</p>
      <h2>Three more people to meet</h2>
      <p><strong>Marlon English</strong> was shot in 2015, while he was part of the push for a trauma center on the South Side. The activists won, and he went to the victory party with his cast still on. He turned to urban farming, and he cofounded Stick Talk, which works with young people and survivors of gun violence. &ldquo;I got a lot of things to lose and I got purpose,&rdquo; he says. <a href="https://www.cbsnews.com/chicago/video/marlon-english/" target="_blank" rel="noopener">Watch Marlon&rsquo;s episode</a>.</p>
      <p><strong>Kalisha Pettus</strong> was shot five times in 2024 and lost her left leg. She had to fight for disability benefits while she was still recovering. Now she is lifting again and coaching at her gym, including other amputees. About her personalized prosthetic leg in the summer: &ldquo;I&rsquo;m always wearing shorts and I love showing it off.&rdquo; <a href="https://www.cbsnews.com/chicago/video/kalisha-pettus/" target="_blank" rel="noopener">Watch Kalisha&rsquo;s episode</a>.</p>
      <p><strong>Jorge Alfaro</strong> has a message for anyone newly hurt who feels alone: &ldquo;Keep reaching. You&rsquo;re going to touch my hand.&rdquo; <a href="https://www.cbsnews.com/chicago/video/the-chicago-hornets/" target="_blank" rel="noopener">Watch the Hornets episode</a>.</p>
      <h2>&ldquo;It&rsquo;s really all of us&rdquo;</h2>
      <p>CBS counts nearly 30,000 people who were shot in Chicago over the past decade and survived. Juan pictures &ldquo;a whole stadium full of people.&rdquo; It is easy to say it happens in a different community, on a different block. He doesn&rsquo;t accept that. &ldquo;How do we all become accountable for it?&rdquo; he asks. &ldquo;It&rsquo;s really all of us.&rdquo;</p>
      <h2>What Juan is building now</h2>
      <p>Juan found pickleball in 2025 at a Chicago Park District clinic. A year later he asked the APP Tour for a wheelchair division and got its first. He plays with Chicago Pickleball: Wheelie Big Dills, a crew Adapt To Life funds and supports, and he hosts a podcast, <a href="https://www.youtube.com/playlist?list=PLicbd8EPPD71aI6Zbk-yNmMmWPufZo6UP" target="_blank" rel="noopener">Chicago Grit</a>, where people like him tell their own stories. His first guest was Jorge.</p>
      <p><a href="/juan">Read more about Juan</a>, from the Hall of Fame to his road to the US Open.</p>
    `,
    cta: {
      kicker: "Hustle &amp; Heart Fund",
      heading: "Help an athlete get on court",
      copy: "A $15 donation covers an athlete&rsquo;s night on court at Open Court clubs across the Chicago area.",
      href: "/donate?amount=15&amp;utm_source=blog&amp;utm_medium=web&amp;utm_campaign=blog-juan-ortiz-miracle-shots",
      secondaryLabel: "Meet Juan",
      secondaryHref: "/juan",
    },
    sources: [
      ["Miracle Shots special", "CBS Chicago on YouTube, December 25, 2026", "https://www.youtube.com/watch?v=gKrbWLZ5zNo"],
      ["Miracle Shots: The Voices of Gunshot Survivors", "every episode, from CBS News Chicago", "https://www.cbsnews.com/chicago/miracleshots/"],
      ["Meet the Gunshot Survivors Who Are Healing Through Wheelchair Basketball", "The Trace, June 23, 2026", "https://www.thetrace.org/2026/06/chicago-hornets-shooting-adaptive-sports/"],
      ["Juan Ortiz", "his pickleball story, on his page", "/juan"],
    ],
    sourceNote: "Quotes are from the special. Names are spelled the way CBS News Chicago and The Trace print them.",
    og: { file: "blog-juan-ortiz-miracle-shots-v1-card.jpg", alt: "Sport opened doors for me. Adapt To Life. Juan Ortiz on court in his sport wheelchair, looking back over his shoulder." },
    // Juan on court in black and white, as shot; /juan's own thumbnail is the color swing.
    photo: { src: "public/images/athletes/juan-court.webp", x: 0, y: 0, w: 1998, h: 1332, alt: "Juan Ortiz in his sport wheelchair on an indoor court, looking back over his shoulder" },
  },
  // Brian Liss (Alec, Nov 13 2026: "I know we don't have Brian page done yet
  // but we can still 'set it up' and reference it here", from the Selkirk
  // page; he and Juan "want to be apart of this"). Built only from words and
  // facts already published with approval: his quote on /hustle-and-heart, his
  // record on /pickleball (medals only, never his first year or a count of his
  // US Opens: brian-liss-record). His own answers to five questions go in next.
  "brian-liss": {
    section: "stories",
    title: "Brian Liss: US Open Silver and Bronze in Wheelchair Pickleball",
    short: "Brian Liss",
    h1: "&ldquo;The chair didn&rsquo;t fix me.&rdquo;",
    description:
      "Brian Liss has won silver and bronze at the US Open, and six medals in all, two of them gold. He plays with Chicago Pickleball: Wheelie Big Dills, the wheelchair pickleball crew Adapt To Life funds and supports.",
    dek: "US Open silver and bronze, six medals in all, and a chair that gave him options.",
    lead: "Brian Liss plays wheelchair pickleball with Chicago Pickleball: Wheelie Big Dills, a crew Adapt To Life funds and supports. He has won silver and bronze at the US Open.",
    published: "2026-11-13",
    author: "alec",
    keyPoints: [
      "Brian Liss has won silver and bronze at the US Open, and six medals in all, two of them gold.", // /pickleball (Brian's own count, Nov 11)
      "He plays with Chicago Pickleball: Wheelie Big Dills, the wheelchair pickleball crew Adapt To Life funds and supports.",
      "In his words: &ldquo;The chair didn&rsquo;t fix me. It gave me options I didn&rsquo;t have before.&rdquo;", // /hustle-and-heart
    ],
    stats: [
      ["2", "US Open medals, silver and bronze"],
      ["6", "medals in all, two of them gold"],
    ],
    body: `
      <h2>In his words</h2>
      <blockquote>
        <p>&ldquo;Now I can play pickleball, keep up with my kid, and choose how I move. The chair didn&rsquo;t fix me. It gave me options I didn&rsquo;t have before.&rdquo;</p>
        <cite>Brian Liss, Chicago Pickleball: Wheelie Big Dills</cite>
      </blockquote>
      <h2>The record</h2>
      {{stats}}
      <p>Brian plays with the Wheelie Big Dills at Open Court clubs across the Chicago area, beside the clubs&rsquo; own members.</p>
      <h2>On the road</h2>
      <p>The Road to the US Open is a season of tournament travel for the crew. Its last stop is the <a href="https://www.usopenpickleball.com/" target="_blank" rel="noopener">US Open</a> in Naples in spring 2027, for athletes whose names come up in the lottery. <a href="/road">See the road</a>.</p>
      <div class="bp-diptych">
        <figure class="clip bp-clip" data-clip>
          <video muted loop playsinline preload="none" width="540" height="960" poster="/videos/road/app-court.0625e898.webp" data-src="/videos/road/app-court.ccb1dddd.mp4" aria-hidden="true"></video>
          <figcaption class="clip-cap"><b>APP Court 29</b><span>Highland Park</span></figcaption>
        </figure>
        <figure class="bp-frame">
          <img src="/images/crew/juan-action.webp" alt="Juan Ortiz swinging through a forehand while Brian Liss watches from the baseline in an Adapt To Life shirt" width="720" height="900" loading="lazy" decoding="async">
          <figcaption class="clip-cap"><b>With Juan Ortiz</b><span>Open Court session</span></figcaption>
        </figure>
      </div>
    `,
    cta: {
      kicker: "Hustle &amp; Heart Fund",
      heading: "Keep the crew on court",
      copy: "A $15 donation covers an athlete&rsquo;s night on court at Open Court clubs across the Chicago area.",
      href: "/donate?amount=15&amp;utm_source=blog&amp;utm_medium=web&amp;utm_campaign=blog-brian-liss",
      secondaryLabel: "Meet the crew",
      secondaryHref: "/pickleball#brian",
    },
    sources: [
      ["Hustle &amp; Heart Fund", "Brian&rsquo;s words, as published on the fund page", "/hustle-and-heart"],
      ["Chicago Pickleball: Wheelie Big Dills", "Brian&rsquo;s record, on the crew page", "/pickleball#brian"],
      ["The Road to the US Open", "the season ahead", "/road"],
    ],
    og: { file: "blog-brian-liss-v1-card.jpg", alt: "The chair didn't fix me. Adapt To Life. Brian Liss smiling on an indoor court, paddle in hand." },
    photo: { src: "public/images/athletes/wheelie-5.webp", x: 0, y: 0, w: 1500, h: 1000, alt: "Brian Liss leaning into a forehand in his sport wheelchair, neon pickleball suspended in front of him at ACE Pickleball Club" },
  },
};
