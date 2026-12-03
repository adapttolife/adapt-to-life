#!/usr/bin/env python3
"""Unit tests for karen_beta_sync.py. No network.

Run: python3 -m unittest scripts/crm/test_karen_beta_sync.py
"""
import io
import json
import os
import sys
import tempfile
import unittest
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


if __name__ == "__main__":
    unittest.main()
