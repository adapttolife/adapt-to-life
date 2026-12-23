// Donor stewardship, opted-in retention journey, and campaign milestone alerts.
//
// Everything here runs through Resend (never Givebutter marketing), respects
// communication_opt_in strictly, and follows the Adapt To Life voice (short,
// plain, warm, zero dashes, zero hashtags, zero calculator math, "covers" court
// time rather than "puts an athlete on court").
import { campaignPosition, usd, YEAR_GOAL, WBD_GOAL } from "./fund.js";
import { brandFor, segmentIdFor, topicIdFor } from "./newsletter-brands.js";
import {
  brandStatus,
  normalizeEmail,
  refused,
  resendCall,
  unsubscribeUrl,
} from "./newsletter-series.js";
import { mailAllowed, mailConfigured, sendMail } from "./mail-transport.js";
import { INTAKE_FROM, intakeInbox } from "./intake.js";
import {
  esc,
  houseSignoff,
  recordTransactionalFailure,
  HOUSE_INBOX,
  HOUSE_BRAND,
} from "./email.js";
import { RETRY_WINDOW_MS, nextAttemptAt, windowRefusal } from "./mail-window.js";
import { withD1Retry } from "./d1_retry.js";

export const HUSTLE_HEART_CAMPAIGN_ID = "683765";
export const HUSTLE_HEART_CAMPAIGN_CODE = "IXM5DR";
export const SPONSORS_CAMPAIGN_ID = "685049";
export const SPONSORS_CAMPAIGN_CODE = "MNL0JS";
export const GIVEBUTTER_ACCOUNT_NUMBER = "397103";
export const ALEC_DONOR_FROM = "Alec at Adapt To Life <hello@mail.adapttolife.org>";
export const COURT_REEL_URL =
  "https://videos.adapttolife.org/watch/crew-hype-15s?utm_source=donor-email&utm_medium=email&utm_campaign=thank-you";

export function isHustleHeartCampaign(gift) {
  const id = String(gift?.campaignId || "")
    .trim()
    .toUpperCase();
  return id === HUSTLE_HEART_CAMPAIGN_ID || id === HUSTLE_HEART_CAMPAIGN_CODE;
}

export function isSponsorsCampaign(gift) {
  const id = String(gift?.campaignId || "")
    .trim()
    .toUpperCase();
  return id === SPONSORS_CAMPAIGN_ID || id === SPONSORS_CAMPAIGN_CODE;
}

const SPONSOR_TIERS = {
  "sponsor-a-night": {
    name: "Sponsor a night",
    minAmount: 225,
    subject: "Thank you for sponsoring a night on court",
    opener: "Thank you for sponsoring a night on court for the crew.",
    checklist:
      "Confirm business name and send a photo/thank you from the night they covered.",
  },
  "athlete-sponsor": {
    name: "Athlete sponsor",
    minAmount: 1548,
    subject: "Thank you for sponsoring an athlete",
    opener:
      "Thank you for sponsoring an athlete’s year of training with Adapt To Life.",
    checklist:
      "Confirm recognition preferences and share training updates for the year ahead.",
  },
  "train-to-compete": {
    name: "Train to Compete",
    minAmount: 15480,
    subject: "Thank you for backing Train to Compete",
    opener: "Thank you for backing the Train to Compete program with Adapt To Life.",
    checklist:
      "Schedule 48-hour call, confirm program naming exclusivity, and add logo to site.",
  },
  teammate: {
    name: "Teammate",
    minAmount: 1000,
    subject: "Welcome, Teammate (Adapt To Life)",
    opener: "Thank you for joining Adapt To Life as a Teammate.",
    checklist: "Collect name/logo for supporters wall and schedule social thank you.",
  },
  coach: {
    name: "Coach",
    minAmount: 3500,
    subject: "Welcome, Coach (Adapt To Life)",
    opener: "Thank you for joining Adapt To Life as a Coach.",
    checklist:
      "Collect logo for /donate partner grid, supporters wall, and social thank you.",
  },
  captain: {
    name: "Captain",
    minAmount: 11700,
    subject: "Welcome, Captain (Adapt To Life)",
    opener: "Thank you for joining Adapt To Life as a Captain.",
    checklist:
      "Call within 24 hours; confirm 52-night naming exclusivity, logo on /donate, and spotlight.",
  },
  champion: {
    name: "Champion",
    minAmount: 21000,
    subject: "Welcome, Champion (Adapt To Life)",
    opener: "Thank you for joining Adapt To Life as a Champion.",
    checklist:
      "Call within 24 hours; confirm Road to the US Open naming exclusivity and /road logo.",
  },
  "founding-partner": {
    name: "Founding Partner",
    minAmount: 50000,
    subject: "Welcome, Founding Partner (Adapt To Life)",
    opener: "Thank you for joining Adapt To Life as a Founding Partner.",
    checklist:
      "Call today; confirm full-year naming, homepage/goal logo, and multi-season plan.",
  },
};

function tierSlug(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function detectSponsorTier(gift) {
  const amt = Math.round(Number(gift?.amount) || 0);
  const explicit = String(gift?.sponsorTier || "").trim();
  if (explicit) {
    const def = SPONSOR_TIERS[tierSlug(explicit)];
    if (!def || amt >= def.minAmount) return explicit;
    return "";
  }
  const utmCamp = String(gift?.utmCampaign || "")
    .trim()
    .toLowerCase();
  if (utmCamp.startsWith("sponsor-")) {
    const slug = utmCamp.slice("sponsor-".length);
    const def = SPONSOR_TIERS[slug];
    // Only award the tier when the actual paid amount meets the tier minimum.
    if (def && amt >= def.minAmount) return def.name;
  }
  if (isSponsorsCampaign(gift)) {
    if (amt >= 50000) return "Founding Partner";
    if (amt >= 21000) return "Champion";
    if (amt >= 15480) return "Train to Compete";
    if (amt >= 11700) return "Captain";
    if (amt >= 3500) return "Coach";
    if (amt >= 1548) return "Athlete sponsor";
    if (amt >= 1000) return "Teammate";
    if (amt >= 225) return "Sponsor a night";
    return "";
  }
  return "";
}

export function sponsorWelcomeCopy(tierName) {
  const def = SPONSOR_TIERS[tierSlug(tierName)];
  if (def) return { subject: def.subject, opener: def.opener };
  return {
    subject: "Thank you for sponsoring through Adapt To Life",
    opener: "Thank you for sponsoring through Adapt To Life.",
  };
}

export function sponsorChecklistFor(tierName) {
  return (
    SPONSOR_TIERS[tierSlug(tierName)]?.checklist ||
    "Confirm business recognition preferences and send a personal follow up within 48 hours."
  );
}

export function stewardshipSubject(gift) {
  const who =
    [gift.firstName, gift.lastName].filter(Boolean).join(" ") || gift.email || "Donor";
  const amount = gift.amount != null ? usd(gift.amount) : "";
  const tier = detectSponsorTier(gift);
  const n = Number(gift.amount) || 0;
  if (tier) return `Sponsor gift (${tier}): ${who} (${amount})`;
  if (n >= 5000) return `Major gift ($5,000+): ${who} (${amount}), call today`;
  if (n >= 1000) return `Major gift: ${who} (${amount}), follow up within 24 hours`;
  if (n >= 250)
    return `Leadership gift: ${who} (${amount}), personal thank you within 48 hours`;
  return `New donation: ${who}${amount ? ` (${amount})` : ""}`;
}

// Unified Adapt To Life donor-letter shell shared by Day-0 Thank-You, Day-14
// Impact Proof, and Day-45 Monthly Invite so every donor email looks and feels
// like one consistent, warm personal note from Alec (in both light & dark mode).
export function donorEmailShell(
  bodyHtml,
  { footerNote = "", unsubUrl = "", postal = "" } = {},
) {
  const unsubHtml = unsubUrl
    ? `<p style="margin:10px 0 0;color:#6b6b70;font-size:12.5px;line-height:1.5">` +
      `${esc(footerNote || "You chose updates when you gave at adapttolife.org.")} ` +
      `<a href="${esc(unsubUrl)}" style="color:#6b6b70;text-decoration:underline">Unsubscribe</a>` +
      (postal ? `<br>${esc(postal)}` : "") +
      `</p>`
    : "";
  return (
    `<div style="background:#f9f7f2;padding:24px 14px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e6e0d5;border-top:4px solid #ff5c39;padding:26px 24px 22px;color:#1c1a15;font-size:16px;line-height:1.6">` +
    `<div style="margin:0 0 18px;padding-bottom:14px;border-bottom:1px solid #ede8df">` +
    `<span style="font-size:12px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#1c1a15">ADAPT TO LIFE</span>` +
    `<span style="font-size:12px;color:#6b6b70"> &middot; Hustle &amp; Heart Fund</span>` +
    `</div>` +
    bodyHtml +
    `<div style="margin-top:26px;padding-top:16px;border-top:1px solid #ede8df">` +
    `<p style="margin:0;color:#6b6b70;font-size:13px;line-height:1.5">Adapt To Life<br>` +
    `501(c)(3) nonprofit &middot; EIN 41-3213344</p>` +
    unsubHtml +
    `</div>` +
    `</div>` +
    `</div>`
  );
}

export function donorCalloutHtml(primaryLine, secondaryLine = "") {
  if (!primaryLine && !secondaryLine) return "";
  return (
    `<div style="margin:18px 0;padding:14px 16px;border-radius:10px;background:#faf8f4;border:1px solid #e6dfd2;border-left:3px solid #ff5c39;color:#1c1a15">` +
    (primaryLine
      ? `<p style="margin:0${secondaryLine ? " 0 6px" : ""};font-weight:700;color:#1c1a15">${esc(primaryLine)}</p>`
      : "") +
    (secondaryLine
      ? `<p style="margin:0;color:#4a463f;font-size:15px">${esc(secondaryLine)}</p>`
      : "") +
    `</div>`
  );
}

const MAX_FOLLOWUP_ATTEMPTS = 4;
const DAY_MS = 24 * 60 * 60 * 1000;
const FREE_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "rocketmail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "att.net",
  "sbcglobal.net",
  "comcast.net",
  "xfinity.com",
  "verizon.net",
  "cox.net",
  "charter.net",
  "spectrum.net",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "hey.com",
  "fastmail.com",
  "duck.com",
  "example.com",
]);

export function isWorkEmail(email) {
  const domain = String(email || "")
    .trim()
    .toLowerCase()
    .split("@")[1];
  if (!domain || !domain.includes(".")) return false;
  return !FREE_MAIL_DOMAINS.has(domain);
}

// One plain impact line tied to the verified unit costs on /donate and /numbers.
// Never asks the reader to multiply or convert, and frames court time as
// covering an athlete's night on court (never "puts an athlete on court").
export function giftImpactLine(gift) {
  if (!isHustleHeartCampaign(gift)) return "";
  const amount = Math.round(Number(gift.amount) || 0);
  if (amount <= 0) return "";
  const money = usd(amount);
  if (gift.recurring) {
    if (amount === 15)
      return `Your ${money} monthly gift covers a night on court every month for one athlete.`;
    if (amount === 60)
      return `Your ${money} monthly gift covers four nights on court every month for one athlete.`;
    if (amount === 129)
      return `Your ${money} monthly gift covers unlimited sessions every month for one athlete training to compete.`;
    if (amount === 900)
      return `Your ${money} monthly gift covers four nights on court every month for up to 15 athletes.`;
    return `Your ${money} monthly gift helps cover nights on court for the crew every month.`;
  }
  if (amount === 15)
    return `Your ${money} gift covers a night on court for one athlete.`;
  if (amount === 60)
    return `Your ${money} gift covers four nights on court for one athlete.`;
  if (amount === 129)
    return `Your ${money} gift covers a month of unlimited sessions for one athlete training to compete.`;
  if (amount === 225)
    return `Your ${money} gift covers a full night on court for up to 15 athletes.`;
  if (amount === 1000)
    return `Your ${money} gift covers about one tournament trip for an athlete.`;
  if (amount === 1548)
    return `Your ${money} gift covers a year of unlimited sessions for one athlete.`;
  if (amount === 3500) return `Your ${money} gift covers about one athlete’s US Open.`;
  if (amount > 225)
    return `Your ${money} gift covers a full night on court for up to 15 athletes, with more toward the weeks ahead.`;
  return `Your ${money} gift helps cover nights on court for the crew every week.`;
}

// Prior gift count and lifetime amount for the same donor email, excluding the
// current transaction so repeat recognition works both on webhook arrival and
// during cron recovery. Fail-open: a read error or minimal test mock returns 0.
export async function donorHistory(env, email, excludeTransactionId = "") {
  const clean = normalizeEmail(email);
  if (!clean || !env.WAIVERS_DB) return { priorCount: 0, priorTotal: 0 };
  try {
    const row = await env.WAIVERS_DB.prepare(
      `SELECT COUNT(*) AS prior_count, COALESCE(SUM(amount), 0) AS prior_total
         FROM donor_gifts
        WHERE email = ? AND transaction_id <> ?
          AND COALESCE(status, 'succeeded') = 'succeeded'`,
    )
      .bind(clean, String(excludeTransactionId || ""))
      .first();
    return {
      priorCount: Number(row?.prior_count) || 0,
      priorTotal: Number(row?.prior_total) || 0,
    };
  } catch {
    return { priorCount: 0, priorTotal: 0 };
  }
}

// Live campaign snapshot for Day-0 emails and staff stewardship briefs. Never
// throws and never fabricates a number when Givebutter is unreachable.
export async function liveCampaignSummary(env) {
  if (!env?.GIVEBUTTER_API_KEY) return null;
  try {
    const w = await campaignPosition(env, "wbd");
    if (!w?.live) return null;
    const total = (Number(w.raised) || 0) + (Number(w.inkind) || 0);
    const goal = Number(w.goal) || WBD_GOAL;
    const year = w.parts?.year || { raised: 0, goal: YEAR_GOAL };
    return {
      total,
      raised: Number(w.raised) || 0,
      inkind: Number(w.inkind) || 0,
      goal,
      donors: Number(w.donors) || 0,
      yearRaised: Number(year.raised) || 0,
      yearGoal: Number(year.goal) || YEAR_GOAL,
    };
  } catch {
    return null;
  }
}

// Enriched internal notification fields for hello@adapttolife.org: turns a raw
// transaction alert into a 48-hour personal stewardship brief.
export function buildStewardshipPayload(gift, history = {}, live = null) {
  const n = Number(gift.amount) || 0;
  const amount = gift.amount != null ? usd(gift.amount) : "";
  const priorCount = Number(history?.priorCount) || 0;
  const lifetimeTotal = (Number(history?.priorTotal) || 0) + n;
  const totalGifts = priorCount + 1;
  const tier = detectSponsorTier(gift);
  const cues = [];
  if (tier) {
    cues.push(`Sponsor tier: ${tier}. ${sponsorChecklistFor(tier)}`);
  } else if (n >= 5000) {
    cues.push("Major gift ($5,000+): personal call from Alec today.");
  } else if (n >= 1000) {
    cues.push(
      "Major gift ($1,000+): personal call or video from Alec within 24 hours.",
    );
  } else if (n >= 250) {
    cues.push(
      "Leadership gift ($250+): 30 second personal thank you video from Alec or Juan within 48 hours.",
    );
  } else if (n >= 100 || priorCount > 0) {
    cues.push(
      "Worth a 30 second personal thank you video or note from Alec or Juan within 48 hours.",
    );
  }
  if (isWorkEmail(gift.email)) {
    const domain = String(gift.email || "").split("@")[1] || "";
    cues.push(
      `Work email detected (${domain}): good candidate for a quick corporate matching follow up.`,
    );
  }
  const payload = {
    Amount: amount,
    Campaign: gift.campaignTitle || "",
    Recurring: gift.recurring ? "Yes (monthly)" : "One time",
    "Donor history":
      priorCount > 0
        ? `Repeat donor (${totalGifts} gifts, ${usd(lifetimeTotal)} total)`
        : "First time donor",
    "Communication opt in": gift.communicationOptIn
      ? "Yes (eligible for Resend updates)"
      : "No (transactional thank you only)",
    "Givebutter transaction": gift.transactionId || "",
  };
  if (tier) payload["Sponsor tier"] = tier;
  if (gift.phone) payload["Phone"] = gift.phone;
  if (gift.contactId) {
    payload["Givebutter contact"] =
      `https://dashboard.givebutter.com/accounts/${GIVEBUTTER_ACCOUNT_NUMBER}/contacts/${encodeURIComponent(gift.contactId)}`;
  }
  if (cues.length) payload["Stewardship cue"] = cues.join(" ");
  if (live) {
    payload["Campaign standing"] =
      `${usd(live.total)} toward ${usd(live.goal)} (Every week: ${usd(live.yearRaised)} of ${usd(live.yearGoal)})`;
  }
  return payload;
}

// Schedule opted-in retention steps right after a gift is recorded. Strictly
// skipped when communication_opt_in is false or when the gift predates
// DONOR_FOLLOWUP_CUTOFF. Fail-open if the table is not yet migrated in a mock.
export async function scheduleDonorFollowups(env, gift, opts = {}) {
  if (
    !env?.WAIVERS_DB ||
    !gift?.communicationOptIn ||
    !gift?.email ||
    !gift?.transactionId
  )
    return { scheduled: 0 };
  const transacted = new Date(gift.transactedAt || Date.now());
  if (!Number.isFinite(transacted.getTime())) return { scheduled: 0 };
  if (env.DONOR_FOLLOWUP_CUTOFF) {
    const cutoff = new Date(env.DONOR_FOLLOWUP_CUTOFF);
    if (Number.isFinite(cutoff.getTime()) && transacted < cutoff)
      return { scheduled: 0 };
  }
  const retryOpts = opts?.sleep ? { sleep: opts.sleep } : undefined;
  const now = new Date().toISOString();
  const email = normalizeEmail(gift.email);
  const steps = [
    { step: "resend_sync", dueAt: now },
    {
      step: "day14_impact",
      dueAt: new Date(transacted.getTime() + 14 * DAY_MS).toISOString(),
    },
  ];
  if (!gift.recurring) {
    steps.push({
      step: "day45_monthly",
      dueAt: new Date(transacted.getTime() + 45 * DAY_MS).toISOString(),
    });
  }
  let scheduled = 0;
  try {
    for (const s of steps) {
      const r = await withD1Retry(
        () =>
          env.WAIVERS_DB.prepare(
            `INSERT INTO donor_followups
              (transaction_id, step, email, due_at, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'pending', ?, ?)
             ON CONFLICT(transaction_id, step) DO NOTHING`,
          )
            .bind(gift.transactionId, s.step, email, s.dueAt, now, now)
            .run(),
        retryOpts,
      );
      if (r?.meta?.changes) scheduled++;
    }
  } catch (err) {
    console.error("donor_followups schedule skipped:", err?.message || err);
  }
  return { scheduled };
}

// Add an opted-in donor to the ATL Resend Segment + Topic without ever
// overwriting an existing unsubscribe or team-wide opt-out.
export async function syncOptedInDonorToResend(env, email, firstName = "") {
  const brand = brandFor("atl");
  const segment = segmentIdFor(env, brand);
  const topic = topicIdFor(env, brand);
  if (!env?.RESEND_API_KEY || !segment || !topic)
    return { ok: false, notConfigured: true };
  if (!mailAllowed(env, email)) return { ok: true, dropped: true };
  const clean = normalizeEmail(email);
  const enc = encodeURIComponent;
  const found = await resendCall(env, "GET", `/contacts/${enc(clean)}`);
  if (found.status === 404) {
    const body = { email: clean, unsubscribed: false, segments: [{ id: segment }] };
    if (firstName) body.first_name = String(firstName).trim().slice(0, 60);
    const made = await resendCall(env, "POST", "/contacts", body);
    if (!made.ok && made.status !== 409)
      throw await refused(made, "create donor contact");
  } else if (found.ok) {
    const existing = await found.json().catch(() => null);
    // Respect a prior global opt-out: never re-enroll someone who left everything.
    if (existing?.unsubscribed) return { ok: true, skipped: "unsubscribed" };
    const status = await brandStatus(env, clean, "atl");
    if (status === "opted_out" || status === "unsubscribed")
      return {
        ok: true,
        skipped: status === "opted_out" ? "topic_opted_out" : "unsubscribed",
      };
    const joined = await resendCall(
      env,
      "POST",
      `/contacts/${enc(clean)}/segments/${enc(segment)}`,
    );
    if (!joined.ok && joined.status !== 409)
      throw await refused(joined, "add donor to ATL segment");
  } else {
    throw await refused(found, "look up donor contact");
  }
  const opted = await resendCall(env, "PATCH", `/contacts/${enc(clean)}/topics`, [
    { id: topic, subscription: "opt_in" },
  ]);
  if (!opted.ok) throw await refused(opted, "opt donor in to ATL topic");
  return { ok: true, synced: true };
}

// Render opted-in follow-up emails (Day-14 Impact Proof and Day-45 Monthly
// Invite) in the exact same Adapt To Life donor-letter shell as Day-0 Thank-You,
// with required unsubscribe + postal address quietly in the footer.
export function renderDonorFollowupEmail(step, gift, { unsubUrl, postal = "" } = {}) {
  const name = gift?.firstName || "there";
  const footerNote = "You chose updates when you gave at adapttolife.org.";
  const linkStyle = "color:#b9391e;font-weight:700;text-decoration:underline";

  if (step === "day14_impact") {
    const subject = "Two weeks on court since your gift";
    const text = [
      `Hi ${name},`,
      "",
      "Two weeks ago you backed Chicago Pickleball: Wheelie Big Dills through the Hustle & Heart Fund. I wanted to send a quick note with nothing to ask for, just a look at the community you helped keep on court.",
      "",
      "Every week, 10 to 15 wheelchair pickleball athletes show up, drill together and push each other toward the tournaments ahead.",
      "",
      `Watch a 15 second clip from the court: ${COURT_REEL_URL}`,
      "Follow the crew: https://adapttolife.org/pickleball",
      "",
      "With hustle and heart,",
      "Alec",
      houseSignoff(),
      "",
      `${footerNote} Unsubscribe: ${unsubUrl}`,
      postal,
    ]
      .filter(Boolean)
      .join("\n");

    const html = donorEmailShell(
      `<p style="margin:0 0 14px">Hi ${esc(name)},</p>` +
        `<p style="margin:0 0 14px">Two weeks ago you backed Chicago Pickleball: Wheelie Big Dills through the Hustle &amp; Heart Fund. I wanted to send a quick note with nothing to ask for, just a look at the community you helped keep on court.</p>` +
        donorCalloutHtml(
          "10 to 15 wheelchair pickleball athletes on court every week.",
          "Drilling together, competing, and building toward the tournaments ahead.",
        ) +
        `<p style="margin:0 0 14px"><a href="${esc(COURT_REEL_URL)}" style="${linkStyle}">Watch a 15 second clip from the court</a><br>` +
        `<a href="https://adapttolife.org/pickleball" style="color:#b9391e;text-decoration:underline">Meet the crew</a> &middot; ` +
        `<a href="https://adapttolife.org/road" style="color:#b9391e;text-decoration:underline">Follow the road to the US Open</a></p>` +
        `<p style="margin:0">Thank you for being part of it.</p>` +
        `<p style="margin:16px 0 0">With hustle and heart,<br><strong>Alec</strong></p>`,
      { footerNote, unsubUrl, postal },
    );
    return { subject, text, html };
  }

  if (step === "day45_monthly") {
    const subject = "Keeping a night on court every month";
    const text = [
      `Hi ${name},`,
      "",
      "Thank you again for your gift to the Hustle & Heart Fund. Because of supporters like you, Chicago Pickleball: Wheelie Big Dills keeps showing up on court every week.",
      "",
      "If you ever want to make that support automatic, $15 a month covers a night on court every month for one athlete.",
      "",
      "No pressure at all. You can look anytime at https://adapttolife.org/donate?amount=15&frequency=monthly or see where the year stands at https://adapttolife.org/numbers.",
      "",
      "With hustle and heart,",
      "Alec",
      houseSignoff(),
      "",
      `${footerNote} Unsubscribe: ${unsubUrl}`,
      postal,
    ]
      .filter(Boolean)
      .join("\n");

    const html = donorEmailShell(
      `<p style="margin:0 0 14px">Hi ${esc(name)},</p>` +
        `<p style="margin:0 0 14px">Thank you again for your gift to the Hustle &amp; Heart Fund. Because of supporters like you, Chicago Pickleball: Wheelie Big Dills keeps showing up on court every week.</p>` +
        donorCalloutHtml(
          "$15 a month covers a night on court every month for one athlete.",
          "Change or pause anytime in Givebutter’s supporter portal.",
        ) +
        `<p style="margin:0 0 14px">No pressure at all. If you ever want to make your support automatic, it takes a minute on the donate page.</p>` +
        `<p style="margin:0 0 14px"><a href="https://adapttolife.org/donate?amount=15&amp;frequency=monthly" style="${linkStyle}">See monthly options</a><br>` +
        `<a href="https://adapttolife.org/numbers" style="color:#b9391e;text-decoration:underline">See where the year stands</a></p>` +
        `<p style="margin:16px 0 0">With hustle and heart,<br><strong>Alec</strong></p>`,
      { footerNote, unsubUrl, postal },
    );
    return { subject, text, html };
  }

  return null;
}
export function donorFollowupStep(step, gift) {
  const name = gift?.firstName || "there";
  if (step === "day14_impact") {
    return {
      key: "donor-day14-impact",
      brand: "atl",
      plain: true,
      subject: "Two weeks on court since your gift",
      preheader: "A quick look at the crew you helped keep playing.",
      paragraphs: [
        `Hi ${name},`,
        "Two weeks ago you backed Chicago Pickleball: Wheelie Big Dills through the Hustle & Heart Fund. I wanted to send a quick note with nothing to ask for, just a look at the community you helped keep on court.",
        {
          text: "Every week, 10 to 15 wheelchair pickleball athletes show up, drill together and push each other toward the tournaments ahead. You can watch a 15 second clip from the court or meet the crew on the site.",
          link: {
            label: "watch a 15 second clip from the court",
            href: COURT_REEL_URL,
            external: true,
          },
        },
        {
          text: "Thank you for being part of it. You can follow the crew anytime at adapttolife.org/pickleball.",
          link: { label: "adapttolife.org/pickleball", href: "/pickleball" },
        },
      ],
      signature: ["Alec", "Founder, Adapt To Life"],
    };
  }
  if (step === "day45_monthly") {
    return {
      key: "donor-day45-monthly",
      brand: "atl",
      plain: true,
      subject: "Keeping a night on court every month",
      preheader: "A simple way to keep the crew rolling all year.",
      paragraphs: [
        `Hi ${name},`,
        "Thank you again for your gift to the Hustle & Heart Fund. Because of supporters like you, Chicago Pickleball: Wheelie Big Dills keeps showing up on court every week.",
        {
          text: "If you ever want to make that support automatic, $15 a month covers a night on court every month for one athlete, and $60 a month covers four nights.",
          link: { label: "$15 a month", href: "/donate?amount=15&frequency=monthly" },
        },
        {
          text: "No pressure at all. You can always see where the year stands on the numbers breakdown.",
          link: { label: "the numbers breakdown", href: "/numbers" },
        },
      ],
      signature: ["Alec", "Founder, Adapt To Life"],
    };
  }
  return null;
}

// Cron worker: processes due opted-in donor follow-ups (Resend sync, Day-14
// impact proof, Day-45 monthly invite). Never sends to anyone who opted out.
export async function runDonorFollowups(env, opts = {}) {
  const out = { ok: true, scanned: 0, sent: 0, skipped: 0, failed: 0 };
  if (!env?.WAIVERS_DB) return { ...out, ok: false, error: "no WAIVERS_DB" };
  if (!mailConfigured(env)) return { ...out, ok: false, error: "mail not configured" };

  const now = (opts.now || new Date()).toISOString();
  const staleBefore = new Date(Date.parse(now) - 15 * 60 * 1000).toISOString();
  let rows = [];
  try {
    const res = await env.WAIVERS_DB.prepare(
      `SELECT f.transaction_id, f.step, f.email, f.attempt_count, f.first_attempted_at,
              g.first_name, g.last_name, g.amount, g.campaign_id, g.recurring, g.communication_opt_in,
              COALESCE(g.status, 'succeeded') AS gift_status
         FROM donor_followups f
         JOIN donor_gifts g ON g.transaction_id = f.transaction_id
        WHERE f.attempt_count < ?
          AND f.due_at <= ?
          AND (f.status = 'pending'
            OR (f.status = 'sending' AND f.attempted_at < ?)
            OR (f.status = 'retry' AND f.next_attempt_at <= ?))
        ORDER BY f.due_at ASC
        LIMIT 25`,
    )
      .bind(MAX_FOLLOWUP_ATTEMPTS, now, staleBefore, now)
      .all();
    rows = res?.results || [];
  } catch (err) {
    // Table may not exist yet before the migration lands; fail soft with a log.
    return { ...out, ok: false, error: String(err?.message || err) };
  }

  for (const row of rows) {
    out.scanned++;
    const lease = crypto.randomUUID();
    const claim = await env.WAIVERS_DB.prepare(
      `UPDATE donor_followups
          SET status = 'sending', attempted_at = ?, updated_at = ?, lease_token = ?,
              attempt_count = attempt_count + 1,
              first_attempted_at = COALESCE(first_attempted_at, ?)
        WHERE transaction_id = ? AND step = ? AND attempt_count < ?
          AND (status = 'pending'
            OR (status = 'sending' AND attempted_at < ?)
            OR (status = 'retry' AND next_attempt_at <= ?))`,
    )
      .bind(
        now,
        now,
        lease,
        now,
        row.transaction_id,
        row.step,
        MAX_FOLLOWUP_ATTEMPTS,
        staleBefore,
        now,
      )
      .run();
    if (!claim?.meta?.changes) continue;

    const mark = async (status, lastError = null, nextAt = null) =>
      env.WAIVERS_DB.prepare(
        `UPDATE donor_followups
            SET status = ?, sent_at = CASE WHEN ? = 'sent' THEN ? ELSE sent_at END,
                next_attempt_at = ?, last_error = ?, lease_token = NULL, updated_at = ?
          WHERE transaction_id = ? AND step = ? AND lease_token = ?`,
      )
        .bind(
          status,
          status,
          now,
          nextAt,
          lastError,
          now,
          row.transaction_id,
          row.step,
          lease,
        )
        .run();

    try {
      if (row.gift_status && row.gift_status !== "succeeded") {
        await mark("skipped", `gift status is ${row.gift_status}`);
        out.skipped++;
        continue;
      }
      if (!row.communication_opt_in) {
        await mark("skipped", "communication_opt_in is 0");
        out.skipped++;
        continue;
      }
      if (row.step === "resend_sync") {
        const res = await syncOptedInDonorToResend(env, row.email, row.first_name);
        if (res.notConfigured) {
          await mark("skipped", "Resend segment/topic not configured");
          out.skipped++;
        } else if (res.skipped || res.dropped) {
          await mark("skipped", res.skipped || "dropped outside production");
          out.skipped++;
        } else {
          await mark("sent");
          out.sent++;
        }
        continue;
      }

      if (row.step === "day45_monthly") {
        // Skip if donor currently has an active monthly plan (or legacy recurring gift with no canceled plan).
        const activePlan = await env.WAIVERS_DB.prepare(
          `SELECT 1 AS yes FROM donor_plans WHERE email = ? AND status = 'active' LIMIT 1`,
        )
          .bind(row.email)
          .first()
          .catch(() => null);
        let recurringNow = Boolean(activePlan?.yes);
        if (!recurringNow) {
          const canceledPlan = await env.WAIVERS_DB.prepare(
            `SELECT 1 AS yes FROM donor_plans WHERE email = ? AND status IN ('canceled','paused') LIMIT 1`,
          )
            .bind(row.email)
            .first()
            .catch(() => null);
          if (!canceledPlan?.yes) {
            const legacy = await env.WAIVERS_DB.prepare(
              `SELECT 1 AS yes FROM donor_gifts
                WHERE email = ? AND recurring = 1 AND COALESCE(status, 'succeeded') = 'succeeded' LIMIT 1`,
            )
              .bind(row.email)
              .first();
            recurringNow = Boolean(legacy?.yes);
          }
        }
        if (recurringNow) {
          await mark("skipped", "donor already recurring");
          out.skipped++;
          continue;
        }
      }

      const firstAt = row.first_attempted_at || now;
      const refusal = windowRefusal(firstAt);
      if (refusal) {
        await mark("failed", refusal);
        out.failed++;
        continue;
      }

      const brand = brandFor("atl");
      const status = await brandStatus(env, row.email, "atl");
      if (status !== "opted_in") {
        await mark("skipped", `brand topic is ${status}`);
        out.skipped++;
        continue;
      }

      const unsub = await unsubscribeUrl(env, row.email, brand.key);
      const rendered = renderDonorFollowupEmail(
        row.step,
        {
          firstName: row.first_name,
          amount: row.amount,
          campaignId: row.campaign_id,
        },
        { unsubUrl: unsub, postal: brand.postal },
      );
      if (!rendered) {
        await mark("skipped", "unknown step");
        out.skipped++;
        continue;
      }

      const sent = await sendMail(
        { ...env, MAIL_TRANSPORT: "resend" },
        {
          from: env.NEWSLETTER_FROM || ALEC_DONOR_FROM,
          to: row.email,
          replyTo: HOUSE_INBOX,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          headers: {
            "List-Unsubscribe": `<${unsub}>, <mailto:${brand.inbox}?subject=Unsubscribe>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
          idempotencyKey: `donor-${row.step}-${row.transaction_id}`,
          tags: { brand: HOUSE_BRAND, kind: `donor-${row.step.replace(/_/g, "-")}` },
        },
      );
      if (sent?.dropped) {
        await mark("skipped", "dropped outside production");
        out.skipped++;
      } else {
        await mark("sent");
        out.sent++;
      }
    } catch (err) {
      const attempt = (Number(row.attempt_count) || 0) + 1;
      const firstAt = row.first_attempted_at || now;
      const retryAt =
        err?.retryable === true && attempt < MAX_FOLLOWUP_ATTEMPTS
          ? nextAttemptAt(firstAt, attempt)
          : null;
      await mark(
        retryAt ? "retry" : "failed",
        String(err?.message || err).slice(0, 400),
        retryAt,
      );
      if (!retryAt) {
        out.failed++;
        await recordTransactionalFailure(env, `donor-${row.step}`, row.email, err);
      }
    }
  }
  return out;
}

// Automated milestone alerts sent once to hello@adapttolife.org when the live
// campaign bar crosses a celebration mark, with ready-to-post copy in ATL voice.
export const FUND_MILESTONES = [
  {
    key: "total_12500",
    label: "$12,500 (25% of our $50,000 goal)",
    test: (w) => w.total >= 12500,
  },
  {
    key: "total_15000",
    label: "$15,000 toward our $50,000 goal",
    test: (w) => w.total >= 15000,
  },
  {
    key: "total_20000",
    label: "$20,000 toward our $50,000 goal",
    test: (w) => w.total >= 20000,
  },
  {
    key: "total_25000",
    label: "$25,000 (halfway to $50,000)",
    test: (w) => w.total >= 25000,
  },
  {
    key: "year_funded",
    label: "Every week funded ($27,180 covered)",
    test: (w) => w.yearRaised >= w.yearGoal,
  },
  {
    key: "total_35000",
    label: "$35,000 toward our $50,000 goal",
    test: (w) => w.total >= 35000,
  },
  {
    key: "total_40000",
    label: "$40,000 toward our $50,000 goal",
    test: (w) => w.total >= 40000,
  },
  { key: "total_50000", label: "$50,000 goal reached", test: (w) => w.total >= 50000 },
];

export async function checkFundMilestones(env, opts = {}) {
  const out = { ok: true, notified: [] };
  if (!env?.WAIVERS_DB || !mailConfigured(env)) return out;
  const live = opts.live !== undefined ? opts.live : await liveCampaignSummary(env);
  if (!live) return out;

  for (const m of FUND_MILESTONES) {
    if (!m.test(live)) continue;
    const stateKey = `milestone_reached:${m.key}`;
    const seen = await env.WAIVERS_DB.prepare(
      `SELECT value FROM qr_sync_state WHERE key = ?`,
    )
      .bind(stateKey)
      .first();
    if (seen) continue;

    const now = new Date().toISOString();
    const caption = [
      `We just crossed ${m.label}.`,
      `Every gift keeps Chicago Pickleball: Wheelie Big Dills on court every week, then on the road to the US Open.`,
      `Thank you to everyone who has backed the crew so far. See where things stand at adapttolife.org/numbers.`,
    ].join("\n\n");

    const text = [
      `Campaign milestone reached: ${m.label}`,
      "",
      `Live standing: ${usd(live.total)} toward ${usd(live.goal)}`,
      `Every week: ${usd(live.yearRaised)} of ${usd(live.yearGoal)}`,
      `Online donors: ${live.donors}`,
      "",
      "Ready to share social caption (brand voice, no hashtags):",
      "",
      caption,
    ].join("\n");

    const html =
      `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1c1a15;max-width:600px">` +
      `<p style="margin:0 0 12px;font-size:18px"><strong>Campaign milestone reached: ${m.label}</strong></p>` +
      `<p style="margin:0 0 14px">Live standing: <strong>${usd(live.total)}</strong> toward ${usd(live.goal)} (Every week: ${usd(live.yearRaised)} of ${usd(live.yearGoal)} &middot; ${live.donors} online donors).</p>` +
      `<p style="margin:0 0 8px;color:#6b6b70;font-size:13px">Ready to share caption:</p>` +
      `<div style="padding:14px 16px;background:#faf8f4;border-left:3px solid #ff5c39;white-space:pre-wrap">${caption}</div>` +
      `</div>`;

    await sendMail(env, {
      from: INTAKE_FROM,
      to: intakeInbox(env),
      replyTo: intakeInbox(env),
      subject: `Milestone reached: ${m.label}`,
      text,
      html,
      idempotencyKey: `fund-milestone-${m.key}`,
      tags: { brand: "adapttolife", kind: "notice-milestone" },
    });

    await env.WAIVERS_DB.prepare(
      `INSERT INTO qr_sync_state (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO NOTHING`,
    )
      .bind(stateKey, JSON.stringify({ total: live.total, at: now }), now)
      .run();
    out.notified.push(m.key);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Full Givebutter lifecycle: refunds (including out-of-order delivery) and
// monthly plan state (created, updated, paused, resumed, canceled, failed).
// ---------------------------------------------------------------------------

export async function hasRefundForTransaction(env, transactionId, opts = {}) {
  if (!env?.WAIVERS_DB || !transactionId) return false;
  const retryOpts = opts?.sleep ? { sleep: opts.sleep } : undefined;
  try {
    const row = await withD1Retry(
      () =>
        env.WAIVERS_DB.prepare(
          `SELECT 1 AS yes FROM donor_refunds WHERE transaction_id = ? LIMIT 1`,
        )
          .bind(String(transactionId))
          .first(),
      retryOpts,
    );
    return Boolean(row?.yes);
  } catch {
    return false;
  }
}

export async function recordRefund(env, refundData = {}) {
  if (!env?.WAIVERS_DB) throw new Error("WAIVERS_DB binding not configured");
  const refundId = String(refundData.id || refundData.refund_id || "").trim();
  // Require explicit transaction_id so a refund's own id never collides with donor_gifts.
  const transactionId = String(refundData.transaction_id || "").trim();
  if (!transactionId) return { ok: false, ignored: true };
  const key = refundId || `refund-${transactionId}`;
  const amount = Number(refundData.amount || refundData.refund_amount || 0) || 0;
  const refundedAt = String(
    refundData.created_at || refundData.refunded_at || new Date().toISOString(),
  );
  const now = new Date().toISOString();

  const ins = await env.WAIVERS_DB.prepare(
    `INSERT INTO donor_refunds (refund_id, transaction_id, amount, refunded_at, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(refund_id) DO NOTHING`,
  )
    .bind(key, transactionId, amount, refundedAt, now)
    .run();
  const inserted = Boolean(ins?.meta?.changes);

  // Mark the gift refunded and suppress any unsent thank-you email.
  await env.WAIVERS_DB.prepare(
    `UPDATE donor_gifts
        SET status = 'refunded',
            email_status = CASE WHEN email_status IN ('pending','retry') THEN 'no_email' ELSE email_status END,
            next_attempt_at = NULL,
            updated_at = ?
      WHERE transaction_id = ?`,
  )
    .bind(now, transactionId)
    .run();

  // Cancel any pending/retry Day-14 / Day-45 follow-ups for this gift.
  await env.WAIVERS_DB.prepare(
    `UPDATE donor_followups
        SET status = 'skipped', last_error = 'transaction refunded', next_attempt_at = NULL, updated_at = ?
      WHERE transaction_id = ? AND status IN ('pending','retry')`,
  )
    .bind(now, transactionId)
    .run();

  if (inserted && mailConfigured(env)) {
    const gift = await env.WAIVERS_DB.prepare(
      `SELECT first_name, last_name, email, amount FROM donor_gifts WHERE transaction_id = ?`,
    )
      .bind(transactionId)
      .first()
      .catch(() => null);
    const who =
      [gift?.first_name, gift?.last_name].filter(Boolean).join(" ") ||
      gift?.email ||
      `Transaction ${transactionId}`;
    const amtText = usd(amount || gift?.amount || 0);
    await sendMail(env, {
      from: INTAKE_FROM,
      to: intakeInbox(env),
      replyTo: intakeInbox(env),
      subject: `Refund processed: ${who} (${amtText})`,
      text: `A Givebutter refund was processed for ${who} (${amtText}, transaction ${transactionId}). Pending donor follow-up emails for this gift have been canceled automatically.`,
      html: `<p>A Givebutter refund was processed for <strong>${esc(who)}</strong> (${esc(amtText)}, transaction ${esc(transactionId)}).</p><p>Any pending donor follow-up emails for this gift have been canceled automatically.</p>`,
      idempotencyKey: `donor-refund-notice-${key}`,
      tags: { brand: HOUSE_BRAND, kind: "notice-refund" },
    }).catch((err) => console.error("refund notice failed:", err?.message || err));
  }

  return { ok: true, inserted, transactionId };
}

function normalizePlanStatus(eventType, rawStatus) {
  const ev = String(eventType || "").toLowerCase();
  if (ev === "plan.canceled") return "canceled";
  if (ev === "plan.paused") return "paused";
  if (ev === "plan.failed") return "failed";
  if (ev === "plan.resumed" || ev === "plan.created") return "active";
  const st = String(rawStatus || "")
    .toLowerCase()
    .trim();
  if (!st) return null; // preserve existing status on plan.updated with no status
  if (st.includes("cancel")) return "canceled";
  if (st.includes("pause")) return "paused";
  if (st.includes("fail") || st.includes("past_due")) return "failed";
  if (st === "active") return "active";
  return null;
}

export async function schedulePlanTouches(env, planId, email, startedAt, opts = {}) {
  if (!env?.WAIVERS_DB || !planId || !email) return { scheduled: 0 };
  const retryOpts = opts?.sleep ? { sleep: opts.sleep } : undefined;
  const now = new Date().toISOString();
  const clean = normalizeEmail(email);
  const startMs = Date.parse(startedAt || now) || Date.now();
  const milestones = [
    { step: "month1_impact", dueAt: new Date(startMs + 30 * DAY_MS).toISOString() },
    { step: "month6_stepup", dueAt: new Date(startMs + 180 * DAY_MS).toISOString() },
    {
      step: "month12_anniversary",
      dueAt: new Date(startMs + 365 * DAY_MS).toISOString(),
    },
  ];
  let scheduled = 0;
  try {
    for (const m of milestones) {
      const r = await withD1Retry(
        () =>
          env.WAIVERS_DB.prepare(
            `INSERT INTO donor_plan_touches
              (plan_id, step, email, due_at, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'pending', ?, ?)
             ON CONFLICT(plan_id, step) DO NOTHING`,
          )
            .bind(String(planId), m.step, clean, m.dueAt, now, now)
            .run(),
        retryOpts,
      );
      if (r?.meta?.changes) scheduled++;
    }
  } catch (err) {
    console.error("donor_plan_touches schedule skipped:", err?.message || err);
  }
  return { scheduled };
}

export async function reactivatePlanOnCharge(env, gift, opts = {}) {
  if (!env?.WAIVERS_DB || !gift?.planId) return;
  const retryOpts = opts?.sleep ? { sleep: opts.sleep } : undefined;
  const now = new Date().toISOString();
  const clean = normalizeEmail(gift.email || "");
  try {
    await withD1Retry(
      () =>
        env.WAIVERS_DB.prepare(
          `INSERT INTO donor_plans
            (plan_id, contact_id, email, first_name, last_name, amount, frequency, status,
             started_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'monthly', 'active', ?, ?, ?)
           ON CONFLICT(plan_id) DO UPDATE SET
             status = CASE WHEN donor_plans.status = 'failed' THEN 'active' ELSE donor_plans.status END,
             amount = CASE WHEN excluded.amount > 0 THEN excluded.amount ELSE donor_plans.amount END,
             updated_at = excluded.updated_at`,
        )
          .bind(
            gift.planId,
            gift.contactId || "",
            clean,
            gift.firstName || "",
            gift.lastName || "",
            Number(gift.amount) || 0,
            gift.transactedAt || now,
            now,
            now,
          )
          .run(),
      retryOpts,
    );
  } catch (err) {
    console.error("donor_plans sync on charge skipped:", err?.message || err);
  }
}

export async function recordPlanEvent(env, eventType, planData = {}) {
  if (!env?.WAIVERS_DB) throw new Error("WAIVERS_DB binding not configured");
  const planId = String(planData.id || planData.plan_id || "").trim();
  const email = normalizeEmail(planData.email || "");
  if (!planId || !email) return { ok: false, ignored: true };

  const status = normalizePlanStatus(eventType, planData.status);
  const insertStatus = status || "active";
  const firstName = String(planData.first_name || "")
    .trim()
    .slice(0, 120);
  const lastName = String(planData.last_name || "")
    .trim()
    .slice(0, 120);
  const contactId = String(planData.contact_id || "").trim();
  const amount = Number(planData.amount) || 0;
  const frequency = String(
    planData.frequency || planData.interval || "monthly",
  ).toLowerCase();
  const now = new Date().toISOString();
  const startedAt = String(planData.start_at || planData.created_at || now);
  const canceledAt = status === "canceled" ? String(planData.canceled_at || now) : null;
  const lastFailedAt = status === "failed" ? now : null;

  await env.WAIVERS_DB.prepare(
    `INSERT INTO donor_plans
      (plan_id, contact_id, email, first_name, last_name, amount, frequency, status,
       started_at, canceled_at, last_failed_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(plan_id) DO UPDATE SET
       contact_id = COALESCE(NULLIF(excluded.contact_id, ''), donor_plans.contact_id),
       first_name = COALESCE(NULLIF(excluded.first_name, ''), donor_plans.first_name),
       last_name = COALESCE(NULLIF(excluded.last_name, ''), donor_plans.last_name),
       amount = CASE WHEN excluded.amount > 0 THEN excluded.amount ELSE donor_plans.amount END,
       frequency = excluded.frequency,
       status = COALESCE(?, donor_plans.status),
       canceled_at = COALESCE(excluded.canceled_at, donor_plans.canceled_at),
       last_failed_at = COALESCE(excluded.last_failed_at, donor_plans.last_failed_at),
       updated_at = excluded.updated_at`,
  )
    .bind(
      planId,
      contactId,
      email,
      firstName,
      lastName,
      amount,
      frequency,
      insertStatus,
      startedAt,
      canceledAt,
      lastFailedAt,
      now,
      now,
      status,
    )
    .run();

  const ev = String(eventType || "").toLowerCase();
  const who = [firstName, lastName].filter(Boolean).join(" ") || email;
  const contactLink = contactId
    ? `https://dashboard.givebutter.com/accounts/${GIVEBUTTER_ACCOUNT_NUMBER}/contacts/${encodeURIComponent(contactId)}`
    : "";

  // Check if donor opted in to communications on any succeeded gift before queuing emails.
  const optRow = await env.WAIVERS_DB.prepare(
    `SELECT MAX(communication_opt_in) AS opted_in
       FROM donor_gifts
      WHERE email = ? AND COALESCE(status, 'succeeded') = 'succeeded'`,
  )
    .bind(email)
    .first()
    .catch(() => null);
  const optedIn = Boolean(optRow?.opted_in);

  if (ev === "plan.created" && optedIn) {
    await schedulePlanTouches(env, planId, email, startedAt);
  }

  if (ev === "plan.canceled") {
    await env.WAIVERS_DB.prepare(
      `UPDATE donor_plan_touches
          SET status = 'skipped', last_error = 'plan canceled', next_attempt_at = NULL, updated_at = ?
        WHERE plan_id = ? AND step IN ('month1_impact','month6_stepup','month12_anniversary')
          AND status IN ('pending','retry')`,
    )
      .bind(now, planId)
      .run();
    if (optedIn) {
      await env.WAIVERS_DB.prepare(
        `INSERT INTO donor_plan_touches
          (plan_id, step, email, due_at, status, created_at, updated_at)
         VALUES (?, 'plan_canceled_thanks', ?, ?, 'pending', ?, ?)
         ON CONFLICT(plan_id, step) DO NOTHING`,
      )
        .bind(planId, email, now, now, now)
        .run();
    }
    if (mailConfigured(env)) {
      await sendMail(env, {
        from: INTAKE_FROM,
        to: intakeInbox(env),
        replyTo: intakeInbox(env),
        subject: `Monthly plan canceled: ${who} (${usd(amount)}/mo)`,
        text: `${who} (${email}) canceled their ${usd(amount)}/mo plan (${planId}).${contactLink ? `\nGivebutter contact: ${contactLink}` : ""}`,
        html: `<p><strong>${esc(who)}</strong> (${esc(email)}) canceled their ${esc(usd(amount))}/mo plan (${esc(planId)}).</p>${contactLink ? `<p><a href="${esc(contactLink)}">Open in Givebutter</a></p>` : ""}`,
        idempotencyKey: `donor-plan-canceled-${planId}`,
        tags: { brand: HOUSE_BRAND, kind: "notice-plan-canceled" },
      }).catch((err) =>
        console.error("plan canceled notice failed:", err?.message || err),
      );
    }
  }

  if (ev === "plan.failed" && mailConfigured(env)) {
    // Never email the donor automatically on failed billing (Givebutter sends its own).
    // Alert hello@ so Alec can send a warm personal note if needed.
    const dayKey = now.slice(0, 10);
    await sendMail(env, {
      from: INTAKE_FROM,
      to: intakeInbox(env),
      replyTo: intakeInbox(env),
      subject: `Monthly charge failed: ${who} (${usd(amount)}/mo)`,
      text: `A recurring payment attempt failed for ${who} (${email}, ${usd(amount)}/mo, plan ${planId}). Givebutter sends its own automated card-update receipt; check in personally if it stays unresolved.${contactLink ? `\nGivebutter contact: ${contactLink}` : ""}`,
      html: `<p>A recurring payment attempt failed for <strong>${esc(who)}</strong> (${esc(email)}, ${esc(usd(amount))}/mo, plan ${esc(planId)}).</p><p>Givebutter sends its own automated card-update notice; check in personally if it stays unresolved.</p>${contactLink ? `<p><a href="${esc(contactLink)}">Open in Givebutter</a></p>` : ""}`,
      idempotencyKey: `donor-plan-failed-${planId}-${dayKey}`,
      tags: { brand: HOUSE_BRAND, kind: "notice-plan-failed" },
    }).catch((err) => console.error("plan failed notice failed:", err?.message || err));
  }

  return { ok: true, planId, status };
}

function nextStepUpOffer(currentAmount) {
  const amt = Math.round(Number(currentAmount) || 0);
  if (amt < 60) {
    return {
      amount: 60,
      line: "$60 a month covers four nights on court every month for one athlete.",
      href: "https://adapttolife.org/donate?amount=60&frequency=monthly",
    };
  }
  if (amt < 129) {
    return {
      amount: 129,
      line: "$129 a month covers unlimited sessions every month for one athlete to compete.",
      href: "https://adapttolife.org/donate?amount=129&frequency=monthly",
    };
  }
  return null;
}

export function renderPlanTouchEmail(step, plan, { unsubUrl, postal = "" } = {}) {
  const name = plan?.firstName || "there";
  const footerNote = "You chose updates when you gave at adapttolife.org.";
  const linkStyle = "color:#b9391e;font-weight:700;text-decoration:underline";

  if (step === "month1_impact") {
    const subject = "Your first month keeping the crew on court";
    const text = [
      `Hi ${name},`,
      "",
      "You just hit your first full month as a monthly supporter of the Hustle & Heart Fund. Thank you for showing up consistently for Chicago Pickleball: Wheelie Big Dills.",
      "",
      "Steady monthly support is what lets athletes count on court nights week after week without wondering if next month is covered.",
      "",
      `Watch a 15 second clip from the court: ${COURT_REEL_URL}`,
      "See where the year stands: https://adapttolife.org/numbers",
      "",
      "With hustle and heart,",
      "Alec",
      houseSignoff(),
      "",
      `${footerNote} Unsubscribe: ${unsubUrl}`,
      postal,
    ]
      .filter(Boolean)
      .join("\n");
    const html = donorEmailShell(
      `<p style="margin:0 0 14px">Hi ${esc(name)},</p>` +
        `<p style="margin:0 0 14px">You just hit your first full month as a monthly supporter of the Hustle &amp; Heart Fund. Thank you for showing up consistently for Chicago Pickleball: Wheelie Big Dills.</p>` +
        donorCalloutHtml(
          "Steady monthly gifts keep court nights dependable.",
          "Athletes can focus on training, drilling, and competing.",
        ) +
        `<p style="margin:0 0 14px"><a href="${esc(COURT_REEL_URL)}" style="${linkStyle}">Watch a 15 second clip from the court</a><br>` +
        `<a href="https://adapttolife.org/numbers" style="color:#b9391e;text-decoration:underline">See where the year stands</a></p>` +
        `<p style="margin:16px 0 0">With hustle and heart,<br><strong>Alec</strong></p>`,
      { footerNote, unsubUrl, postal },
    );
    return { subject, text, html };
  }

  if (step === "month6_stepup") {
    const offer = nextStepUpOffer(plan?.amount);
    if (!offer) return null;
    const subject = "Six months with the crew";
    const text = [
      `Hi ${name},`,
      "",
      "Six months in, and your monthly support has helped keep Chicago Pickleball: Wheelie Big Dills rolling week after week. Thank you for sticking with the crew.",
      "",
      `If you ever want to step up your monthly gift, ${offer.line}`,
      "",
      "You can update your monthly amount directly in Givebutter's supporter portal (https://givebutter.com/supporter) so you never have two separate plans running. No pressure at all.",
      "",
      "Manage your plan: https://givebutter.com/supporter",
      "See where the year stands: https://adapttolife.org/numbers",
      "",
      "With hustle and heart,",
      "Alec",
      houseSignoff(),
      "",
      `${footerNote} Unsubscribe: ${unsubUrl}`,
      postal,
    ]
      .filter(Boolean)
      .join("\n");
    const html = donorEmailShell(
      `<p style="margin:0 0 14px">Hi ${esc(name)},</p>` +
        `<p style="margin:0 0 14px">Six months in, and your monthly support has helped keep Chicago Pickleball: Wheelie Big Dills rolling week after week. Thank you for sticking with the crew.</p>` +
        donorCalloutHtml(
          offer.line,
          "You can adjust your monthly amount directly inside Givebutter’s supporter portal.",
        ) +
        `<p style="margin:0 0 14px">No pressure at all. Updating your existing plan keeps everything in one place with no duplicate charges.</p>` +
        `<p style="margin:0 0 14px"><a href="https://givebutter.com/supporter" style="${linkStyle}">Manage your monthly plan</a><br>` +
        `<a href="https://adapttolife.org/numbers" style="color:#b9391e;text-decoration:underline">See where the year stands</a></p>` +
        `<p style="margin:16px 0 0">With hustle and heart,<br><strong>Alec</strong></p>`,
      { footerNote, unsubUrl, postal },
    );
    return { subject, text, html };
  }

  if (step === "month12_anniversary") {
    const subject = "One full year on court with the crew";
    const text = [
      `Hi ${name},`,
      "",
      "It has been one full year since you started supporting the Hustle & Heart Fund every month. Nothing to ask for today, just a real thank you from me and from Chicago Pickleball: Wheelie Big Dills.",
      "",
      "A full year of showing up is how adaptive sports communities actually take root.",
      "",
      "See where the crew stands: https://adapttolife.org/numbers",
      "Meet the crew: https://adapttolife.org/pickleball",
      "",
      "With hustle and heart,",
      "Alec",
      houseSignoff(),
      "",
      `${footerNote} Unsubscribe: ${unsubUrl}`,
      postal,
    ]
      .filter(Boolean)
      .join("\n");
    const html = donorEmailShell(
      `<p style="margin:0 0 14px">Hi ${esc(name)},</p>` +
        `<p style="margin:0 0 14px">It has been one full year since you started supporting the Hustle &amp; Heart Fund every month. Nothing to ask for today, just a real thank you from me and from Chicago Pickleball: Wheelie Big Dills.</p>` +
        donorCalloutHtml(
          "One full year of backing adaptive athletes.",
          "A full year of showing up is how adaptive sports communities take root.",
        ) +
        `<p style="margin:0 0 14px"><a href="https://adapttolife.org/numbers" style="${linkStyle}">See where the crew stands</a><br>` +
        `<a href="https://adapttolife.org/pickleball" style="color:#b9391e;text-decoration:underline">Meet the crew</a></p>` +
        `<p style="margin:16px 0 0">With hustle and heart,<br><strong>Alec</strong></p>`,
      { footerNote, unsubUrl, postal },
    );
    return { subject, text, html };
  }

  if (step === "plan_canceled_thanks") {
    const subject = "Thank you for backing the crew";
    const text = [
      `Hi ${name},`,
      "",
      "I saw that your monthly gift to the Hustle & Heart Fund ended, and I wanted to send a plain thank you for every month you backed Chicago Pickleball: Wheelie Big Dills.",
      "",
      "Nothing to ask for. You helped keep athletes on court, and you are always welcome to follow the crew whenever you want at https://adapttolife.org/pickleball.",
      "",
      "With hustle and heart,",
      "Alec",
      houseSignoff(),
      "",
      `${footerNote} Unsubscribe: ${unsubUrl}`,
      postal,
    ]
      .filter(Boolean)
      .join("\n");
    const html = donorEmailShell(
      `<p style="margin:0 0 14px">Hi ${esc(name)},</p>` +
        `<p style="margin:0 0 14px">I saw that your monthly gift to the Hustle &amp; Heart Fund ended, and I wanted to send a plain thank you for every month you backed Chicago Pickleball: Wheelie Big Dills.</p>` +
        `<p style="margin:0 0 14px">Nothing to ask for. You helped keep athletes on court, and you are always welcome to follow along at <a href="https://adapttolife.org/pickleball" style="color:#b9391e;text-decoration:underline">adapttolife.org/pickleball</a>.</p>` +
        `<p style="margin:16px 0 0">With hustle and heart,<br><strong>Alec</strong></p>`,
      { footerNote, unsubUrl, postal },
    );
    return { subject, text, html };
  }

  return null;
}

export async function runDonorPlanTouches(env, opts = {}) {
  const out = { ok: true, scanned: 0, sent: 0, skipped: 0, failed: 0 };
  if (!env?.WAIVERS_DB) return { ...out, ok: false, error: "no WAIVERS_DB" };
  if (!mailConfigured(env)) return { ...out, ok: false, error: "mail not configured" };

  const nowDate = opts.now || new Date();
  const now = nowDate.toISOString();
  const staleBefore = new Date(Date.parse(now) - 15 * 60 * 1000).toISOString();
  let rows = [];
  try {
    const res = await env.WAIVERS_DB.prepare(
      `SELECT t.plan_id, t.step, t.email, t.attempt_count, t.first_attempted_at,
              p.first_name, p.amount, p.status AS plan_status, p.last_failed_at
         FROM donor_plan_touches t
         JOIN donor_plans p ON p.plan_id = t.plan_id
        WHERE t.attempt_count < ?
          AND t.due_at <= ?
          AND (t.status = 'pending'
            OR (t.status = 'sending' AND t.attempted_at < ?)
            OR (t.status = 'retry' AND t.next_attempt_at <= ?))
        ORDER BY t.due_at ASC
        LIMIT 25`,
    )
      .bind(MAX_FOLLOWUP_ATTEMPTS, now, staleBefore, now)
      .all();
    rows = res?.results || [];
  } catch (err) {
    return { ...out, ok: false, error: String(err?.message || err) };
  }

  for (const row of rows) {
    out.scanned++;
    const lease = crypto.randomUUID();
    const claim = await env.WAIVERS_DB.prepare(
      `UPDATE donor_plan_touches
          SET status = 'sending', attempted_at = ?, updated_at = ?, lease_token = ?,
              attempt_count = attempt_count + 1,
              first_attempted_at = COALESCE(first_attempted_at, ?)
        WHERE plan_id = ? AND step = ? AND attempt_count < ?
          AND (status = 'pending'
            OR (status = 'sending' AND attempted_at < ?)
            OR (status = 'retry' AND next_attempt_at <= ?))`,
    )
      .bind(
        now,
        now,
        lease,
        now,
        row.plan_id,
        row.step,
        MAX_FOLLOWUP_ATTEMPTS,
        staleBefore,
        now,
      )
      .run();
    if (!claim?.meta?.changes) continue;

    const mark = async (status, lastError = null, nextAt = null) =>
      env.WAIVERS_DB.prepare(
        `UPDATE donor_plan_touches
            SET status = ?, sent_at = CASE WHEN ? = 'sent' THEN ? ELSE sent_at END,
                next_attempt_at = ?, last_error = ?, lease_token = NULL, updated_at = ?
          WHERE plan_id = ? AND step = ? AND lease_token = ?`,
      )
        .bind(status, status, now, nextAt, lastError, now, row.plan_id, row.step, lease)
        .run();

    try {
      if (row.step !== "plan_canceled_thanks" && row.plan_status !== "active") {
        await mark("skipped", `plan status is ${row.plan_status}`);
        out.skipped++;
        continue;
      }
      // Never send an upgrade ask within 30 days of a failed billing attempt.
      if (row.step === "month6_stepup" && row.last_failed_at) {
        const failedMs = Date.parse(row.last_failed_at);
        if (Number.isFinite(failedMs) && Date.parse(now) - failedMs < 30 * DAY_MS) {
          await mark("skipped", "recent plan payment failure within 30 days");
          out.skipped++;
          continue;
        }
      }

      const firstAt = row.first_attempted_at || now;
      const refusal = windowRefusal(firstAt);
      if (refusal) {
        await mark("failed", refusal);
        out.failed++;
        continue;
      }

      const brand = brandFor("atl");
      const status = await brandStatus(env, row.email, "atl");
      if (status !== "opted_in") {
        await mark("skipped", `brand topic is ${status}`);
        out.skipped++;
        continue;
      }

      const unsub = await unsubscribeUrl(env, row.email, brand.key);
      const rendered = renderPlanTouchEmail(
        row.step,
        { firstName: row.first_name, amount: row.amount },
        { unsubUrl: unsub, postal: brand.postal },
      );
      if (!rendered) {
        await mark("skipped", "no email defined for amount/step");
        out.skipped++;
        continue;
      }

      const sent = await sendMail(
        { ...env, MAIL_TRANSPORT: "resend" },
        {
          from: env.NEWSLETTER_FROM || ALEC_DONOR_FROM,
          to: row.email,
          replyTo: HOUSE_INBOX,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          headers: {
            "List-Unsubscribe": `<${unsub}>, <mailto:${brand.inbox}?subject=Unsubscribe>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
          idempotencyKey: `donor-plan-${row.step}-${row.plan_id}`,
          tags: { brand: HOUSE_BRAND, kind: `donor-${row.step.replace(/_/g, "-")}` },
        },
      );
      if (sent?.dropped) {
        await mark("skipped", "dropped outside production");
        out.skipped++;
      } else {
        await mark("sent");
        out.sent++;
      }
    } catch (err) {
      const attempt = (Number(row.attempt_count) || 0) + 1;
      const firstAt = row.first_attempted_at || now;
      const retryAt =
        err?.retryable === true && attempt < MAX_FOLLOWUP_ATTEMPTS
          ? nextAttemptAt(firstAt, attempt)
          : null;
      await mark(
        retryAt ? "retry" : "failed",
        String(err?.message || err).slice(0, 400),
        retryAt,
      );
      if (!retryAt) {
        out.failed++;
        await recordTransactionalFailure(env, `donor-${row.step}`, row.email, err);
      }
    }
  }
  return out;
}
