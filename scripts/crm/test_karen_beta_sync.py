#!/usr/bin/env python3
"""Unit tests for karen_beta_sync.py. No network.

Run: python3 -m unittest scripts/crm/test_karen_beta_sync.py
"""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from unittest import mock
import urllib.error

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import karen_beta_sync as kbs  # noqa: E402
import karen_sync as ks  # noqa: E402


def krow(email="", name="", kind="Beta tester", org="", invite="", phone="",
         how="", added="Karen", date=46327, notes="", L="", M="", N=""):
    return [email, name, kind, org, invite, phone, how, added, date, notes, "", L, M, N]


def d1_row(email, enabled=1, name="", organization=None, phone=None):
    return {
        "email": email,
        "enabled": enabled,
        "name": name,
        "organization": organization,
        "phone": phone,
    }


class PlanBetaSyncTests(unittest.TestCase):
    def test_insert_update_unchanged_disabled_and_non_karen(self):
        karen_rows = [
            krow("Alex@Example.org", "Alex New", "Beta tester", "RIC", "", "312-555-0100"),
            krow("same@example.org", "Sam Same", "Beta tester", "Club A", "", "555-0101"),
            krow("update@example.org", "Uma Updated", "Athlete; Beta tester", "New Org", "", ""),
            krow("disabled@example.org", "Dan Disabled", "beta", "Some Org", "", "555-0199"),
            krow("donor@example.org", "Dina Donor", "Donor"),
            [""] * 14,
        ]
        existing = [
            d1_row("same@example.org", 1, "Sam Same", "Club A", "555-0101"),
            d1_row("update@example.org", 1, "Uma Old", None, "555-KEEP"),
            d1_row("disabled@example.org", 0, "Dan Old", "Old Org", None),
            d1_row("matt@adapttolife.org", 1, "Matt", "Adapt To Life", None),
        ]

        plan = kbs.plan_beta_sync(karen_rows, existing)

        self.assertEqual(len(plan.to_insert), 1)
        self.assertEqual(plan.to_insert[0]["email"], "alex@example.org")
        self.assertEqual(plan.to_insert[0]["enabled"], 1)
        self.assertEqual(plan.to_insert[0]["name"], "Alex New")
        self.assertEqual(plan.to_insert[0]["organization"], "RIC")
        self.assertEqual(plan.to_insert[0]["phone"], "312-555-0100")

        self.assertEqual(len(plan.to_update), 1)
        upd = plan.to_update[0]
        self.assertEqual(upd["email"], "update@example.org")
        self.assertEqual(upd["name"], "Uma Updated")
        self.assertEqual(upd["organization"], "New Org")
        # Empty phone in Sheet must NOT blank out existing D1 phone.
        self.assertEqual(upd["phone"], "555-KEEP")
        self.assertEqual(set(upd["changes"].keys()), {"name", "organization"})

        self.assertEqual([x["email"] for x in plan.unchanged], ["same@example.org"])
        self.assertEqual(
            [x["email"] for x in plan.existing_disabled_preserved],
            ["disabled@example.org"],
        )
        self.assertEqual(
            [x["email"] for x in plan.non_karen_prod_untouched],
            ["matt@adapttolife.org"],
        )
        self.assertEqual(plan.non_beta_rows_ignored, 1)
        self.assertEqual(plan.skipped_invalid, [])
        self.assertEqual(plan.skipped_duplicate, [])

    def test_deleting_or_changing_kind_never_disables_or_deletes(self):
        # Prod has 3 testers; Karen only still lists 1 as Beta tester (1 changed kind, 1 deleted).
        karen_rows = [
            krow("kept@example.org", "Kept", "Beta tester"),
            krow("changed@example.org", "Changed", "Athlete"),
        ]
        existing = [
            d1_row("kept@example.org", 1, "Kept"),
            d1_row("changed@example.org", 1, "Changed"),
            d1_row("deleted@example.org", 1, "Deleted From Sheet"),
        ]
        plan = kbs.plan_beta_sync(karen_rows, existing)
        self.assertFalse(plan.has_writes())
        self.assertEqual(
            [x["email"] for x in plan.non_karen_prod_untouched],
            ["changed@example.org", "deleted@example.org"],
        )

    def test_invalid_emails_skipped(self):
        karen_rows = [
            krow("valid@example.org", "Valid", "Beta tester"),
            krow("", "No Email", "Beta tester"),
            krow("n/a", "Placeholder", "Beta tester"),
            krow("bad@nodot", "No TLD", "Beta tester"),
            krow("has space@example.org", "Space", "Beta tester"),
        ]
        plan = kbs.plan_beta_sync(karen_rows, [])
        self.assertEqual([x["email"] for x in plan.to_insert], ["valid@example.org"])
        self.assertEqual(len(plan.skipped_invalid), 4)
        self.assertEqual(plan.skipped_invalid[0]["reason"], "missing email")
        self.assertEqual(plan.skipped_invalid[1]["reason"], "invalid email format")

    def test_identical_duplicates_collapse_and_conflicting_duplicates_skip(self):
        karen_rows = [
            krow("same@example.org", "Pat", "Beta tester", "Org A", "", "555-1"),
            krow("SAME@example.org", "Pat", "Beta tester", "Org A", "", "555-1"),
            krow("clash@example.org", "Chris One", "Beta tester", "Org A"),
            krow("clash@example.org", "Chris Two", "Beta tester", "Org B"),
        ]
        plan = kbs.plan_beta_sync(karen_rows, [])
        self.assertEqual([x["email"] for x in plan.to_insert], ["same@example.org"])
        self.assertEqual(len(plan.skipped_duplicate), 2)
        identical = [d for d in plan.skipped_duplicate if not d["conflict"]]
        conflict = [d for d in plan.skipped_duplicate if d["conflict"]]
        self.assertEqual(len(identical), 1)
        self.assertEqual(identical[0]["email"], "same@example.org")
        self.assertEqual(len(conflict), 1)
        self.assertEqual(conflict[0]["email"], "clash@example.org")
        self.assertEqual(conflict[0]["rows"], [5, 6])

    def test_circuit_breaker_zero_beta_rows(self):
        with self.assertRaises(ks.ReadError):
            kbs.plan_beta_sync([krow("a@example.org", "A", "Donor")], [])

    def test_circuit_breaker_large_batch_guard(self):
        rows = [krow(f"u{i}@example.org", f"User {i}", "Beta tester") for i in range(4)]
        with self.assertRaises(ks.ReadError):
            kbs.plan_beta_sync(rows, [], max_insert_batch=3, allow_large_batch=False)
        plan = kbs.plan_beta_sync(rows, [], max_insert_batch=3, allow_large_batch=True)
        self.assertEqual(len(plan.to_insert), 4)

    def test_header_mismatch_raises_read_error(self):
        bad = list(ks.KAREN_HEADERS)
        bad[0] = "Wrong"
        with self.assertRaises(ks.ReadError):
            kbs.check_karen_header([bad])
        kbs.check_karen_header([list(ks.KAREN_HEADERS)])

    def test_extra_internal_whitespace_does_not_trigger_spurious_update(self):
        karen_rows = [krow("kelly@example.org", "Kelly  James", "Beta tester", "Bay Pines  VA Social Worker")]
        existing = [d1_row("kelly@example.org", 1, "Kelly James", "Bay Pines VA Social Worker")]
        plan = kbs.plan_beta_sync(karen_rows, existing)
        self.assertFalse(plan.has_writes())
        self.assertEqual([x["email"] for x in plan.unchanged], ["kelly@example.org"])


class ApplyAndReadbackTests(unittest.TestCase):
    def test_apply_plan_sql_never_overwrites_enabled_on_conflict(self):
        plan = kbs.BetaSyncPlan(
            to_insert=[{
                "row": 3,
                "email": "new@example.org",
                "enabled": 1,
                "name": "New Tester",
                "organization": "Org",
                "phone": "555-0100",
            }],
            to_update=[{
                "row": 4,
                "email": "upd@example.org",
                "enabled": 1,
                "name": "Upd Tester",
                "organization": None,
                "phone": "555-0200",
                "changes": {"name": {"old": "", "new": "Upd Tester"}},
            }],
        )
        calls = []

        def fake_query(sql, params=None):
            calls.append((sql, params))
            return []

        kbs.apply_plan(plan, query_fn=fake_query, now_iso="2026-12-02T17:00:00.000Z")
        self.assertEqual(len(calls), 2)

        ins_sql, ins_params = calls[0]
        self.assertIn("ON CONFLICT(email) DO UPDATE SET", ins_sql)
        do_update_clause = ins_sql.split("DO UPDATE SET", 1)[1]
        self.assertNotIn("enabled", do_update_clause)
        self.assertEqual(ins_params, [
            "new@example.org",
            "2026-12-02T17:00:00.000Z",
            "2026-12-02T17:00:00.000Z",
            "New Tester",
            "Org",
            "555-0100",
        ])

        upd_sql, upd_params = calls[1]
        self.assertIn("AND enabled = 1", upd_sql)
        self.assertNotIn("SET enabled", upd_sql)
        self.assertEqual(upd_params, [
            "Upd Tester",
            None,
            "555-0200",
            "2026-12-02T17:00:00.000Z",
            "upd@example.org",
        ])

    def test_verify_readback_passes_on_valid_post_state(self):
        before = [
            d1_row("kept@example.org", 1, "Kept"),
            d1_row("disabled@example.org", 0, "Dan"),
            d1_row("prod-only@example.org", 1, "Matt"),
        ]
        karen_rows = [
            krow("kept@example.org", "Kept", "Beta tester"),
            krow("disabled@example.org", "Dan", "Beta tester"),
            krow("new@example.org", "Alex", "Beta tester", "Club"),
        ]
        plan = kbs.plan_beta_sync(karen_rows, before)
        after = list(before) + [d1_row("new@example.org", 1, "Alex", "Club")]
        kbs.verify_readback(before, after, plan)

    def test_verify_readback_catches_re_enabled_disabled_tester(self):
        before = [d1_row("disabled@example.org", 0, "Dan")]
        plan = kbs.plan_beta_sync([krow("disabled@example.org", "Dan", "Beta tester")], before)
        after = [d1_row("disabled@example.org", 1, "Dan")]
        with self.assertRaises(kbs.D1Error):
            kbs.verify_readback(before, after, plan)

    def test_verify_readback_catches_deleted_or_altered_non_karen_row(self):
        before = [
            d1_row("kept@example.org", 1, "Kept"),
            d1_row("prod-only@example.org", 1, "Matt"),
        ]
        plan = kbs.plan_beta_sync([krow("kept@example.org", "Kept", "Beta tester")], before)
        # Vanished non-Karen row
        with self.assertRaises(kbs.D1Error):
            kbs.verify_readback(before, [d1_row("kept@example.org", 1, "Kept")], plan)
        # Mutated non-Karen row
        with self.assertRaises(kbs.D1Error):
            kbs.verify_readback(
                before,
                [d1_row("kept@example.org", 1, "Kept"), d1_row("prod-only@example.org", 0, "Matt")],
                plan,
            )


class D1ClientAndLockTests(unittest.TestCase):
    def test_d1_query_requires_token(self):
        with self.assertRaises(kbs.D1Error):
            kbs.d1_query("SELECT 1", token="")

    def test_d1_query_parses_success_and_rejects_errors(self):
        class FakeResp:
            status = 200

            def __init__(self, payload):
                self._b = json.dumps(payload).encode("utf-8")

            def read(self):
                return self._b

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        rows = kbs.d1_query(
            "SELECT 1",
            token="tok",
            urlopen=lambda req, timeout=30: FakeResp({
                "success": True,
                "result": [{"success": True, "results": [{"email": "a@b.co"}]}],
            }),
        )
        self.assertEqual(rows, [{"email": "a@b.co"}])

        with self.assertRaises(kbs.D1Error):
            kbs.d1_query(
                "SELECT 1",
                token="tok",
                urlopen=lambda req, timeout=30: FakeResp({"success": False, "errors": ["bad"]}),
            )

        def raise_http(req, timeout=30):
            raise urllib.error.HTTPError(
                req.full_url, 403, "Forbidden", {}, io.BytesIO(b"nope")
            )

        with self.assertRaises(kbs.D1Error):
            kbs.d1_query("SELECT 1", token="tok", urlopen=raise_http)

    def test_lock_excludes_second_acquire(self):
        with tempfile.TemporaryDirectory() as td:
            lock_path = os.path.join(td, "beta.lock")
            with ks.run_lock(path=lock_path, blocking=False):
                with self.assertRaises(ks.LockError):
                    with ks.run_lock(path=lock_path, blocking=False):
                        pass


class CountsOnlyOutputTests(unittest.TestCase):
    """C2: no tester contact details on stdout, stderr, or CLI error text."""

    INSERT_EMAIL = "zoe.flint.probe+c2@example.test"
    INSERT_NAME = "Zoe Flint-Probe"
    INSERT_ORG = "Flint Probe Athletics LLC"
    INSERT_PHONE = "+1-555-014-2266"
    UPDATE_EMAIL = "uma.flint.probe@example.test"
    UPDATE_NAME = "Uma Flint-Probe"
    UPDATE_ORG = "Uma Probe Org"
    UPDATE_PHONE = "+1-555-014-3001"
    SAME_EMAIL = "sam.flint.probe@example.test"
    SAME_NAME = "Sam Flint-Probe"
    SAME_ORG = "Sam Probe Org"
    SAME_PHONE = "+1-555-014-3002"
    DISABLED_EMAIL = "dan.flint.probe@example.test"
    DISABLED_NAME = "Dan Flint-Probe"
    DISABLED_ORG = "Dan Probe Org"
    DISABLED_PHONE = "+1-555-014-3003"
    PROD_EMAIL = "pat.flint.probe@example.test"
    PROD_NAME = "Pat Flint-Probe"
    PROD_ORG = "Prod Probe Org"
    PROD_PHONE = "+1-555-014-3004"
    CLASH_EMAIL = "clash.flint.probe@example.test"
    CLASH_NAME_A = "Chris One Probe"
    CLASH_NAME_B = "Chris Two Probe"
    CLASH_ORG_A = "Clash Org Alpha"
    CLASH_ORG_B = "Clash Org Beta"
    DONOR_EMAIL = "dina.flint.probe@example.test"
    DONOR_NAME = "Dina Flint-Probe"
    INVALID_NAME = "Missing Flint-Probe"

    def needles(self):
        return (
            self.INSERT_EMAIL, self.INSERT_NAME, self.INSERT_ORG, self.INSERT_PHONE,
            self.UPDATE_EMAIL, self.UPDATE_NAME, self.UPDATE_ORG, self.UPDATE_PHONE,
            self.SAME_EMAIL, self.SAME_NAME, self.SAME_ORG, self.SAME_PHONE,
            self.DISABLED_EMAIL, self.DISABLED_NAME, self.DISABLED_ORG, self.DISABLED_PHONE,
            self.PROD_EMAIL, self.PROD_NAME, self.PROD_ORG, self.PROD_PHONE,
            self.CLASH_EMAIL, self.CLASH_NAME_A, self.CLASH_NAME_B, self.CLASH_ORG_A, self.CLASH_ORG_B,
            self.DONOR_EMAIL, self.DONOR_NAME, self.INVALID_NAME,
            "Uma Old Probe", "Old Uma Org", "555-014-3099",
            "Dan Old Probe", "Old Dan Org",
        )

    def assert_no_contact_details(self, text: str):
        for needle in self.needles():
            self.assertNotIn(needle, text)

    def sample_plan(self):
        karen_rows = [
            krow(self.INSERT_EMAIL, self.INSERT_NAME, "Beta tester", self.INSERT_ORG, "", self.INSERT_PHONE),
            krow(self.UPDATE_EMAIL, self.UPDATE_NAME, "Beta tester", self.UPDATE_ORG, "", self.UPDATE_PHONE),
            krow(self.SAME_EMAIL, self.SAME_NAME, "Beta tester", self.SAME_ORG, "", self.SAME_PHONE),
            krow(self.DISABLED_EMAIL, self.DISABLED_NAME, "beta", self.DISABLED_ORG, "", self.DISABLED_PHONE),
            krow("", self.INVALID_NAME, "Beta tester"),
            krow(self.CLASH_EMAIL, self.CLASH_NAME_A, "Beta tester", self.CLASH_ORG_A),
            krow(self.CLASH_EMAIL, self.CLASH_NAME_B, "Beta tester", self.CLASH_ORG_B),
            krow(self.DONOR_EMAIL, self.DONOR_NAME, "Donor"),
        ]
        existing = [
            d1_row(self.UPDATE_EMAIL, 1, "Uma Old Probe", "Old Uma Org", "555-014-3099"),
            d1_row(self.SAME_EMAIL, 1, self.SAME_NAME, self.SAME_ORG, self.SAME_PHONE),
            d1_row(self.DISABLED_EMAIL, 0, "Dan Old Probe", "Old Dan Org", None),
            d1_row(self.PROD_EMAIL, 1, self.PROD_NAME, self.PROD_ORG, self.PROD_PHONE),
        ]
        return kbs.plan_beta_sync(karen_rows, existing), existing

    def test_print_plan_and_json_are_counts_only(self):
        plan, _existing = self.sample_plan()
        self.assertTrue(plan.has_writes())
        stdout = io.StringIO()
        stderr = io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            kbs.print_plan(plan, "apply")
        out = stdout.getvalue()
        err = stderr.getvalue()
        self.assert_no_contact_details(out + err)
        self.assertIn("to_insert:", out)
        self.assertIn("  to_insert:                   1", out)
        self.assertIn("  to_update:                   1", out)
        self.assertIn("  unchanged:                   1", out)
        self.assertIn("  existing_disabled_preserved: 1", out)
        self.assertIn("  skipped_invalid:             1", out)
        self.assertIn("  skipped_duplicate:           1", out)
        self.assertIn("  non_karen_prod_untouched:    1", out)
        self.assertIn("  non_beta_rows_ignored:       1", out)
        self.assertEqual(err, "")

        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            print(json.dumps({"mode": "dry-run", "counts": plan.to_dict()["counts"]}, indent=2))
        dumped = buf.getvalue()
        self.assert_no_contact_details(dumped)
        # Full to_dict still has rows internally, but CLI JSON must not print them.
        self.assertIn(self.INSERT_EMAIL, json.dumps(plan.to_dict()))

    def test_verify_readback_errors_are_counts_only(self):
        plan, before = self.sample_plan()
        after = [
            d1_row(self.UPDATE_EMAIL, 1, "wrong name", self.UPDATE_ORG, self.UPDATE_PHONE),
            d1_row(self.SAME_EMAIL, 1, self.SAME_NAME, self.SAME_ORG, self.SAME_PHONE),
            d1_row(self.DISABLED_EMAIL, 1, self.DISABLED_NAME, self.DISABLED_ORG, self.DISABLED_PHONE),
            d1_row(self.PROD_EMAIL, 0, self.PROD_NAME, self.PROD_ORG, self.PROD_PHONE),
            # insert missing on purpose
        ]
        with self.assertRaises(kbs.D1Error) as caught:
            kbs.verify_readback(before, after, plan)
        msg = str(caught.exception)
        self.assert_no_contact_details(msg)
        self.assertIn("readback verification failed:", msg)
        self.assertIn("disabled tester was not preserved (1)", msg)
        self.assertIn("non-Karen prod tester changed (1)", msg)
        self.assertIn("inserted tester mismatch (1)", msg)
        self.assertIn("updated tester mismatch (1)", msg)

        # A production row missing from the after state must not name the tester.
        missing_after = [
            d1_row(self.UPDATE_EMAIL, 1, self.UPDATE_NAME, self.UPDATE_ORG, self.UPDATE_PHONE),
            d1_row(self.SAME_EMAIL, 1, self.SAME_NAME, self.SAME_ORG, self.SAME_PHONE),
            d1_row(self.DISABLED_EMAIL, 0, "Dan Old Probe", "Old Dan Org", None),
            d1_row(self.INSERT_EMAIL, 1, self.INSERT_NAME, self.INSERT_ORG, self.INSERT_PHONE),
            # PROD row omitted on purpose
        ]
        with self.assertRaises(kbs.D1Error) as vanished:
            kbs.verify_readback(before, missing_after, plan)
        vanished_msg = str(vanished.exception)
        self.assert_no_contact_details(vanished_msg)
        self.assertIn("previously existing tester vanished (1)", vanished_msg)
        self.assertIn("non-Karen prod tester changed (1)", vanished_msg)
        cli = kbs.cli_error_text("D1 APPLY/VERIFY FAILED", vanished.exception)
        self.assert_no_contact_details(cli)
        self.assertIn("previously existing tester vanished (1)", cli)

    def test_cli_error_text_redacts_payloads_and_keeps_safe_counts(self):
        payload = (
            f"D1 statement failed: email={self.INSERT_EMAIL} name={self.INSERT_NAME} "
            f"org={self.INSERT_ORG} phone={self.INSERT_PHONE}"
        )
        text = kbs.cli_error_text("D1 APPLY/VERIFY FAILED", kbs.D1Error(payload))
        self.assertEqual(text, "D1 APPLY/VERIFY FAILED")
        self.assert_no_contact_details(text)

        safe = kbs.D1Error(
            "readback verification failed: inserted tester mismatch (1); "
            "updated tester mismatch (1)"
        )
        text = kbs.cli_error_text("D1 APPLY/VERIFY FAILED", safe)
        self.assertIn("inserted tester mismatch (1)", text)
        self.assert_no_contact_details(text)

        plan_err = ks.ReadError(
            "planned inserts (51) exceeds limit (50); pass --allow-large-batch to override"
        )
        text = kbs.cli_error_text("PLAN CHECK FAILED, nothing written", plan_err)
        self.assertIn("planned inserts (51) exceeds limit (50)", text)

    def test_main_stdout_and_stderr_never_include_contact_details(self):
        plan, existing = self.sample_plan()
        karen_head = [list(ks.KAREN_HEADERS)]
        # Recreate the Karen rows used to build the plan so main() can replan.
        karen_rows = [
            krow(self.INSERT_EMAIL, self.INSERT_NAME, "Beta tester", self.INSERT_ORG, "", self.INSERT_PHONE),
            krow(self.UPDATE_EMAIL, self.UPDATE_NAME, "Beta tester", self.UPDATE_ORG, "", self.UPDATE_PHONE),
            krow(self.SAME_EMAIL, self.SAME_NAME, "Beta tester", self.SAME_ORG, "", self.SAME_PHONE),
            krow(self.DISABLED_EMAIL, self.DISABLED_NAME, "beta", self.DISABLED_ORG, "", self.DISABLED_PHONE),
            krow("", self.INVALID_NAME, "Beta tester"),
            krow(self.CLASH_EMAIL, self.CLASH_NAME_A, "Beta tester", self.CLASH_ORG_A),
            krow(self.CLASH_EMAIL, self.CLASH_NAME_B, "Beta tester", self.CLASH_ORG_B),
            krow(self.DONOR_EMAIL, self.DONOR_NAME, "Donor"),
        ]

        def fake_read_range(range_a1, **kwargs):
            if "A2:N2" in range_a1:
                return karen_head
            return karen_rows

        with tempfile.TemporaryDirectory() as td:
            lock_path = os.path.join(td, "beta.lock")
            stdout = io.StringIO()
            stderr = io.StringIO()
            with mock.patch.object(ks, "read_range", side_effect=fake_read_range), \
                    mock.patch.object(kbs, "fetch_beta_testers", return_value=existing), \
                    mock.patch.dict(os.environ, {"KAREN_BETA_SYNC_LOCK": lock_path}), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                rc = kbs.main([])
            self.assertEqual(rc, 0)
            combined = stdout.getvalue() + stderr.getvalue()
            self.assert_no_contact_details(combined)
            self.assertIn("to_insert:", stdout.getvalue())

            stdout = io.StringIO()
            stderr = io.StringIO()
            with mock.patch.object(ks, "read_range", side_effect=fake_read_range), \
                    mock.patch.object(kbs, "fetch_beta_testers", return_value=existing), \
                    mock.patch.dict(os.environ, {"KAREN_BETA_SYNC_LOCK": lock_path}), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                rc = kbs.main(["--json"])
            self.assertEqual(rc, 0)
            combined = stdout.getvalue() + stderr.getvalue()
            self.assert_no_contact_details(combined)
            payload = json.loads(stdout.getvalue())
            self.assertEqual(payload["mode"], "dry-run")
            self.assertEqual(payload["counts"]["to_insert"], 1)
            self.assertNotIn("to_insert", payload.keys() - {"mode", "counts"})

            # Apply path: D1 verify raises a payload that includes contact details.
            def apply_then_fail(plan_arg, **kwargs):
                raise kbs.D1Error(
                    f"D1 statement failed: {self.INSERT_EMAIL} {self.INSERT_NAME} "
                    f"{self.INSERT_ORG} {self.INSERT_PHONE}"
                )

            stdout = io.StringIO()
            stderr = io.StringIO()
            with mock.patch.object(ks, "read_range", side_effect=fake_read_range), \
                    mock.patch.object(kbs, "fetch_beta_testers", return_value=existing), \
                    mock.patch.object(kbs, "apply_plan", side_effect=apply_then_fail), \
                    mock.patch.dict(os.environ, {"KAREN_BETA_SYNC_LOCK": lock_path}), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                rc = kbs.main(["--apply"])
            self.assertEqual(rc, 4)
            combined = stdout.getvalue() + stderr.getvalue()
            self.assert_no_contact_details(combined)
            self.assertIn("D1 APPLY/VERIFY FAILED", stderr.getvalue())
            self.assertEqual(stderr.getvalue().strip(), "D1 APPLY/VERIFY FAILED")

            # Sheet exception carrying a tester email must also stay off stderr.
            stdout = io.StringIO()
            stderr = io.StringIO()
            with mock.patch.object(
                ks, "read_range", side_effect=RuntimeError(f"sheet boom {self.INSERT_EMAIL}")
            ), mock.patch.dict(os.environ, {"KAREN_BETA_SYNC_LOCK": lock_path}), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                rc = kbs.main([])
            self.assertEqual(rc, 2)
            combined = stdout.getvalue() + stderr.getvalue()
            self.assert_no_contact_details(combined)
            self.assertEqual(stderr.getvalue().strip(), "SHEET READ FAILED, nothing written")

    def test_uncaught_exception_prints_label_and_type_only(self):
        plan, existing = self.sample_plan()
        karen_head = [list(ks.KAREN_HEADERS)]
        karen_rows = [
            krow(self.INSERT_EMAIL, self.INSERT_NAME, "Beta tester", self.INSERT_ORG, "", self.INSERT_PHONE),
        ]

        def fake_read_range(range_a1, **kwargs):
            if "A2:N2" in range_a1:
                return karen_head
            return karen_rows

        def boom(*args, **kwargs):
            raise RuntimeError(
                f"planner boom {self.INSERT_EMAIL} {self.INSERT_NAME} "
                f"{self.INSERT_ORG} {self.INSERT_PHONE}"
            )

        with tempfile.TemporaryDirectory() as td:
            lock_path = os.path.join(td, "beta.lock")
            stdout = io.StringIO()
            stderr = io.StringIO()
            with mock.patch.object(ks, "read_range", side_effect=fake_read_range), \
                    mock.patch.object(kbs, "fetch_beta_testers", return_value=existing), \
                    mock.patch.object(kbs, "plan_beta_sync", side_effect=boom), \
                    mock.patch.dict(os.environ, {"KAREN_BETA_SYNC_LOCK": lock_path}), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                rc = kbs.main([])
            self.assertEqual(rc, 5)
            err = stderr.getvalue()
            out = stdout.getvalue()
            self.assert_no_contact_details(out + err)
            self.assertNotIn("planner boom", err)
            self.assertNotIn("Traceback", err)
            self.assertNotIn("Traceback", out)
            self.assertEqual(err.strip(), "UNEXPECTED ERROR: RuntimeError")
            self.assertNotIn("nothing written", err)

    def _run_apply_with(self, **patches):
        plan, existing = self.sample_plan()
        karen_head = [list(ks.KAREN_HEADERS)]
        karen_rows = [
            krow(self.INSERT_EMAIL, self.INSERT_NAME, "Beta tester", self.INSERT_ORG, "", self.INSERT_PHONE),
        ]

        def fake_read_range(range_a1, **kwargs):
            return karen_head if "A2:N2" in range_a1 else karen_rows

        with tempfile.TemporaryDirectory() as td:
            lock_path = os.path.join(td, "beta.lock")
            stdout = io.StringIO()
            stderr = io.StringIO()
            with mock.patch.object(ks, "read_range", side_effect=fake_read_range), \
                    mock.patch.object(kbs, "fetch_beta_testers", return_value=existing), \
                    mock.patch.dict(os.environ, {"KAREN_BETA_SYNC_LOCK": lock_path}), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                with contextlib.ExitStack() as stack:
                    for name, fn in patches.items():
                        stack.enter_context(mock.patch.object(kbs, name, side_effect=fn))
                    rc = kbs.main(["--apply"])
        return rc, stdout.getvalue(), stderr.getvalue()

    def test_non_d1_error_after_apply_started_says_writes_may_have_landed(self):
        leak = (
            f"boom {self.INSERT_EMAIL} {self.INSERT_NAME} "
            f"{self.INSERT_ORG} {self.INSERT_PHONE}"
        )
        started = []

        def apply_then_boom(*args, **kwargs):
            started.append(True)  # the first write has gone out
            raise RuntimeError(leak)

        def apply_ok(*args, **kwargs):
            started.append(True)

        def readback_boom(*args, **kwargs):
            raise ValueError(leak)

        for patches, typ in (
            (dict(apply_plan=apply_then_boom), "RuntimeError"),
            (dict(apply_plan=apply_ok, verify_readback=readback_boom), "ValueError"),
        ):
            del started[:]
            rc, out, err = self._run_apply_with(**patches)
            self.assertTrue(started, "apply step must have started")
            self.assertEqual(rc, 5)
            self.assertEqual(err.strip(), f"APPLY/VERIFY FAILED, writes may have landed: {typ}")
            self.assertNotIn("nothing written", err)
            self.assertNotIn("nothing written", out)
            self.assertNotIn("Traceback", err + out)
            self.assertNotIn("boom", err + out)
            self.assert_no_contact_details(out + err)

    def test_final_catch_never_claims_nothing_written(self):
        leak = f"boom {self.INSERT_EMAIL} {self.INSERT_PHONE}"

        def print_boom(*args, **kwargs):
            raise KeyError(leak)

        # print_plan raising happens outside the apply block and reaches the final catch.
        rc, out, err = self._run_apply_with(print_plan=print_boom)
        self.assertEqual(rc, 5)
        self.assertEqual(err.strip(), "UNEXPECTED ERROR: KeyError")
        self.assertNotIn("nothing written", err + out)
        self.assert_no_contact_details(out + err)

    def test_d1_http_error_keeps_status_and_reason_never_the_body(self):
        body = (
            f"email={self.INSERT_EMAIL} name={self.INSERT_NAME} "
            f"org={self.INSERT_ORG} phone={self.INSERT_PHONE}"
        ).encode()

        def raise_http(req, timeout=30):
            raise urllib.error.HTTPError(
                req.full_url, 403, "Forbidden", {}, io.BytesIO(body)
            )

        with self.assertRaises(kbs.D1Error) as caught:
            kbs.d1_query("SELECT 1", token="tok", urlopen=raise_http)
        msg = str(caught.exception)
        self.assertIn("D1 HTTP 403", msg)
        self.assertIn("Forbidden", msg)
        self.assertNotIn(body.decode(), msg)
        self.assert_no_contact_details(msg)

        cli = kbs.cli_error_text("D1 READ FAILED, nothing written", caught.exception)
        self.assertIn("D1 HTTP 403", cli)
        self.assertIn("Forbidden", cli)
        self.assert_no_contact_details(cli)

        def raise_url(req, timeout=30):
            raise urllib.error.URLError("timed out")

        with self.assertRaises(kbs.D1Error) as caught_url:
            kbs.d1_query("SELECT 1", token="tok", urlopen=raise_url)
        url_msg = str(caught_url.exception)
        self.assertEqual(url_msg, "D1 request failed: timed out")
        self.assert_no_contact_details(url_msg)

        # Through main(): a D1 read HTTP error must show status/reason, not the body.
        karen_head = [list(ks.KAREN_HEADERS)]

        def fake_read_range(range_a1, **kwargs):
            if "A2:N2" in range_a1:
                return karen_head
            return [krow("valid@example.org", "Valid", "Beta tester")]

        def fetch_http(*args, **kwargs):
            raise kbs.D1Error("D1 HTTP 401 Unauthorized")

        with tempfile.TemporaryDirectory() as td:
            lock_path = os.path.join(td, "beta.lock")
            stdout = io.StringIO()
            stderr = io.StringIO()
            with mock.patch.object(ks, "read_range", side_effect=fake_read_range), \
                    mock.patch.object(kbs, "fetch_beta_testers", side_effect=fetch_http), \
                    mock.patch.dict(os.environ, {"KAREN_BETA_SYNC_LOCK": lock_path}), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                rc = kbs.main([])
            self.assertEqual(rc, 4)
            err = stderr.getvalue()
            self.assert_no_contact_details(stdout.getvalue() + err)
            self.assertIn("D1 READ FAILED, nothing written: D1 HTTP 401 Unauthorized", err)


class TestBetaWelcomeInvites(unittest.TestCase):
    def test_build_invite_payload_matches_asnm_contract(self):
        key, payload = kbs.build_invite_payload("Vicberr13@Hotmail.com", "Vic <Test>")
        # Exact SHA-256[:32] of "vicberr13@hotmail.com" matches ASNM src/email.js
        self.assertEqual(key, "invite:f6cb8e51843d0a739e564c59e3e93395")
        self.assertEqual(payload["to"], ["vicberr13@hotmail.com"])
        self.assertEqual(payload["from"], kbs.ASNM_MAIL_FROM)
        self.assertEqual(payload["reply_to"], [kbs.ASNM_MAIL_REPLY_TO])
        self.assertEqual(payload["subject"], "You are invited to the Adaptive Sports Near Me beta")
        self.assertIn("Hi Vic <Test>,", payload["text"])
        self.assertIn("Hi Vic &lt;Test&gt;,", payload["html"])
        self.assertIn("https://adaptivesportsnearme.com", payload["text"])
        self.assertIn("vicberr13@hotmail.com", payload["text"])
        self.assertEqual(
            payload["tags"],
            [
                {"name": "brand", "value": "asnm"},
                {"name": "kind", "value": "beta-invite"},
                {"name": "env", "value": "production"},
            ],
        )

        # Blank name falls back cleanly to "Hi there,"
        _, blank_payload = kbs.build_invite_payload("alex@example.org", "")
        self.assertTrue(blank_payload["text"].startswith("Hi there,\n\n"))

    def test_invites_only_newly_inserted_and_never_existing_or_already_invited(self):
        karen_rows = [
            krow("new1@example.org", "New One", "Beta tester", "", ""),
            krow("new2@example.org", "New Two", "Beta tester", "", "Not invited"),
            krow("already@example.org", "Already Invited", "Beta tester", "", "Invited"),
            krow("existing@example.org", "Existing Tester", "Beta tester", "", ""),
            krow("updated@example.org", "Updated Name", "Beta tester", "", ""),
            krow("disabled@example.org", "Disabled Tester", "Beta tester", "", ""),
        ]
        existing = [
            d1_row("existing@example.org", 1, "Existing Tester"),
            d1_row("updated@example.org", 1, "Old Name"),
            d1_row("disabled@example.org", 0, "Disabled Tester"),
        ]
        plan = kbs.plan_beta_sync(karen_rows, existing)
        sent = []
        marked = []

        def fake_send(email, name):
            sent.append((email, name))
            return f"re_{len(sent)}"

        def fake_mark(row_num, email):
            marked.append((row_num, email))
            return True

        with tempfile.TemporaryDirectory() as td:
            ledger_path = os.path.join(td, "state", "invites.json")
            counts = kbs.send_new_tester_invites(
                plan,
                ledger_path=ledger_path,
                send_fn=fake_send,
                mark_invited=True,
                mark_fn=fake_mark,
                now_iso="2026-12-07T04:40:00.000Z",
            )
            self.assertEqual(counts, {
                "sent": 2,
                "skipped_status": 1,
                "skipped_ledger": 0,
                "failed": 0,
                "marked": 2,
                "mark_failed": 0,
            })
            self.assertEqual(sent, [("new1@example.org", "New One"), ("new2@example.org", "New Two")])
            self.assertEqual(marked, [(3, "new1@example.org"), (4, "new2@example.org")])

            # Ledger file stores SHA-256 hashes only — zero PII on disk.
            with open(ledger_path, "r", encoding="utf-8") as fh:
                raw_ledger = fh.read()
            self.assertNotIn("new1@example.org", raw_ledger)
            self.assertNotIn("New One", raw_ledger)
            parsed = json.loads(raw_ledger)
            self.assertIn(kbs.email_ledger_hash("new1@example.org"), parsed)
            self.assertIn(kbs.email_ledger_hash("new2@example.org"), parsed)

            # Second call with same plan skips both via ledger (never double-sends).
            sent.clear()
            marked.clear()
            counts2 = kbs.send_new_tester_invites(
                plan,
                ledger_path=ledger_path,
                send_fn=fake_send,
                mark_invited=True,
                mark_fn=fake_mark,
            )
            self.assertEqual(counts2["sent"], 0)
            self.assertEqual(counts2["skipped_ledger"], 2)
            self.assertEqual(counts2["skipped_status"], 1)
            self.assertEqual(sent, [])
            self.assertEqual(marked, [])

    def test_mark_karen_invited_verifies_row_before_writing(self):
        writes = []

        def fake_batch(data, mode):
            writes.append((data, mode))

        # Matching row + blank E writes Invited
        ok = kbs.mark_karen_invited(
            35,
            "vic@example.org",
            read_range_fn=lambda rng: [["Vic@Example.org", "Vic", "Beta tester", "", ""]],
            batch_fn=fake_batch,
        )
        self.assertTrue(ok)
        self.assertEqual(writes, [([{"range": "Karen!E35", "values": [["Invited"]]}], "RAW")])

        # Mismatched email refuses to write
        writes.clear()
        ok_mismatch = kbs.mark_karen_invited(
            35,
            "vic@example.org",
            read_range_fn=lambda rng: [["someoneelse@example.org", "Other", "Beta tester", "", ""]],
            batch_fn=fake_batch,
        )
        self.assertFalse(ok_mismatch)
        self.assertEqual(writes, [])

        # Already Declined refuses to overwrite
        ok_declined = kbs.mark_karen_invited(
            35,
            "vic@example.org",
            read_range_fn=lambda rng: [["vic@example.org", "Vic", "Beta tester", "", "Declined"]],
            batch_fn=fake_batch,
        )
        self.assertFalse(ok_declined)
        self.assertEqual(writes, [])

    def test_send_resend_invite_strips_http_error_body(self):
        secret_body = b'{"message":"bad address secret.person@example.test"}'

        def raise_http(req, timeout=20):
            raise urllib.error.HTTPError(req.full_url, 422, "Unprocessable Entity", {}, io.BytesIO(secret_body))

        with self.assertRaises(kbs.InviteError) as caught:
            kbs.send_resend_invite("secret.person@example.test", "Secret Person", api_key="re_test", urlopen=raise_http)
        msg = str(caught.exception)
        self.assertIn("Resend HTTP 422", msg)
        self.assertNotIn("secret.person@example.test", msg)
        self.assertNotIn("Secret Person", msg)

    def test_main_dry_run_never_sends_and_missing_resend_key_fails_before_d1_write(self):
        karen_head = [list(ks.KAREN_HEADERS)]
        karen_rows = [krow("new.tester@example.test", "New Tester", "Beta tester", "", "")]

        def fake_read(rng):
            return karen_head if "A2:N2" in rng else karen_rows

        d1_applied = []
        sent_called = []

        with tempfile.TemporaryDirectory() as td:
            lock_path = os.path.join(td, "beta.lock")
            ledger_path = os.path.join(td, "invites.json")

            # 1) Dry run with --send-invites prints invites_planned count only, sends nothing
            stdout, stderr = io.StringIO(), io.StringIO()
            with mock.patch.object(ks, "read_range", side_effect=fake_read), \
                    mock.patch.object(kbs, "fetch_beta_testers", return_value=[]), \
                    mock.patch.object(kbs, "send_resend_invite", side_effect=lambda *a, **k: sent_called.append(a)), \
                    mock.patch.dict(os.environ, {"KAREN_BETA_SYNC_LOCK": lock_path, "KAREN_BETA_INVITE_LEDGER": ledger_path}, clear=False), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                rc = kbs.main(["--send-invites"])
            self.assertEqual(rc, 0)
            self.assertIn("invites_planned:             1", stdout.getvalue())
            self.assertNotIn("new.tester@example.test", stdout.getvalue() + stderr.getvalue())
            self.assertEqual(sent_called, [])

            # 2) --apply --send-invites without RESEND_API_KEY fails fast BEFORE D1 write
            stdout, stderr = io.StringIO(), io.StringIO()
            env = {k: v for k, v in os.environ.items() if k != "RESEND_API_KEY"}
            env["KAREN_BETA_SYNC_LOCK"] = lock_path
            env["KAREN_BETA_INVITE_LEDGER"] = ledger_path
            with mock.patch.object(ks, "read_range", side_effect=fake_read), \
                    mock.patch.object(kbs, "fetch_beta_testers", return_value=[]), \
                    mock.patch.object(kbs, "apply_plan", side_effect=lambda p: d1_applied.append(p)), \
                    mock.patch.dict(os.environ, env, clear=True), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                rc = kbs.main(["--apply", "--send-invites"])
            self.assertEqual(rc, 6)
            self.assertEqual(d1_applied, [])
            self.assertIn("INVITE CONFIG FAILED, nothing written: RESEND_API_KEY is not set", stderr.getvalue())
            self.assertNotIn("new.tester@example.test", stdout.getvalue() + stderr.getvalue())

            # 3) --apply --send-invites with RESEND_API_KEY inserts, verifies, sends once, prints counts only
            stdout, stderr = io.StringIO(), io.StringIO()
            after_d1 = [d1_row("new.tester@example.test", 1, "New Tester")]
            fetch_calls = [[], after_d1]
            with mock.patch.object(ks, "read_range", side_effect=fake_read), \
                    mock.patch.object(kbs, "fetch_beta_testers", side_effect=lambda: fetch_calls.pop(0)), \
                    mock.patch.object(kbs, "apply_plan", side_effect=lambda p: d1_applied.append(p)), \
                    mock.patch.object(kbs, "send_resend_invite", side_effect=lambda e, n: (sent_called.append((e, n)) or "re_ok_1")), \
                    mock.patch.dict(os.environ, {
                        "KAREN_BETA_SYNC_LOCK": lock_path,
                        "KAREN_BETA_INVITE_LEDGER": ledger_path,
                        "RESEND_API_KEY": "re_test_key",
                    }), \
                    contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                rc = kbs.main(["--apply", "--send-invites"])
            self.assertEqual(rc, 0)
            self.assertEqual(len(d1_applied), 1)
            self.assertEqual(sent_called, [("new.tester@example.test", "New Tester")])
            self.assertIn("invites: sent=1 skipped_status=0 skipped_ledger=0 failed=0", stdout.getvalue())
            self.assertNotIn("new.tester@example.test", stdout.getvalue() + stderr.getvalue())
            self.assertNotIn("New Tester", stdout.getvalue() + stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
