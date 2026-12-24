# Theorems checked with Z3 in the test suite

| Name | Formula | Test | Last result |
|---|---|---|---|
| Shipyard: "holds" | `verdict = holds ⇒ tonnage known ∧ length ∧ fullness ∧ tonnage within 10%` | `tests/naval/shipyard-verdict-z3.test.ts` | proved (24 Dec 2026) |
| Shipyard: "roughly" | `verdict = roughly ⇒ tonnage known ∧ length ∧ fullness ∧ tonnage within 20%` | same | proved (24 Dec 2026) |
| Shipyard: no tonnage | `¬tonnage known ⇒ verdict = unverified` | same | proved (24 Dec 2026) |
| Shipyard, guard removed on purpose | `verdict = holds ∧ ¬length` | same | counterexample found, as it should (24 Dec 2026) |
