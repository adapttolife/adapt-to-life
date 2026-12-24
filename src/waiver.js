import { mailConfigured } from "./mail-transport.js";
// Waiver / release e-signature: Cloudflare-native.
// Same shape as the other /api handlers: honeypot -> Turnstile -> validate -> act.
// "Act" = render a clean, branded signed PDF (document + signature certificate) with
// pdf-lib, hash it for tamper-evidence, capture the audit row AND the PDF bytes in
// D1 before answering, archive to the Shared Drive, and return an unguessable
// download link. No external server, no SMTP.

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  cfSend,
  HOUSE_BRAND,
  HOUSE_FROM,
  HOUSE_INBOX,
  houseShell,
  recordTransactionalFailure,
} from "./email.js";
import { verifyTurnstile } from "./turnstile.js";
import { getGoogleAccessToken } from "./google.js";
import { recordIntake } from "./intake.js";
import { withD1Retry } from "./d1_retry.js";
import {
  RETRY_WINDOW_MS,
  retryDelayMs,
  windowRefusal,
  nextAttemptAt,
} from "./mail-window.js";

// ---------------------------------------------------------------------------
// Document model: SINGLE SOURCE OF TRUTH for both the on-screen text and the
// generated PDF (the page fetches it from /api/waiver/doc, the PDF renders from
// the same object). Editing the wording here changes both, and bumping VERSION
// records exactly which text each signer agreed to (also changes doc_sha256).
// ---------------------------------------------------------------------------
const VERSION = "media-release-2026-11-05-v4";

// ONE universal release for the whole organization. Adapt To Life NFP is the legal
// entity; Adaptive Sports Near Me and everything else sit underneath it, so a single
// signed release covers all current and future projects.
// v4 (Nov 2026, Alec: "less is more, keep it simple"): plain language, eight short
// sections. It keeps written consent (the right-of-publicity defense), disability
// identification, guardian authority for minors, ESIGN/UETA consent, a release of
// claims, Illinois law with a savings clause, and a way to stop future use. It no
// longer says Adapt To Life runs "programs and activities" (funder, not operator).
// NOT legal advice. Bumping VERSION re-stamps every PDF and changes doc_sha256.
const DOC = {
  org: "Adapt To Life NFP",
  domains: "adapttolife.org  ·  adaptivesportsnearme.com",
  title: "Photo and Video Release",
  version: VERSION,
  intro:
    "This lets Adapt To Life share photos and videos of you, or your child, to tell the story of adaptive sports. Please read it before you sign.",
  sections: [
    {
      h: "What you are agreeing to",
      p: [
        "You give Adapt To Life NFP, an Illinois 501(c)(3) nonprofit (EIN 41-3213344), permission to photograph, film and record the participant, and to use those photos, videos and recordings, with the participant's name and voice, on its websites, social media, print, email and fundraising. This includes Adaptive Sports Near Me and anyone Adapt To Life authorizes, such as volunteers, partners and sponsors.",
      ],
    },
    {
      h: "No payment",
      p: [
        "You will not be paid for this release or for any use of the photos and videos. Adapt To Life owns them and does not have to use them.",
      ],
    },
    {
      h: "Adaptive sports",
      p: [
        "The photos and videos may show the participant as a person with a disability or as an adaptive athlete, and you are OK with that.",
      ],
    },
    {
      h: "No claims",
      p: [
        "You will not bring a claim against Adapt To Life, its volunteers, or anyone it authorizes over the use of these photos and videos, including claims about privacy, publicity, or how they are edited.",
      ],
    },
    {
      h: "Signing for a child",
      p: [
        "If the participant is under 18, you confirm you are their parent or legal guardian and can sign for them.",
      ],
    },
    {
      h: "Changing your mind",
      p: [
        "You can ask us to stop using the participant's image in anything new by emailing hello@adapttolife.org. Anything already shared may keep circulating.",
      ],
    },
    {
      h: "Signing electronically",
      p: [
        "You agree to sign electronically, and your electronic signature counts the same as a handwritten one. We keep a copy, and you can ask for one at hello@adapttolife.org.",
      ],
    },
    {
      h: "The fine print",
      p: [
        "Illinois law applies. If any part cannot be enforced, the rest still applies. This release binds you, the participant, and your heirs.",
      ],
    },
  ],
};
// One universal document; `org` only records which site the signer came from.
const DOCS = { atl: DOC, asnm: DOC };

function canonicalText(doc) {
  let s = `${doc.org}\n${doc.title}\nversion:${doc.version}\n\n${doc.intro}\n`;
  for (const sec of doc.sections) {
    s += `\n## ${sec.h}\n`;
    for (const p of sec.p || []) s += p + "\n";
    for (const li of sec.ul || []) s += "- " + li + "\n";
  }
  return s;
}

// GET /api/waiver/doc?org=atl returns the document text, so the page renders the exact
// wording that gets signed (one source of truth).
export function handleWaiverDoc(request, env) {
  const org = new URL(request.url).searchParams.get("org") === "asnm" ? "asnm" : "atl";
  const doc = DOCS[org];
  return json({
    ok: true,
    org,
    doc: {
      org: doc.org,
      domains: doc.domains,
      title: doc.title,
      version: doc.version,
      intro: doc.intro,
      sections: doc.sections,
    },
  });
}

export async function handleWaiver(request, env) {
  let data;
  try {
    const ct = request.headers.get("content-type") || "";
    data = ct.includes("application/json")
      ? await request.json()
      : Object.fromEntries(await request.formData());
  } catch {
    return json({ ok: false, error: "Could not read your submission." }, 400);
  }

  if (str(data.company)) return json({ ok: true }); // honeypot

  if (
    !(await verifyTurnstile(
      env,
      str(data.cf_token),
      request.headers.get("CF-Connecting-IP"),
    ))
  ) {
    return json(
      {
        ok: false,
        error: "Verification failed. Please reload the page and try again.",
      },
      403,
    );
  }

  const org = str(data.org) === "asnm" ? "asnm" : "atl";
  const doc = DOCS[org];
  const isMinor = str(data.signer_kind) === "guardian";
  const name = str(data.name); // adult participant, or guardian's name
  const email = str(data.em);
  const minorName = str(data.minor_name);
  const relationship = str(data.relationship);
  const program = str(data.program, 200);
  const signatureDataUrl = str(data.signature, 2_000_000);
  const signatureType = str(data.signature_type) === "typed" ? "typed" : "drawn";
  const agreed =
    data.agree === true || str(data.agree) === "on" || str(data.agree) === "true";

  if (!name)
    return json(
      {
        ok: false,
        error: isMinor
          ? "Please enter the parent or guardian's full name."
          : "Please type your full name.",
      },
      422,
    );
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return json({ ok: false, error: "A valid email is required." }, 422);
  if (isMinor && !minorName)
    return json(
      { ok: false, error: "Please enter the minor participant's name." },
      422,
    );
  if (isMinor && !relationship)
    return json(
      { ok: false, error: "Please enter your relationship to the minor." },
      422,
    );
  if (!agreed)
    return json(
      { ok: false, error: "Please check the box to agree to the release." },
      422,
    );
  if (!signatureDataUrl.startsWith("data:image/png;base64,"))
    return json({ ok: false, error: "Please add your signature." }, 422);

  let sigBytes;
  try {
    sigBytes = dataUrlToBytes(signatureDataUrl);
  } catch {
    return json({ ok: false, error: "Signature image could not be read. Please sign again." }, 422);
  }
  const pngDims = parsePngDimensions(sigBytes);
  if (!pngDims) {
    return json({ ok: false, error: "Signature image is invalid or too large. Please clear and sign again." }, 422);
  }

  const id = crypto.randomUUID();
  const signedAt = new Date().toISOString();
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const ua = (request.headers.get("User-Agent") || "").slice(0, 300);
  const cf = request.cf || {};
  const geo = {
    country: cf.country || "",
    region: cf.region || "",
    city: cf.city || "",
  };
  const docSha = await sha256Hex(new TextEncoder().encode(canonicalText(doc)));

  let pdfBytes;
  try {
    pdfBytes = await buildPdf({
      doc,
      isMinor,
      name,
      email,
      minorName,
      relationship,
      program,
      signedAt,
      id,
      ip,
      ua,
      geo,
      signatureDataUrl,
      sigBytes,
      signatureType,
      docSha,
    });
  } catch (err) {
    if (err && err.code === "INVALID_SIG_PNG") {
      return json(
        { ok: false, error: "Signature image could not be embedded. Please clear and sign again." },
        422,
      );
    }
    console.error("waiver pdf build failed:", err);
    return json(
      { ok: false, error: "Could not generate your document. Please try again." },
      500,
    );
  }

  const pdfSha = await sha256Hex(pdfBytes);
  if (pdfBytes.byteLength > MAX_STORED_PDF_BYTES) {
    // D1 caps a row at 2 MB. Refusing here is honest; accepting a release we
    // cannot keep is not. A canvas signature is tens of kilobytes, so only a
    // pathological signature image reaches this.
    return json(
      {
        ok: false,
        error:
          "Your signature image is too large. Please clear it, sign again, and resubmit.",
      },
      413,
    );
  }

  // Capture first. The audit row and the signed PDF bytes commit together in
  // one D1 batch BEFORE anything else happens. Only this write decides whether
  // the signer hears "done": Drive, email and the intake record are follow-up
  // work that may fail and be retried, but the release itself already exists.
  // The row starts as 'uploading' (this request is attempt 1) so the cron does
  // not race the in-flight upload below.
  try {
    await env.WAIVERS_DB.batch([
      env.WAIVERS_DB.prepare(
        `INSERT INTO waivers
         (id, org, waiver_version, signer_name, signer_email, signed_at, signature_type, signer_kind, minor_name, relationship, program, consent, ip, user_agent, country, region, city, doc_sha256, pdf_sha256, drive_file_id, drive_link, drive_status, drive_attempts, drive_last_attempt_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'uploading',1,?)`,
      ).bind(
        id,
        org,
        doc.version,
        name,
        email,
        signedAt,
        signatureType,
        isMinor ? "guardian" : "adult",
        minorName,
        relationship,
        program,
        1,
        ip,
        ua,
        geo.country,
        geo.region,
        geo.city,
        docSha,
        pdfSha,
        "",
        "",
        signedAt,
      ),
      env.WAIVERS_DB.prepare(
        "INSERT INTO waiver_documents (waiver_id, pdf, pdf_sha256, byte_length, created_at) VALUES (?,?,?,?,?)",
      ).bind(id, toArrayBuffer(pdfBytes), pdfSha, pdfBytes.byteLength, signedAt),
      // The signer's email is owed from the same moment the release exists.
      queueWaiverEmail(env.WAIVERS_DB, id, env, signedAt),
    ]);
  } catch (err) {
    console.error("waiver D1 capture failed:", err);
    return json(
      {
        ok: false,
        error:
          "We could not save your signed release, so nothing was recorded. Please try again in a moment.",
      },
      503,
    );
  }

  // Drive is the archive, not the capture. A failure here leaves the row
  // 'pending' with the bytes in waiver_documents; runDriveBacklog retries it.
  await attemptDriveArchive(env, {
    id,
    pdfBytes,
    org,
    email,
    docVersion: doc.version,
    attempts: 1,
    lookupFirst: false,
  });

  // The compliance record is D1 (audit row + signed bytes, above) + the Google
  // Shared Drive archive. There is deliberately no fourth mirror: a signed release is a record to retrieve,
  // not a task to work, so it does not belong in ClickUp either.

  // Email a copy of the signed PDF to the signer (and the org), from
  // hello@mail.adapttolife.org. The first attempt runs now; the outbox
  // (waiver_emails, sweepWaiverEmails on the cron) owns every retry. Never
  // blocks the signer: processWaiverEmail writes its outcome and never throws.
  await processWaiverEmail(env, id);

  // Recorded in the shared intake table so a signed release appears alongside
  // every other submission, and stamped as already notified: the receipt above
  // BCCs hello@adapttolife.org, so a second email would say the same thing
  // twice. Identity and a pointer only — the release itself is the compliance
  // record and lives in D1 and the Shared Drive, not in a CRM tab.
  try {
    await recordIntake(env, {
      site: "adapttolife.org",
      kind: "waiver",
      name,
      email,
      summary: `Signed release: ${name || email}`,
      source: `${org} ${doc?.title || "release"}`.trim(),
      payload: {
        Organisation: org,
        Document: doc?.title || "",
        Verify: `/api/waiver/${id}/verify`,
      },
      alreadyNotified: true,
    });
  } catch (err) {
    console.error("waiver intake record failed (release itself already stored):", err);
  }

  return json({
    ok: true,
    id,
    pdf_sha256: pdfSha,
    download: `/api/waiver/${id}`,
    verify: `/api/waiver/${id}/verify`,
  });
}

export async function fetchWaiverPdfBytes(env, id) {
  if (!isUuid(id)) return { bytes: null, status: 404 };
  const row = await env.WAIVERS_DB.prepare("SELECT drive_file_id FROM waivers WHERE id = ?")
    .bind(id)
    .first();
  if (!row) return { bytes: null, status: 404 };
  let bytes = await storedPdf(env, id);
  if (!bytes && row.drive_file_id) {
    try {
      bytes = await fetchDrivePdf(env, row.drive_file_id);
    } catch (err) {
      console.error("waiver drive download failed:", id, err);
      if (err && err.status !== 404) return { bytes: null, status: 503 };
    }
  }
  if (!bytes) return { bytes: null, status: 404 };
  return { bytes, status: 200 };
}

export async function handleWaiverDownload(request, env, id) {
  if (!isUuid(id)) return new Response("Not found", { status: 404 });
  let row;
  try {
    row = await env.WAIVERS_DB.prepare("SELECT drive_file_id FROM waivers WHERE id = ?")
      .bind(id)
      .first();
  } catch (err) {
    console.error("waiver lookup failed:", err);
    return new Response("Error", { status: 500 });
  }
  if (!row) return new Response("Not found", { status: 404 });
  // Serve the PDF bytes directly: from D1 while retained (30 days), then
  // streamed from Google Drive via the Worker's credentials. Never 302 to a
  // private drive.google.com URL — signers cannot open it and browsers block
  // framing drive.google.com inside #waiverFrame.
  let bytes = await storedPdf(env, id);
  if (!bytes && row.drive_file_id) {
    try {
      bytes = await fetchDrivePdf(env, row.drive_file_id);
    } catch (err) {
      console.error("waiver drive download failed:", id, err);
      if (err && err.status !== 404) {
        return new Response("Temporarily unavailable", { status: 503 });
      }
    }
  }
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="release-${id.slice(0, 8)}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export async function handleWaiverVerify(request, env, id) {
  if (!isUuid(id)) return json({ ok: false, error: "Not found" }, 404);
  let row;
  try {
    row = await env.WAIVERS_DB.prepare(
      "SELECT signer_name, signer_email, signed_at, waiver_version, pdf_sha256, doc_sha256, drive_file_id, country, region, city FROM waivers WHERE id = ?",
    )
      .bind(id)
      .first();
  } catch {
    return json({ ok: false, error: "Lookup failed" }, 500);
  }
  if (!row) return json({ ok: false, error: "No such document" }, 404);
  let bytes = null;
  if (row.drive_file_id) {
    try {
      bytes = await fetchDrivePdf(env, row.drive_file_id);
    } catch (err) {
      console.error("waiver drive fetch failed:", err);
    }
  }
  if (!bytes) bytes = await storedPdf(env, id);
  if (!bytes) return json({ ok: false, error: "Document file missing" }, 404);
  const current = await sha256Hex(bytes);
  return json({
    ok: true,
    document_id: id,
    intact: current === row.pdf_sha256,
    signer: { name: row.signer_name, email: row.signer_email },
    signed_at: row.signed_at,
    waiver_version: row.waiver_version,
    location: [row.city, row.region, row.country].filter(Boolean).join(", "),
    recorded_sha256: row.pdf_sha256,
    current_sha256: current,
    document_text_sha256: row.doc_sha256,
  });
}

async function storedPdf(env, id) {
  try {
    const doc = await env.WAIVERS_DB.prepare(
      "SELECT pdf FROM waiver_documents WHERE waiver_id = ?",
    )
      .bind(id)
      .first();
    return doc && doc.pdf ? blobBytes(doc.pdf) : null;
  } catch (err) {
    console.error("waiver stored copy lookup failed:", err);
    return null;
  }
}

// The outbox's read of the stored PDF. Unlike storedPdf (whose callers fall back
// to Drive), a D1 error here throws, so a passing hiccup is retried instead of
// being taken for "no PDF" and frozen into the email for good.
async function outboxPdf(env, id) {
  const doc = await env.WAIVERS_DB.prepare(
    "SELECT pdf FROM waiver_documents WHERE waiver_id = ?",
  )
    .bind(id)
    .first();
  return doc && doc.pdf ? blobBytes(doc.pdf) : null;
}

// ---------------------------------------------------------------------------
// PDF — a clean, branded signed record (not a fillable paper form).
// Page 1+: header band, the release text, the signature block.
// Final page: a Signature Certificate (audit trail).
// ---------------------------------------------------------------------------
async function buildPdf(d) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.05, 0.05, 0.06);
  const orange = rgb(0.909, 0.341, 0.164);
  const grey = rgb(0.42, 0.42, 0.45);
  const M = 56,
    W = 612 - M * 2;

  const cur = { page: pdf.addPage([612, 792]), y: 0 };
  const top = () => {
    cur.y = 792 - M;
  };
  const np = () => {
    cur.page = pdf.addPage([612, 792]);
    top();
  };
  top();
  const need = (h) => {
    if (cur.y - h < M + 36) np();
  };
  const para = (
    s,
    { size = 10, f = font, color = ink, gap = 7, x = M, lead = 4 } = {},
  ) => {
    for (const l of wrap(s, f, size, W - (x - M))) {
      need(size + lead);
      cur.page.drawText(l, { x, y: cur.y, size, font: f, color });
      cur.y -= size + lead;
    }
    cur.y -= gap;
  };

  // Header
  cur.page.drawText(d.doc.org.toUpperCase(), {
    x: M,
    y: cur.y,
    size: 15,
    font: bold,
    color: orange,
  });
  cur.y -= 15;
  cur.page.drawText(d.doc.domains, { x: M, y: cur.y, size: 8.5, font, color: grey });
  cur.y -= 22;
  cur.page.drawText(d.doc.title, { x: M, y: cur.y, size: 19, font: bold, color: ink });
  cur.y -= 12;
  cur.page.drawLine({
    start: { x: M, y: cur.y },
    end: { x: 612 - M, y: cur.y },
    thickness: 1.5,
    color: orange,
  });
  cur.y -= 18;

  para(d.doc.intro, { size: 10, color: rgb(0.25, 0.25, 0.28), gap: 12 });

  for (const sec of d.doc.sections) {
    need(26);
    para(sec.h, { size: 12, f: bold, gap: 5 });
    for (const p of sec.p || []) para(p, { size: 10, gap: 6 });
    for (const li of sec.ul || []) {
      need(14);
      cur.page.drawText("•", { x: M + 4, y: cur.y, size: 10, font, color: orange });
      const before = cur.y;
      para(li, { size: 10, x: M + 18, gap: 2 });
      if (cur.y === before) cur.y -= 14;
    }
    cur.y -= 4;
  }

  // Signature block (kept together)
  need(170);
  cur.y -= 6;
  cur.page.drawLine({
    start: { x: M, y: cur.y },
    end: { x: 612 - M, y: cur.y },
    thickness: 1.5,
    color: orange,
  });
  cur.y -= 18;
  para("Signature", { size: 12, f: bold, gap: 8 });
  let png;
  try {
    png = await pdf.embedPng(d.sigBytes || dataUrlToBytes(d.signatureDataUrl));
  } catch (err) {
    const bad = new Error("Invalid signature PNG");
    bad.code = "INVALID_SIG_PNG";
    throw bad;
  }
  const sw = 230,
    raw = (png.height / png.width) * sw,
    sh = Math.min(raw, 70);
  cur.page.drawImage(png, {
    x: M,
    y: cur.y - sh,
    width: sw * (sh / raw),
    height: sh,
  });
  cur.y -= sh + 6;
  cur.page.drawLine({
    start: { x: M, y: cur.y },
    end: { x: M + 260, y: cur.y },
    thickness: 0.5,
    color: grey,
  });
  cur.y -= 14;

  const centralTime = formatCentral(d.signedAt);
  if (d.isMinor) {
    para(`Participant (minor): ${d.minorName}`, { size: 10.5, gap: 2 });
    para(`Signed by parent / legal guardian: ${d.name} (${d.relationship})`, {
      size: 10.5,
      gap: 2,
    });
  } else {
    para(`Participant: ${d.name}`, { size: 10.5, gap: 2 });
    para(`Signed by: ${d.name}`, { size: 10.5, gap: 2 });
  }
  para(`Email: ${d.email}`, { size: 10.5, gap: 2 });
  if (d.program) para(`Event: ${d.program}`, { size: 10.5, gap: 2 });
  para(`Date: ${centralTime} (${new Date(d.signedAt).toUTCString()})`, { size: 10.5, gap: 0 });

  // Certificate page
  np();
  para("Signature Certificate & Audit Trail", { size: 15, f: bold, color: orange, gap: 8 });
  para(`${d.doc.org}: ${d.doc.title}`, { size: 10.5, f: bold, gap: 12 });
  const row = (label, value) => {
    need(16);
    const y0 = cur.y;
    cur.page.drawText(label, { x: M, y: y0, size: 9, font: bold, color: grey });
    for (const l of wrap(value, font, 10, W - 150)) {
      cur.page.drawText(l, { x: M + 150, y: cur.y, size: 10, font, color: ink });
      cur.y -= 14;
    }
    cur.y -= 4;
  };
  row("Document ID", d.id);
  row("Release version", d.doc.version);
  row("Legal framework", "Federal ESIGN Act (15 U.S.C. 7001) and Illinois UETA (815 ILCS 333)");
  row("Signer", `${d.name} <${d.email}>`);
  if (d.isMinor) {
    row("On behalf of (minor)", d.minorName);
    row("Relationship", d.relationship);
  }
  if (d.program) row("Event", d.program);
  row("Signature method", d.signatureType === "typed" ? "Typed electronic signature" : "Hand-drawn electronic signature");
  row("Signed at (Central)", centralTime);
  row("Signed at (UTC)", d.signedAt);
  row("Consent", "Affirmatively agreed; consented to electronic records and signature");
  row("Bot check", "Cloudflare Turnstile passed");
  row("IP address", d.ip || "n/a");
  row(
    "Location",
    [d.geo.city, d.geo.region, d.geo.country].filter(Boolean).join(", ") || "n/a",
  );
  row("Device", d.ua || "n/a");
  row("Document fingerprint", `SHA-256 ${d.docSha}`);
  row("Public verification", "https://adapttolife.org/gov/verify");
  cur.y -= 8;
  para(
    "This certificate records the electronic signing of the document above under the Federal ESIGN Act and Illinois UETA. The release text presented at signing is identified by the fingerprint shown. Drop this PDF at https://adapttolife.org/gov/verify to verify its SHA-256 integrity against Adapt To Life NFP's permanent ledger.",
    { size: 8.5, color: grey, gap: 4 },
  );

  // Footer + page numbers on every page
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawLine({
      start: { x: M, y: 44 },
      end: { x: 612 - M, y: 44 },
      thickness: 0.5,
      color: rgb(0.85, 0.85, 0.87),
    });
    p.drawText("Adapt To Life NFP  ·  501(c)(3) nonprofit  ·  EIN 41-3213344", {
      x: M,
      y: 32,
      size: 8,
      font,
      color: grey,
    });
    const pn = `Page ${i + 1} of ${pages.length}`;
    p.drawText(pn, {
      x: 612 - M - font.widthOfTextAtSize(pn, 8),
      y: 32,
      size: 8,
      font,
      color: grey,
    });
  });

  return await pdf.save();
}

// ---------------------------------------------------------------------------
// The signed-waiver email: an outbox, like the form receipts (docs/EMAIL.md,
// "How a site sends"). It used to be sent once from the signing request, so a
// passing failure lost it for good.
//
// - The row in waiver_emails is written in the same D1 batch as the release, so
//   a captured release always owes its email.
// - The message is rendered once and stored in `rendered` (without the PDF:
//   D1 rows top out at 2 MB). Every attempt sends exactly that, with the PDF read
//   back from waiver_documents, under the same Idempotency-Key, so Resend
//   collapses a retry after a lost response instead of mailing the signer twice.
// - A retryable failure (429, 5xx, timeout) goes back to pending with backoff
//   for up to 23 hours from the first attempt, then to review. Anything else
//   goes to review. A person hears about it (send_failures) on the first failed
//   send and when it stops.
// - Each Worker sends only its own rows (`env`); staging and production share
//   this database.
// - The 30 day purge of waiver_documents skips a release whose email is not done.
// ---------------------------------------------------------------------------
const ownEnv = (env) => env.ENV_NAME || "production";
const nowIso = () => new Date().toISOString();
const WAIVER_PDF_NAME = "adapt-to-life-release.pdf";
// Failures before any send retry with backoff (about a day), then go to review.
const MAX_WAIVER_PRESEND_ATTEMPTS = 10;

// The email for one signed release, exactly as it will go out on every attempt,
// minus the PDF bytes. `hasPdf` decides the copy line and the attachment.
export function renderWaiverEmail({ id, to, name, doc, isMinor, minorName, hasPdf }) {
  const copyLine = hasPdf
    ? "is attached as a signed PDF for your records."
    : "is signed and on file. Reply to this email and we will send you a copy.";
  const who = isMinor ? `${minorName} (signed by ${name})` : name;
  const subject = `Your signed ${doc.org} release`;
  const text =
    `Hi ${name},\n\n` +
    `Thank you. Your ${doc.title} with ${doc.org} ${copyLine}\n\n` +
    `Participant: ${who}\n\n` +
    `If you ever want to withdraw permission for future use, just reply to this email or write to hello@adapttolife.org.\n\n` +
    `Adapt To Life\n501(c)(3) nonprofit, EIN 41-3213344`;
  // Same house shell as the contact and grant-application receipts.
  const html = houseShell(
    `<p>Hi ${esc(name)},</p>` +
      `<p>Thank you. Your <strong>${esc(doc.title)}</strong> with ${esc(doc.org)} ${esc(copyLine)}</p>` +
      `<p style="color:#3f3d38"><strong>Participant:</strong> ${esc(who)}</p>` +
      `<p>If you ever want to withdraw permission for future use, just reply to this email or write to <a href="mailto:hello@adapttolife.org" style="color:#c2410c">hello@adapttolife.org</a>.</p>`,
  );
  return {
    from: HOUSE_FROM,
    to,
    bcc: HOUSE_INBOX,
    replyTo: HOUSE_INBOX,
    idempotencyKey: `waiver-${id}`,
    tags: { brand: HOUSE_BRAND, kind: "waiver" },
    subject,
    text,
    html,
    // Bytes are added at send time from waiver_documents.
    pdf: hasPdf ? { filename: WAIVER_PDF_NAME, type: "application/pdf" } : null,
  };
}

// The queue row, for the capture batch in handleWaiver.
export function queueWaiverEmail(db, id, env, at) {
  return db
    .prepare(
      "INSERT OR IGNORE INTO waiver_emails (waiver_id, env, created_at) VALUES (?,?,?)",
    )
    .bind(id, ownEnv(env), at);
}

async function finishWaiverEmail(db, id, state, receipt, error, next = null) {
  await db
    .prepare(
      "UPDATE waiver_emails SET state=?, completed_at=?, receipt=?, error=?, next_attempt_at=? WHERE waiver_id=? AND state='running'",
    )
    .bind(
      state,
      state === "done" ? nowIso() : null,
      receipt || null,
      error ? String(error).slice(0, 400) : null,
      next,
      id,
    )
    .run();
}

// The message and the start of its retry window, written together before the
// first call to the provider and never changed after.
async function frozenWaiverEmail(env, db, id, claim) {
  if (claim.rendered && claim.first_attempted_at)
    return {
      msg: JSON.parse(claim.rendered),
      firstAttemptedAt: claim.first_attempted_at,
      first: false,
    };
  const w = await db
    .prepare(
      "SELECT id, org, signer_name, signer_email, signer_kind, minor_name FROM waivers WHERE id = ?",
    )
    .bind(id)
    .first();
  if (!w) throw new Error("Waiver row missing");
  const bytes = await outboxPdf(env, id);
  const hasPdf = !!bytes?.byteLength;
  if (!hasPdf)
    await recordTransactionalFailure(
      env,
      "receipt:waiver",
      w.signer_email,
      "sent without the signed PDF: no PDF bytes",
    );
  const msg = renderWaiverEmail({
    id,
    to: w.signer_email,
    name: w.signer_name,
    doc: DOCS[w.org] || DOC,
    isMinor: w.signer_kind === "guardian",
    minorName: w.minor_name,
    hasPdf,
  });
  await db
    .prepare(
      "UPDATE waiver_emails SET rendered=COALESCE(rendered,?), first_attempted_at=COALESCE(first_attempted_at,?) WHERE waiver_id=?",
    )
    .bind(JSON.stringify(msg), nowIso(), id)
    .run();
  const saved = await db
    .prepare("SELECT rendered, first_attempted_at FROM waiver_emails WHERE waiver_id=?")
    .bind(id)
    .first();
  if (!saved?.rendered || !saved.first_attempted_at)
    throw new Error("Rendered waiver email was not stored");
  return {
    msg: JSON.parse(saved.rendered),
    firstAttemptedAt: saved.first_attempted_at,
    first: true,
    bytes,
  };
}

// One attempt at one release's email, if it is due and this Worker owns it.
// Never throws: the outcome is written to the row.
export async function processWaiverEmail(env, id) {
  const db = env.WAIVERS_DB;
  const at = nowIso();
  let claim;
  try {
    claim = await db
      .prepare(
        "UPDATE waiver_emails SET state='running', attempts=attempts+1, started_at=?, error=NULL WHERE waiver_id=? AND state='pending' AND env=? AND (next_attempt_at IS NULL OR next_attempt_at<=?) RETURNING attempts, first_attempted_at, rendered",
      )
      .bind(at, id, ownEnv(env), at)
      .first();
  } catch (err) {
    console.error("waiver email claim failed:", err?.message || err);
    return { state: "error" };
  }
  if (!claim) return { state: "skipped" };
  let msg;
  let firstAttemptedAt;
  let firstExternal = false;
  let externalStarted = false;
  let windowClosed = false;
  try {
    if (!mailConfigured(env)) throw new Error("Waiver mail transport not configured");
    let first;
    let bytes;
    ({ msg, firstAttemptedAt, first, bytes } = await frozenWaiverEmail(
      env,
      db,
      id,
      claim,
    ));
    // Past 23 hours the same key is a new send to Resend: never send.
    const refusal = windowRefusal(firstAttemptedAt);
    if (refusal) {
      windowClosed = true;
      throw new Error(refusal);
    }
    const { pdf, ...message } = msg;
    if (pdf) {
      // Read once per attempt (the first attempt already has them).
      if (!bytes) bytes = await outboxPdf(env, id);
      // The body must match the first attempt. Without the bytes it cannot.
      if (!bytes?.byteLength) {
        windowClosed = true;
        throw new Error("Signed PDF no longer stored; resend by hand");
      }
      message.attachments = [
        {
          filename: pdf.filename,
          content: toArrayBuffer(bytes),
          type: pdf.type,
          disposition: "attachment",
        },
      ];
    }
    firstExternal = first;
    externalStarted = true;
    const sent = await cfSend(env, message);
    if (sent?.dropped) {
      await finishWaiverEmail(
        db,
        id,
        "done",
        JSON.stringify({ dropped: true, reason: sent.reason }),
        `Not sent: dropped outside production (${sent.reason})`,
      );
      return { state: "done", dropped: true };
    }
    const messageId = sent?.messageId || sent?.id;
    if (typeof messageId !== "string" || !messageId.trim())
      throw new Error(
        "Email acceptance uncertain; review delivery ledger before retry",
      );
    await finishWaiverEmail(
      db,
      id,
      "done",
      JSON.stringify({
        messageId,
        status: "accepted",
        provider: sent.provider || "cloudflare",
      }),
      null,
    );
    return { state: "done" };
  } catch (err) {
    const error = String(err?.message || err).slice(0, 400);
    // After a send began, only an idempotent (Resend) retryable failure
    // retries, and only inside the window. Before any send (no mail transport, a
    // D1 hiccup) it tries again with backoff, up to a cap, so a stuck row neither
    // spins every sweep nor starves the rows behind it.
    let next = null;
    if (windowClosed) next = null;
    else if (externalStarted)
      next =
        err?.retryable === true && env.MAIL_TRANSPORT === "resend"
          ? nextAttemptAt(firstAttemptedAt, claim.attempts)
          : null;
    else if (claim.attempts < MAX_WAIVER_PRESEND_ATTEMPTS)
      next = new Date(Date.now() + retryDelayMs(claim.attempts)).toISOString();
    const pendingAgain = !!next;
    const state = pendingAgain ? "pending" : "review";
    try {
      await finishWaiverEmail(db, id, state, null, error, next);
    } catch (e) {
      console.error("waiver email state write failed:", e?.message || e);
    }
    console.error("waiver email failed:", error);
    // A person hears: when it stops, on the first failed send, and on the first
    // failure before any send (a missing mail setup is an outage too).
    if (
      state === "review" ||
      (externalStarted && firstExternal) ||
      (!externalStarted && claim.attempts === 1)
    )
      await recordTransactionalFailure(env, "receipt:waiver", msg?.to, err);
    return { state };
  }
}

// Cron: interrupted sends, then everything due. Same rules as sweepForms.
export async function sweepWaiverEmails(env, { retryOpts } = {}) {
  const db = env.WAIVERS_DB;
  if (!db) return { processed: 0 };
  const cut = new Date(Date.now() - 15 * 60e3).toISOString();
  const windowStart = new Date(Date.now() - RETRY_WINDOW_MS).toISOString();
  // Steady-state ticks have no stuck 'running' rows; check with a retryable read
  // before issuing the non-retryable UPDATE ... RETURNING.
  const hasStuck = await withD1Retry(
    () =>
      db
        .prepare(
          "SELECT 1 FROM waiver_emails WHERE state='running' AND started_at<? AND env=? LIMIT 1",
        )
        .bind(cut, ownEnv(env))
        .first(),
    retryOpts,
  );
  if (hasStuck) {
    // A send cut off mid flight is safe to repeat only on Resend, with its frozen
    // copy, inside the window (same key, same body). Anything else needs a person.
    const interrupted = await db
      .prepare(
        `UPDATE waiver_emails SET state=CASE
           WHEN rendered IS NULL THEN 'pending'
           WHEN ?=1 AND rendered IS NOT NULL AND first_attempted_at>? THEN 'pending'
           ELSE 'review' END,
         error='Interrupted delivery; inspect destination before retry'
         WHERE state='running' AND started_at<? AND env=?
         RETURNING waiver_id, state, rendered`,
      )
      .bind(env.MAIL_TRANSPORT === "resend" ? 1 : 0, windowStart, cut, ownEnv(env))
      .all();
    for (const r of interrupted.results || [])
      if (r.state === "review") {
        let to = "";
        try {
          to = JSON.parse(r.rendered)?.to || "";
        } catch {}
        await recordTransactionalFailure(
          env,
          "receipt:waiver interrupted",
          to,
          new Error(`Interrupted waiver email for ${r.waiver_id}; inspect before retry`),
        );
      }
  }
  const due = await withD1Retry(
    () =>
      db
        .prepare(
          "SELECT waiver_id FROM waiver_emails WHERE state='pending' AND env=? AND (next_attempt_at IS NULL OR next_attempt_at<=?) ORDER BY created_at LIMIT 10",
        )
        .bind(ownEnv(env), nowIso())
        .all(),
    retryOpts,
  );
  for (const r of due.results || []) await processWaiverEmail(env, r.waiver_id);
  return { processed: (due.results || []).length };
}

function esc(s) {
  return String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
}

// ---------------------------------------------------------------------------
// Google Drive archive. D1 captures every signed release (audit row + PDF bytes)
// at signing time; Drive is the long-term archive filed from that copy. The
// signing request makes attempt 1. Anything it could not file is retried here,
// on the 10-minute cron, from the D1 copy, up to MAX_DRIVE_ATTEMPTS, after
// which the row is 'failed' and stays visible until an operator resets it.
//
// drive_status: uploading (claimed) -> done | pending (retry owed) | failed
// (cap reached, bytes still held). 'unrecoverable' marks pre-migration rows
// that never reached Drive and have no stored bytes.
//
// Idempotent: every retry first looks for release-<id>.pdf in the folder, so a
// lost upload response or a failed D1 stamp can never file a second copy.
// Each row is claimed with a conditional UPDATE, so overlapping runs cannot
// both upload it. The D1 copy is deleted DOC_RETENTION_DAYS after Drive
// confirmed the file, keeping Drive the single long-term file store.
// ---------------------------------------------------------------------------
const MAX_DRIVE_ATTEMPTS = 20;
const STALE_CLAIM = "-15 minutes";
const DOC_RETENTION_DAYS = 30;
const MAX_STORED_PDF_BYTES = 1_900_000;
const RETRYABLE = `(drive_status = 'pending' OR (drive_status = 'uploading' AND (drive_last_attempt_at IS NULL OR julianday(drive_last_attempt_at) < julianday('now', '${STALE_CLAIM}'))))`;

export async function runDriveBacklog(env, { retryOpts } = {}) {
  if (!env.WAIVERS_DB) return { retried: 0 };
  if (!env.GOOGLE_SA_JSON || !env.WAIVERS_DRIVE_ID) {
    console.error("Drive backlog not configured");
    return { retried: 0 };
  }
  let rows;
  try {
    rows =
      (
        await withD1Retry(
          () =>
            env.WAIVERS_DB.prepare(
              `SELECT id, org, signer_email, waiver_version, pdf_sha256, drive_attempts FROM waivers WHERE ${RETRYABLE} ORDER BY signed_at ASC LIMIT 10`,
            ).all(),
          retryOpts,
        )
      ).results || [];
  } catch (err) {
    console.error("Drive backlog D1 query failed:", err);
    return { retried: 0 };
  }

  let retried = 0;
  for (const row of rows) {
    const now = new Date().toISOString();
    let claim;
    try {
      claim = await env.WAIVERS_DB.prepare(
        `UPDATE waivers SET drive_status = 'uploading', drive_attempts = COALESCE(drive_attempts, 0) + 1, drive_last_attempt_at = ? WHERE id = ? AND ${RETRYABLE}`,
      )
        .bind(now, row.id)
        .run();
    } catch (err) {
      console.error("Drive backlog claim failed for", row.id, err);
      continue;
    }
    if (!claim || !claim.meta || claim.meta.changes !== 1) continue; // another run has it
    const attempts = (Number(row.drive_attempts) || 0) + 1;
    const pdfBytes = await storedPdf(env, row.id);
    if (!pdfBytes) {
      await markDrive(env, row.id, "unrecoverable", "no stored PDF bytes to archive");
      continue;
    }
    retried++;
    await attemptDriveArchive(env, {
      id: row.id,
      pdfBytes,
      org: row.org,
      email: row.signer_email,
      docVersion: row.waiver_version,
      attempts,
      lookupFirst: true,
    });
  }

  try {
    await withD1Retry(
      () =>
        env.WAIVERS_DB.prepare(
          // A release whose email is not done keeps its PDF: the outbox reads it.
          `DELETE FROM waiver_documents WHERE waiver_id IN (SELECT id FROM waivers WHERE drive_status = 'done' AND drive_file_id <> '' AND julianday(drive_done_at) < julianday('now', '-${DOC_RETENTION_DAYS} days')) AND NOT EXISTS (SELECT 1 FROM waiver_emails e WHERE e.waiver_id = waiver_documents.waiver_id AND e.state <> 'done')`,
        ).run(),
      retryOpts,
    );
  } catch (err) {
    console.error("Drive backlog retention sweep failed:", err);
  }
  return { retried };
}

// One archive attempt for a row this caller has claimed. Never throws: the
// outcome is written to the row, which is what the backlog and meter read.
async function attemptDriveArchive(
  env,
  { id, pdfBytes, org, email, docVersion, attempts, lookupFirst },
) {
  let file;
  try {
    if (!env.GOOGLE_SA_JSON || !env.WAIVERS_DRIVE_ID)
      throw new Error("Drive archive not configured");
    const token = await getGoogleAccessToken(env, undefined, env.WAIVERS_DRIVE_SUBJECT);
    const name = `release-${id}.pdf`;
    if (lookupFirst) file = await driveFind(token, env.WAIVERS_DRIVE_ID, name);
    if (!file) file = await driveUpload(token, env.WAIVERS_DRIVE_ID, name, pdfBytes);
    if (!file || !file.id) throw new Error("drive upload returned no file id");
  } catch (err) {
    // One structured line, no signer details, no Google response body (it
    // echoes the folder id). The row keeps the full message in drive_error.
    const { reason, needsPerson } = driveFailure(err);
    const where = env.STAGING ? " env=staging" : "";
    const line = `waiver Drive archive failed: ${reason} id=${id} attempt=${attempts}${where}`;
    console.error(line);
    // Recorded in send_failures alongside failed receipts. A failure only a
    // person can fix (folder access, quota, config) is recorded at signing;
    // anything else only when retries run out, since the 10-minute backlog
    // usually clears a passing Drive error.
    if ((needsPerson && attempts <= 1) || attempts >= MAX_DRIVE_ATTEMPTS)
      await recordTransactionalFailure(env, "archive:waiver", `waiver:${id}`, line);
    await markDrive(
      env,
      id,
      attempts >= MAX_DRIVE_ATTEMPTS ? "failed" : "pending",
      String((err && err.message) || err).slice(0, 500),
    );
    return false;
  }
  const link = file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`;
  try {
    await env.WAIVERS_DB.prepare(
      "UPDATE waivers SET drive_file_id = ?, drive_link = ?, drive_status = 'done', drive_done_at = ?, drive_error = NULL WHERE id = ?",
    )
      .bind(file.id, link, new Date().toISOString(), id)
      .run();
  } catch (err) {
    // The file is in Drive but unstamped. The row stays 'uploading'; once the
    // claim goes stale the backlog finds the file by name and stamps it.
    console.error("waiver Drive stamp failed:", id, err);
    return false;
  }
  return true;
}

// Reason text is built from the HTTP status or a known message only: other
// errors (the token exchange, for one) can carry Google's response body.
function driveFailure(err) {
  const status = err && err.status;
  const message = String((err && err.message) || "");
  if (status === 404)
    return { reason: "folder not visible to service account (404)", needsPerson: true };
  if (status === 403 && /storageQuotaExceeded|do not have storage quota/i.test(message))
    return {
      reason:
        "service account has no My Drive storage quota; set WAIVERS_DRIVE_SUBJECT or use a Shared Drive (403)",
      needsPerson: true,
    };
  if (status === 401 || status === 403)
    return {
      reason: `service account not allowed to write the folder (${status})`,
      needsPerson: true,
    };
  if (status) return { reason: `Drive returned ${status}`, needsPerson: false };
  if (message === "Drive archive not configured")
    return { reason: "not configured", needsPerson: true };
  if (message.startsWith("no access_token"))
    return { reason: "service account token exchange failed", needsPerson: true };
  if (message === "drive upload returned no file id")
    return { reason: "upload returned no file id", needsPerson: false };
  return {
    reason: `unexpected error (${(err && err.name) || "Error"})`,
    needsPerson: false,
  };
}

function driveHttpError(what, status, body) {
  const err = new Error(`${what} ${status} ${body}`);
  err.status = status;
  return err;
}

async function markDrive(env, id, status, error) {
  try {
    await env.WAIVERS_DB.prepare(
      "UPDATE waivers SET drive_status = ?, drive_error = ? WHERE id = ?",
    )
      .bind(status, error, id)
      .run();
  } catch (err) {
    console.error("waiver Drive status write failed:", id, err);
  }
}

async function driveFind(token, folderId, filename) {
  const q = `name = '${filename.replace(/['\\]/g, "")}' and '${folderId.replace(/['\\]/g, "")}' in parents and trashed = false`;
  const url =
    "https://www.googleapis.com/drive/v3/files?" +
    new URLSearchParams({
      q,
      fields: "files(id,webViewLink)",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      corpora: "allDrives",
      pageSize: "10",
    });
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok)
    throw driveHttpError("drive lookup", res.status, await res.text().catch(() => ""));
  const files = (await res.json()).files || [];
  if (files.length > 1)
    console.error(
      "waiver Drive lookup: duplicate files for",
      filename,
      files.map((f) => f.id),
    );
  return files[0] || null;
}

async function fetchDrivePdf(env, fileId) {
  if (!fileId) throw new Error("missing drive file id");
  const token = await getGoogleAccessToken(env, undefined, env.WAIVERS_DRIVE_SUBJECT);
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!res.ok)
    throw driveHttpError(
      "drive media fetch",
      res.status,
      await res.text().catch(() => ""),
    );
  return new Uint8Array(await res.arrayBuffer());
}

async function driveUpload(token, driveId, filename, bytes) {
  const boundary = "atlbnd" + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name: filename, parents: [driveId] });
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  const body = new Uint8Array([
    ...new TextEncoder().encode(head),
    ...bytes,
    ...new TextEncoder().encode(tail),
  ]);
  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  if (!res.ok)
    throw driveHttpError("drive upload", res.status, await res.text().catch(() => ""));
  return await res.json();
}

// --- helpers ---
function wrap(text, font, size, maxWidth) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (font.widthOfTextAtSize(test, size) > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}
// D1 binds a BLOB from an ArrayBuffer and returns it as an array of numbers.
function toArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}
function blobBytes(v) {
  return v instanceof Uint8Array ? v : new Uint8Array(v);
}
function parsePngDimensions(bytes) {
  if (!bytes || bytes.byteLength < 24 || bytes.byteLength > 1_500_000) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (bytes[i] !== sig[i]) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (!width || !height || width > 2400 || height > 1200) return null;
  return { width, height };
}
function formatCentral(iso) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}
function dataUrlToBytes(dataUrl) {
  const bin = atob(dataUrl.split(",")[1] || "");
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function sha256Hex(bytes) {
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function isUuid(s) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
function str(v, max = 5000) {
  return (typeof v === "string" ? v : "").trim().slice(0, max);
}
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
