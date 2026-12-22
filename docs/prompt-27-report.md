# Prompt 27 report (Neon: interface and radical features)

Prompt file: `prompts-26-27/27-neon-arayuz-ve-radikal-ozellikler.md`. The Gemini sessions stopped
with "User location is not supported for the API use" (Google's location check), so the rest of
Part A and all of Part B were built in Claude Code, one PR per item, each behind its own flag
(off by default) with a design or feature doc, tests and a Storybook story.

Lighthouse CI measures `/` and `/#/fleet` with the default flags (performance ≥ 70, accessibility
≥ 90). Every new screen below is behind a flag that is off by default, so the Lighthouse job of
each PR passed but did not render the new screen; scores for the new screens come once their flag
is switched on.

## Part A

| Item | PR | Merged | Flag |
| --- | --- | --- | --- |
| A.1 Profile completeness (22.6) | #150 | yes (19 Dec) | none (always on) |
| A.2 Compare mode | #186 | yes | `compare_mode` |
| A.3 Saved filters | #188 | yes | `saved_filters` |
| A.4 Night city lights (NASA GIBS VIIRS) | #195 | yes | `night_city_lights` |
| A.5 White-label app shell | #197 | yes | `company_white_label` |
| A.6 Fuel and emissions screen | #198 | yes | `fuel_emissions` |
| A.7 Route alternatives with the Z3 rule check | #199 | yes | `route_alternatives` |
| A.8 Damage or rust note from a photo (Gemma 4 vision; the model card lists image input) | #200 | yes | `photo_damage_note` |
| A.9 Ship chat, tasks and activity feed | #201 (landed in #206) | yes | `ship_collab` |
| A.10 One-click agency request | #202 | yes | `agency_one_click` |

## Part B (prompt 24 ideas)

| Item | PR | Merged | Flag |
| --- | --- | --- | --- |
| B.1 / 24.1 The ship speaks for itself | #203 | yes | `ship_voice` |
| B.2 / 24.2 Self-preparing fleet | #214 | yes | `fleet_drafts` |
| B.3 / 24.5 Crisis room | #206 | yes | `crisis_room` |
| B.4 / 24.6 Captain voice mode | #205 | yes | `captain_voice` |
| B.5 / 24.7 Public verified fleet showcase | #213 | yes | `public_showcase` |
| B.6 / 24.8 Scenario simulator (closure: wait or sail round) | #211 | yes | `scenario_simulator` |
| B.7 / 24.9 AR ship on a table (WebXR, 3D fallback) | #207 | yes | `ar_table` |

CI repairs found on the way: #208 (npm audit gate: exceljs's unzipper lifted to the patched
0.12.5 after GHSA-2756-j7rr-9464) and #209 (flaky 24 h trail test now waits for the map source).

## Stopped or partly done, with the reason

- **B.2 route proposals:** not built. The app knows a ship's AIS destination but not the departure
  port of its next leg, and the route tools need both. Certificate renewals and agency requests are
  built. Needs voyages stored per ship first.
- **B.5 verification depth:** a value is shown only when its field source is `official` (filled in
  CAELUS from the official IMO record). The server does not fetch the record again when the page is
  served; re-checking on save would call three outside services per ship. The page says where the
  values come from.
- **B.3 crisis room storage:** incidents and the timeline stay in the browser (localStorage). Moving
  them to D1 so the whole company shares them is an owner decision.
- **B.4 captain voice mode:** uses the browser's Web Speech API. Whether recognition works offline
  depends on the browser; the screen says which.
- **Owner decisions (from prompts 17–27), decided on 22 December 2026:**
  - **18.7 pnpm monorepo:** postponed. Moving to workspaces would change the paths and CI of every
    open PR and would add pnpm as a new tool.
  - **Chinese (ZH) interface language:** not added for now. The four active languages (TR, EN, EL,
    FR) fit the Aegean and Mediterranean market, and a fifth would need every string translated.
  - **`test/visual-red-proof` branch:** the visual red proof (25.K1) is done; the branch is to be
    deleted once the owner confirms the delete. Its last commit is `fb62b933`.
  - **17.2–17.5 skill installs:** skipped. They are optional installs on the owner's own machine,
    and the repo already carries its own design skills
    (`caelus-design-system`, `caelus-design-inspiration`).
  - **`wasm-bindgen` in #194:** kept. `crates/caelus_calc_wasm` needs it.
  - **B.3 crisis room storage:** stays in the browser until the crisis room is used by a team; then
    it moves to D1.

## Merge note

The open PRs were chained so that one CI round covered them all. #201 (A.9) could not be merged
because another PR (#212) had just landed on main; #206 (B.3), which contained #201's branch, was
then merged and brought A.9 with it. #201 was closed as included. Every later PR was merged only
when merging main into it left its tested tree unchanged.
