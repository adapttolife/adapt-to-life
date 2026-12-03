#!/usr/bin/env python3
"""Karen tab -> ASNM beta_testers sync (additive, deterministic, read-only on Sheets).

Reads the Karen tab of the Adapt To Life CRM (reusing karen_sync.py's header contract
and is_beta predicate) and syncs beta tester rows into Adaptive Sports Near Me's
Cloudflare D1 `beta_testers` table via the parameterized D1 REST API.

Safety invariants:
  * dry run by default (prints counts only, writes nothing); pass --apply to write
  * additive only: never deletes or disables a beta tester
  * never re-enables a tester disabled by an admin on /admin (enabled is never
    overwritten on conflict, and disabled rows are skipped in planning)
  * production testers not on the Karen tab are left untouched
  * Google Sheet is strictly read-only (no writes to Beta invite col E or any cell)
  * zero outbound mail (no invitation emails, magic links, or mail credentials)
  * exclusive flock covers read, plan, apply, and readback verification
  * circuit breakers refuse to write on 0 valid beta rows or >50 inserts without
    --allow-large-batch

Stdlib Python 3.9+ only. Reads Sheets via gog (`GOG`, default `gogrun`) and D1 via
Cloudflare REST API (`CLOUDFLARE_API_TOKEN`, e.g. wrapped with `cfrun`).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.request
from dataclasses import dataclass, field

# Import shared Karen tab contract & helpers from sibling karen_sync.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import karen_sync as ks  # noqa: E402

ASNM_ACCOUNT_ID = os.environ.get("ASNM_CLOUDFLARE_ACCOUNT_ID", "1d08b2fb0d19775b304a616ab3d4a48f")
ASNM_D1_DATABASE_ID = os.environ.get("ASNM_D1_DATABASE_ID", "055916fd-3e58-4599-b11e-ffaedabe0f0b")

# Exact email validation regex from adaptivesportsnearme src/beta-access.js.
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

MAX_INSERT_BATCH = 50
D1_TIMEOUT_SECONDS = 30
DEFAULT_LOCK_PATH = os.path.join(tempfile.gettempdir(), "adapt-to-life-karen-beta-sync.lock")


class D1Error(Exception):
    """Cloudflare D1 API request or readback verification failed."""


def clean_text(value) -> str:
    return re.sub(r"\s+", " ", ks.s(value))


def null_if_empty(value) -> str | None:
    text = clean_text(value)
    return text if text else None


def normalize_email(value) -> str:
    return ks.s(value).lower()


def is_valid_email(value) -> bool:
    return bool(EMAIL_RE.fullmatch(normalize_email(value)))


def iso_utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _row_cell(row: list, idx: int) -> str:
    return ks.s(row[idx]) if idx < len(row) else ""


def _row_meta(row: dict) -> tuple[str, str | None, str | None]:
    return (
        clean_text(row.get("name", "")),
        null_if_empty(row.get("organization")),
        null_if_empty(row.get("phone")),
    )


@dataclass
class BetaSyncPlan:
    to_insert: list[dict] = field(default_factory=list)
    to_update: list[dict] = field(default_factory=list)
    unchanged: list[dict] = field(default_factory=list)
    existing_disabled_preserved: list[dict] = field(default_factory=list)
    skipped_invalid: list[dict] = field(default_factory=list)
    skipped_duplicate: list[dict] = field(default_factory=list)
    non_karen_prod_untouched: list[dict] = field(default_factory=list)
    non_beta_rows_ignored: int = 0

    def has_writes(self) -> bool:
        return bool(self.to_insert or self.to_update)

    def to_dict(self) -> dict:
        return {
            "counts": {
                "to_insert": len(self.to_insert),
                "to_update": len(self.to_update),
                "unchanged": len(self.unchanged),
                "existing_disabled_preserved": len(self.existing_disabled_preserved),
                "skipped_invalid": len(self.skipped_invalid),
                "skipped_duplicate": len(self.skipped_duplicate),
                "non_karen_prod_untouched": len(self.non_karen_prod_untouched),
                "non_beta_rows_ignored": self.non_beta_rows_ignored,
            },
            "to_insert": self.to_insert,
            "to_update": self.to_update,
            "unchanged": self.unchanged,
            "existing_disabled_preserved": self.existing_disabled_preserved,
            "skipped_invalid": self.skipped_invalid,
            "skipped_duplicate": self.skipped_duplicate,
            "non_karen_prod_untouched": self.non_karen_prod_untouched,
        }


def check_karen_header(header_rows: list[list]):
    got = [ks.s(h) for h in (header_rows[0] if header_rows else [])]
    if got != ks.KAREN_HEADERS:
        raise ks.ReadError(
            f"Karen header mismatch: expected {ks.KAREN_HEADERS}, got {got}"
        )


def plan_beta_sync(
    karen_rows: list[list],
    existing_rows: list[dict],
    *,
    karen_first_row: int = ks.KAREN_FIRST_ROW,
    max_insert_batch: int = MAX_INSERT_BATCH,
    allow_large_batch: bool = False,
) -> BetaSyncPlan:
    """Pure deterministic planner. No network, no side effects."""
    plan = BetaSyncPlan()

    # Index existing D1 beta_testers rows by normalized lowercase email.
    existing: dict[str, dict] = {}
    for raw in existing_rows:
        email = normalize_email(raw.get("email", ""))
        if not email:
            continue
        existing[email] = {
            "email": email,
            "enabled": 1 if int(raw.get("enabled", 0)) == 1 else 0,
            "name": clean_text(raw.get("name", "")),
            "organization": null_if_empty(raw.get("organization")),
            "phone": null_if_empty(raw.get("phone")),
        }

    # Collect beta rows from the Karen tab.
    # Columns per ks.KAREN_HEADERS: 0=Email, 1=Full name, 2=What kind, 3=Organization, 5=Phone.
    grouped: dict[str, list[dict]] = {}
    for idx, row in enumerate(karen_rows):
        krow = karen_first_row + idx
        if not any(ks.s(c) for c in row):
            continue
        email_raw = _row_cell(row, 0)
        name = clean_text(_row_cell(row, 1))
        kind = _row_cell(row, 2)
        org = null_if_empty(_row_cell(row, 3))
        phone = null_if_empty(_row_cell(row, 5))

        if not ks.is_beta(kind):
            plan.non_beta_rows_ignored += 1
            continue

        email = normalize_email(email_raw)
        if not email:
            plan.skipped_invalid.append({
                "row": krow,
                "email": "",
                "name": name,
                "reason": "missing email",
            })
            continue
        if not is_valid_email(email):
            plan.skipped_invalid.append({
                "row": krow,
                "email": email_raw,
                "name": name,
                "reason": "invalid email format",
            })
            continue

        grouped.setdefault(email, []).append({
            "row": krow,
            "email": email,
            "name": name,
            "organization": org,
            "phone": phone,
        })

    # Deduplicate valid Karen beta rows deterministically.
    candidates: dict[str, dict] = {}
    seen_karen_beta_emails: set[str] = set()
    for email, entries in grouped.items():
        seen_karen_beta_emails.add(email)
        if len(entries) == 1:
            candidates[email] = entries[0]
            continue

        first_meta = _row_meta(entries[0])
        if all(_row_meta(e) == first_meta for e in entries[1:]):
            candidates[email] = entries[0]
            for dup in entries[1:]:
                plan.skipped_duplicate.append({
                    "row": dup["row"],
                    "first_row": entries[0]["row"],
                    "email": email,
                    "conflict": False,
                    "reason": "identical duplicate row on Karen tab (collapsed)",
                })
        else:
            plan.skipped_duplicate.append({
                "rows": [e["row"] for e in entries],
                "email": email,
                "conflict": True,
                "reason": "conflicting duplicate rows on Karen tab (skipped)",
                "entries": [
                    {
                        "row": e["row"],
                        "name": e["name"],
                        "organization": e["organization"],
                        "phone": e["phone"],
                    }
                    for e in entries
                ],
            })

    if not candidates:
        raise ks.ReadError(
            "Karen tab returned 0 valid beta tester rows; refusing to sync"
        )

    # Diff candidates against existing production D1 beta_testers.
    for email, cand in sorted(candidates.items(), key=lambda kv: kv[1]["row"]):
        cur = existing.get(email)
        if cur is None:
            plan.to_insert.append({
                "row": cand["row"],
                "email": email,
                "enabled": 1,
                "name": cand["name"],
                "organization": cand["organization"],
                "phone": cand["phone"],
            })
            continue

        if cur["enabled"] == 0:
            plan.existing_disabled_preserved.append({
                "row": cand["row"],
                "email": email,
                "enabled": 0,
                "name": cur["name"],
                "organization": cur["organization"],
                "phone": cur["phone"],
            })
            continue

        # Already enabled: refresh metadata only where the Sheet has a non-empty value
        # that differs from D1. Never blank out existing D1 metadata.
        changes: dict[str, dict] = {}
        new_name = cur["name"]
        new_org = cur["organization"]
        new_phone = cur["phone"]

        if cand["name"] and cand["name"] != cur["name"]:
            changes["name"] = {"old": cur["name"], "new": cand["name"]}
            new_name = cand["name"]
        if cand["organization"] and cand["organization"] != cur["organization"]:
            changes["organization"] = {
                "old": cur["organization"],
                "new": cand["organization"],
            }
            new_org = cand["organization"]
        if cand["phone"] and cand["phone"] != cur["phone"]:
            changes["phone"] = {"old": cur["phone"], "new": cand["phone"]}
            new_phone = cand["phone"]

        if changes:
            plan.to_update.append({
                "row": cand["row"],
                "email": email,
                "enabled": 1,
                "name": new_name,
                "organization": new_org,
                "phone": new_phone,
                "changes": changes,
            })
        else:
            plan.unchanged.append({
                "row": cand["row"],
                "email": email,
                "enabled": 1,
                "name": cur["name"],
                "organization": cur["organization"],
                "phone": cur["phone"],
            })

    # Record production testers not on the Karen tab (guaranteed untouched).
    for email in sorted(existing):
        if email not in seen_karen_beta_emails:
            plan.non_karen_prod_untouched.append(dict(existing[email]))

    # Circuit breaker: guard against unexpectedly huge batch inserts.
    if len(plan.to_insert) > max_insert_batch and not allow_large_batch:
        raise ks.ReadError(
            f"planned inserts ({len(plan.to_insert)}) exceeds limit ({max_insert_batch}); "
            "pass --allow-large-batch to override"
        )

    return plan


# ---------------------------------------------------------------- Cloudflare D1 REST I/O

def d1_query(
    sql: str,
    params: list | None = None,
    *,
    account_id: str | None = None,
    database_id: str | None = None,
    token: str | None = None,
    urlopen=urllib.request.urlopen,
) -> list[dict]:
    """Execute one parameterized SQL statement against Cloudflare D1 REST API."""
    acc = account_id or os.environ.get("ASNM_CLOUDFLARE_ACCOUNT_ID") or ASNM_ACCOUNT_ID
    db = database_id or os.environ.get("ASNM_D1_DATABASE_ID") or ASNM_D1_DATABASE_ID
    tok = token if token is not None else os.environ.get("CLOUDFLARE_API_TOKEN", "")
    if not tok:
        raise D1Error("CLOUDFLARE_API_TOKEN is not set (run via cfrun)")

    url = f"https://api.cloudflare.com/client/v4/accounts/{acc}/d1/database/{db}/query"
    payload: dict = {"sql": sql}
    if params is not None:
        payload["params"] = list(params)

    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/json",
            "User-Agent": "adapt-to-life-karen-beta-sync/1.0",
        },
        method="POST",
    )
    try:
        with urlopen(req, timeout=D1_TIMEOUT_SECONDS) as resp:
            status = getattr(resp, "status", 200)
            body = resp.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        # Drain the body so the socket can close, but never include it in the error.
        try:
            e.read()
        except Exception:
            pass
        reason = str(getattr(e, "reason", None) or "error").splitlines()[0].strip()[:80]
        raise D1Error(f"D1 HTTP {e.code} {reason}") from e
    except urllib.error.URLError as e:
        reason = getattr(e, "reason", None)
        if isinstance(reason, BaseException):
            reason = type(reason).__name__
        else:
            reason = str(reason or type(e).__name__).splitlines()[0].strip()[:80]
        raise D1Error(f"D1 request failed: {reason}") from e
    except Exception as e:
        raise D1Error(f"D1 request failed: {type(e).__name__}") from e

    if status != 200:
        raise D1Error(f"D1 unexpected HTTP status {status}")

    try:
        data = json.loads(body)
    except json.JSONDecodeError as e:
        raise D1Error(f"D1 returned invalid JSON: {e}") from e

    if not data.get("success"):
        raise D1Error(f"D1 API error: {data.get('errors')}")

    results = data.get("result")
    if not isinstance(results, list) or not results:
        raise D1Error("D1 response missing result list")

    first = results[0]
    if not first.get("success", False):
        raise D1Error(f"D1 statement failed: {first}")

    return first.get("results") or []


def fetch_beta_testers(query_fn=d1_query) -> list[dict]:
    return query_fn(
        "SELECT email, enabled, name, organization, phone "
        "FROM beta_testers ORDER BY email COLLATE NOCASE ASC"
    )


def apply_plan(plan: BetaSyncPlan, *, query_fn=d1_query, now_iso: str | None = None):
    """Apply additive inserts and metadata-only updates to D1 beta_testers."""
    ts = now_iso or iso_utc_now()

    # On conflict, NEVER touch `enabled` (preserves any concurrent admin disable).
    insert_sql = (
        "INSERT INTO beta_testers (email, enabled, created_at, updated_at, name, organization, phone) "
        "VALUES (?, 1, ?, ?, ?, ?, ?) "
        "ON CONFLICT(email) DO UPDATE SET "
        "name = CASE WHEN excluded.name != '' THEN excluded.name ELSE beta_testers.name END, "
        "organization = COALESCE(excluded.organization, beta_testers.organization), "
        "phone = COALESCE(excluded.phone, beta_testers.phone), "
        "updated_at = excluded.updated_at"
    )
    for item in plan.to_insert:
        query_fn(
            insert_sql,
            [
                item["email"],
                ts,
                ts,
                item["name"],
                item["organization"],
                item["phone"],
            ],
        )

    # Metadata refresh strictly scoped to already-enabled rows (`AND enabled = 1`).
    update_sql = (
        "UPDATE beta_testers "
        "SET name = ?, organization = ?, phone = ?, updated_at = ? "
        "WHERE email = ? COLLATE NOCASE AND enabled = 1"
    )
    for item in plan.to_update:
        query_fn(
            update_sql,
            [
                item["name"],
                item["organization"],
                item["phone"],
                ts,
                item["email"],
            ],
        )


def verify_readback(
    before_rows: list[dict],
    after_rows: list[dict],
    plan: BetaSyncPlan,
):
    """Verify post-apply D1 state against every safety invariant and planned change."""
    before = {
        normalize_email(r.get("email", "")): {
            "enabled": 1 if int(r.get("enabled", 0)) == 1 else 0,
            "name": clean_text(r.get("name", "")),
            "organization": null_if_empty(r.get("organization")),
            "phone": null_if_empty(r.get("phone")),
        }
        for r in before_rows
        if normalize_email(r.get("email", ""))
    }
    after = {
        normalize_email(r.get("email", "")): {
            "enabled": 1 if int(r.get("enabled", 0)) == 1 else 0,
            "name": clean_text(r.get("name", "")),
            "organization": null_if_empty(r.get("organization")),
            "phone": null_if_empty(r.get("phone")),
        }
        for r in after_rows
        if normalize_email(r.get("email", ""))
    }

    problems: list[str] = []

    if len(after) < len(before):
        problems.append(f"row count shrank: before={len(before)} after={len(after)}")

    n_vanished = 0
    for email in sorted(before):
        if email not in after:
            n_vanished += 1
    if n_vanished:
        problems.append(f"previously existing tester vanished ({n_vanished})")

    n_disabled = 0
    for item in plan.existing_disabled_preserved:
        cur = after.get(item["email"])
        if cur is None or cur["enabled"] != 0:
            n_disabled += 1
    if n_disabled:
        problems.append(f"disabled tester was not preserved ({n_disabled})")

    n_untouched = 0
    for item in plan.non_karen_prod_untouched:
        cur = after.get(item["email"])
        expected = {
            "enabled": item["enabled"],
            "name": item["name"],
            "organization": item["organization"],
            "phone": item["phone"],
        }
        if cur != expected:
            n_untouched += 1
    if n_untouched:
        problems.append(f"non-Karen prod tester changed ({n_untouched})")

    n_insert = 0
    for item in plan.to_insert:
        cur = after.get(item["email"])
        expected = {
            "enabled": 1,
            "name": item["name"],
            "organization": item["organization"],
            "phone": item["phone"],
        }
        if cur != expected:
            n_insert += 1
    if n_insert:
        problems.append(f"inserted tester mismatch ({n_insert})")

    n_update = 0
    for item in plan.to_update:
        cur = after.get(item["email"])
        expected = {
            "enabled": 1,
            "name": item["name"],
            "organization": item["organization"],
            "phone": item["phone"],
        }
        if cur != expected:
            n_update += 1
    if n_update:
        problems.append(f"updated tester mismatch ({n_update})")

    if problems:
        raise D1Error("readback verification failed: " + "; ".join(problems))


# ---------------------------------------------------------------- output & CLI

# Messages built only from counts or fixed operational text. Safe to print.
# Any message starting with "readback verification failed:" must contain
# counts only, never tester names, emails, phones, or organizations.
_SAFE_CLI_ERROR_PREFIXES = (
    "readback verification failed:",
    "Karen tab returned 0 valid beta tester rows",
    "planned inserts (",
    "CLOUDFLARE_API_TOKEN is not set",
    "D1 HTTP ",
    "D1 request failed:",
)


def cli_error_text(label: str, exc: BaseException | None = None) -> str:
    """Build a stderr line that never includes tester contact details."""
    if exc is None:
        return label
    msg = str(exc)
    if any(msg.startswith(prefix) for prefix in _SAFE_CLI_ERROR_PREFIXES):
        return f"{label}: {msg}"
    return label


def print_plan(plan: BetaSyncPlan, mode: str):
    print(f"Karen -> ASNM beta_testers sync ({mode})")
    print(f"  to_insert:                   {len(plan.to_insert)}")
    print(f"  to_update:                   {len(plan.to_update)}")
    print(f"  unchanged:                   {len(plan.unchanged)}")
    print(f"  existing_disabled_preserved: {len(plan.existing_disabled_preserved)}")
    print(f"  skipped_invalid:             {len(plan.skipped_invalid)}")
    print(f"  skipped_duplicate:           {len(plan.skipped_duplicate)}")
    print(f"  non_karen_prod_untouched:    {len(plan.non_karen_prod_untouched)}")
    if plan.non_beta_rows_ignored:
        print(f"  non_beta_rows_ignored:       {plan.non_beta_rows_ignored}")
    if not plan.has_writes():
        print("  nothing to write")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", default=True, help="print counts only (default)")
    mode.add_argument("--apply", action="store_true", help="apply additive upserts to ASNM D1 beta_testers")
    ap.add_argument("--allow-large-batch", action="store_true",
                    help=f"allow inserting more than {MAX_INSERT_BATCH} new testers in one run")
    ap.add_argument("--json", action="store_true", help="print counts only as JSON")
    args = ap.parse_args(argv)

    lock_path = os.environ.get("KAREN_BETA_SYNC_LOCK") or DEFAULT_LOCK_PATH
    try:
        with ks.run_lock(path=lock_path, blocking=False):
            try:
                karen_head = ks.read_range("Karen!A2:N2")
                check_karen_header(karen_head)
                karen_rows = ks.read_range(f"Karen!A{ks.KAREN_FIRST_ROW}:N{ks.KAREN_LAST_ROW}")
            except ks.ReadError as e:
                print(cli_error_text("READ CHECK FAILED, nothing written", e), file=sys.stderr)
                return 2
            except Exception as e:
                print(cli_error_text("SHEET READ FAILED, nothing written", e), file=sys.stderr)
                return 2

            try:
                before_rows = fetch_beta_testers()
            except D1Error as e:
                print(cli_error_text("D1 READ FAILED, nothing written", e), file=sys.stderr)
                return 4

            try:
                plan = plan_beta_sync(
                    karen_rows,
                    before_rows,
                    allow_large_batch=args.allow_large_batch,
                )
            except ks.ReadError as e:
                print(cli_error_text("PLAN CHECK FAILED, nothing written", e), file=sys.stderr)
                return 2

            if args.json:
                out = {
                    "mode": "apply" if args.apply else "dry-run",
                    "counts": plan.to_dict()["counts"],
                }
                print(json.dumps(out, indent=2))
            else:
                print_plan(plan, "apply" if args.apply else "dry run")

            if args.apply and plan.has_writes():
                try:
                    apply_plan(plan)
                    after_rows = fetch_beta_testers()
                    verify_readback(before_rows, after_rows, plan)
                except D1Error as e:
                    print(cli_error_text("D1 APPLY/VERIFY FAILED", e), file=sys.stderr)
                    return 4
                except Exception as e:
                    # Writes are idempotent but may already have landed. Label and type only.
                    print(f"APPLY/VERIFY FAILED, writes may have landed: {type(e).__name__}", file=sys.stderr)
                    return 5
                if not args.json:
                    print(f"  applied and verified ({len(after_rows)} total beta_testers in D1)")
            return 0
    except ks.LockError as e:
        print(cli_error_text("LOCKED, nothing written", e), file=sys.stderr)
        return 3
    except Exception as e:
        # Label and type only: never args or a traceback (those can carry row data).
        # No "nothing written" claim: this can fire after the apply step started.
        print(f"UNEXPECTED ERROR: {type(e).__name__}", file=sys.stderr)
        return 5


if __name__ == "__main__":
    sys.exit(main())
