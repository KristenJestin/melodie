#!/usr/bin/env python3
"""Red when a flaw is accepted without a reason or without an end date. The tools refuse it again once
the date has passed, but both take an entry that has none.

    accepted.py <deny.toml> <osv-scanner.toml>...

An osv-scanner.toml that does not exist accepts nothing.
"""

import datetime
import os
import sys
import tomllib


def read(path):
    with open(path, "rb") as file:
        return tomllib.load(file)


def is_date(value):
    if isinstance(value, datetime.date):
        return True
    try:
        return bool(datetime.date.fromisoformat(value))
    except (TypeError, ValueError):
        return False


deny, *beside = sys.argv[1:]
entries = [(deny, entry, "expiry") for entry in read(deny).get("advisories", {}).get("ignore", [])]
for osv in filter(os.path.exists, beside):
    for key in ("IgnoredVulns", "PackageOverrides"):
        entries += [(osv, entry, "effectiveUntil") for entry in read(osv).get(key, [])]

failed = False
for path, entry, date in entries:
    fields = entry if isinstance(entry, dict) else {"id": entry}
    name = fields.get("id") or fields.get("crate") or fields.get("name")
    if not fields.get("reason") or not is_date(fields.get(date)):
        print(f"{path}: {name} is accepted without a `reason` or without a date in `{date}`", file=sys.stderr)
        failed = True
sys.exit(failed)
