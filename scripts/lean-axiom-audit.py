#!/usr/bin/env python3
"""Checks the real output of `#print axioms` in verification/lean4/CaelusMaritime/AxiomAudit.lean.

The gate binary prints "sorry_count":0 and "axioms_clean":true as fixed text, so those fields
cannot catch a regression. This script reads what Lean itself reports for every audited theorem:

  * no theorem may depend on `sorryAx`;
  * Invariants theorems may use only Lean's standard axioms (propext, Classical.choice, Quot.sound);
  * KernelGate theorems are documented as zero-axiom, so they may depend on no axiom at all;
  * every `#print axioms` line must produce exactly one answer.

Usage: lake env lean CaelusMaritime/AxiomAudit.lean | python3 scripts/lean-axiom-audit.py <AxiomAudit.lean>
Offline: reads stdin and one local file only.
"""
import re
import sys

STANDARD = {"propext", "Classical.choice", "Quot.sound"}


def main() -> int:
    audit_src = open(sys.argv[1], encoding="utf-8").read()
    expected = re.findall(r"^#print axioms\s+(\S+)", audit_src, flags=re.M)
    out = sys.stdin.read()

    found: dict[str, set[str]] = {}
    for m in re.finditer(r"'([^']+)' depends on axioms: \[([^\]]*)\]", out):
        found[m.group(1)] = {a.strip() for a in m.group(2).split(",") if a.strip()}
    for m in re.finditer(r"'([^']+)' does not depend on any axioms", out):
        found[m.group(1)] = set()

    errors = []
    for name in expected:
        if name not in found:
            errors.append(f"{name}: no #print axioms answer in Lean output")
            continue
        axioms = found[name]
        if "sorryAx" in axioms:
            errors.append(f"{name}: depends on sorryAx")
        elif name.startswith("CaelusKernelGate.") and axioms:
            errors.append(f"{name}: documented zero-axiom but depends on {sorted(axioms)}")
        elif axioms - STANDARD:
            errors.append(f"{name}: non-standard axioms {sorted(axioms - STANDARD)}")

    print(f"lean-axiom-audit: {len(expected)} theorems audited, {len(errors)} problem(s)")
    for e in errors:
        print(f"::error::{e}")
    return 1 if errors or not expected else 0


if __name__ == "__main__":
    sys.exit(main())
