# The athlete portal (`/crew`)

A phone page for Chicago Pickleball: Wheelie Big Dills. A person signs in with their email, saves a
finished video and its cover, copies the caption, and sends clips back. It is not a member system.
Anything that is not one of those jobs belongs somewhere else.

| Part   | Where                                                          |
| ------ | -------------------------------------------------------------- |
| Page   | `public/crew.html`, `public/js/crew.js`, `src/css/crew.css`    |
| Server | `src/crew.js` (`/api/crew/me`, `sign-in`, `sign-out`, `tap`)   |
| Data   | D1 `atl-crew` (staging: `atl-crew-staging`), `schema/crew.sql` |
| Run it | `cfrun node scripts/crew.mjs`                                  |
| Tests  | `test/crew.test.js`                                            |

## What signing in means

An email on our list is enough, with no code and no password (Alec, Dec 21 2026). So the sign-in
is a convenience, not proof of who someone is: a person who knows a crew member's address can open
the page.

- **Nothing private goes on the page.** Finished videos, captions, and updates written as if public.
  No phone numbers, addresses, health details, travel plans or money. A page that needs any of
  those needs an emailed link first.
- The page is unlisted and `noindex`. Never link it from a public page, the sitemap or `llms.txt`.
- Clips go through the open upload page on `videos.adapttolife.org`, which has its own release
  checkbox and limits. A name on an upload is what the sender typed, never verified. The portal fills in their name. The upload page asks for their email once
  and remembers it on that phone. We never put an email in a link.
- Limits: 10 wrong emails an hour from one network, then a pause; 30 videos an hour per person
  from one network.
  Unusual activity sends one email an hour to hello@. Turnstile checks the sign-in form.
- The database keeps a hash of each sign-in, never the sign-in itself. Activity is deleted after 30
  days, and a phone stays signed in for 90.

## People

Keep the file **outside this repo** (the tool refuses one inside it). It holds real addresses.

```json
[
  {
    "slug": "sam-example",
    "name": "Sam Example",
    "emails": ["sam@example.com"],
    "ig_account": "public"
  }
]
```

`ig_account` is `public`, `private`, or left out when we don't know. It decides whether the page says
to invite us as a collaborator or to tag us.

```sh
cfrun node scripts/crew.mjs members /path/outside/the/repo/crew.json         # shows the change
cfrun node scripts/crew.mjs members /path/outside/the/repo/crew.json --yes   # writes it
cfrun node scripts/crew.mjs remove sam-example --yes                         # off, and signed out
```

Staging only ever gets made-up people.

## Videos

A video goes on the page **after our own post is confirmed live**, never before. Then:

```json
{
  "id": "2027-01-open-night",
  "kind": "pack",
  "title": "Open night at the club",
  "video_slug": "the-slug-on-the-watch-hub",
  "caption": "Two short lines at most, 15 to 30 words.",
  "location_tip": "Mount Prospect, Illinois",
  "live_at": "2027-01-05T18:00:00Z",
  "ends_at": "2027-02-05T18:00:00Z"
}
```

`cfrun node scripts/crew.mjs post pack.json` checks the caption, and that the video, cover and watch
page all open, before it shows the change. Add `--yes` to write it.

Captions: one or two lines, 15 to 30 words, no emoji, hashtags or dashes outside a link, and never
announce who is talking. To give one person their own words, add
`"captions": { "sam-example": "..." }`, keyed by their slug.

Same-video collaborator invites would put one video on our profile twice, so accept a crew invite
only for a different cut, with Alec's yes.

## Updates

`"kind": "update"` with a `title`, a `body`, and an optional `link` and `link_label`. The page shows
the newest three. Write each one as if it were public, and give it an `ends_at`.

## A second group later

`lane` on people and posts keeps groups apart (`crew` today). A volunteer group would be a new
lane with its own posts, on the same page and tables. Do not add one until someone runs it.
