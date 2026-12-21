# Route alternatives (prompt 27, Part A.7)

Flag: `route_alternatives` (off by default). When on, a **Route options** button in the top bar opens a drawer for the departure and arrival ports already chosen.

## Where the routes come from

All routes come from the existing sea router (`src/routing/maritimeSeaRouter.ts`, Eurostat Marnet through `searoute-ts`):

1. The router's own shortest route.
2. Up to two more: the same router asked to avoid one passage the first route used (`blockedPassages`). Passages are tried in this order: Suez, Panama, Bab el-Mandeb, Gibraltar, Turkish Straits, Hormuz, Malacca, Sunda, Dover, Kiel, Corinth, Magellan.

An alternative is kept only when the router returns a Marnet path that no longer lists the avoided passage and is not the same route again. A short coastal route that passes no canal or main strait has no alternatives, and the drawer says so. Nothing is drawn by hand.

`ComputedSeaRoute` now carries `searoutePassages` (the passage ids of the Marnet path) and the route worker passes `blockedPassages` through.

## Time and the rule check

- Time is distance divided by the speed the user set (the speed override, or the chosen ship's service speed). With no speed, the drawer shows no time.
- Each route goes through the existing Z3 rule check (`proveMaritimeSafetyRules`, real Z3 WebAssembly, fail-closed) with the chosen ship, the user's speed and a wave height the user enters. The check does not run until both a speed and a wave height are there.
- A route reads **Rules met** only on a Z3 SAT verdict. UNSAT shows the broken rules; anything else (no ship, missing ship data, solver timeout) reads **Could not be verified**.
