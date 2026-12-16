# GNSS interference candidates from AIS anomalies — feasibility (prompt 13, Track B3)

Measured by GitHub Actions run 49787310939 (16 Dec 2026, ~11:36–11:40 UTC, `scripts/probe-research-bc.mjs`). Output is a **candidate** map only: AIS anomalies have other causes too (bad transponders, wrong time stamps, rounding).

## Recommendation

**Go, as a batch job over a longer window.** The method works on keyless AIS with no new dependency. One 3-minute sample is far too small to show a pattern, so the next step is to run the same counts every hour for a week and publish hex cells with counts, time window and method.

## Method

From two snapshots of the same feed taken 3 minutes apart:

1. **Implied speed jump:** the same MMSI moving more than 0.5 nm at an implied speed over 60 kn between its two reports.
2. **Reported speed over 60 kn** (ignoring 102.3, the "not available" value).
3. **Stacking:** 3 or more vessels on the same point (4-decimal rounding), the "many ships snapped to one spot" pattern.

The plausibility rejects that PR 105's filter counts can be added as a fourth signal in the batch version.

## Measured sample (Fintraffic Digitraffic, keyless, Finnish waters)

| Signal | Count |
|---|---|
| Vessels per snapshot | 869 (snapshot 157 ms, 0.3 MB gzip) |
| Same MMSI in both snapshots with a newer report | 472 |
| Implied speed over 60 kn | 2, both in the 1° cell 60°N 27°E (eastern Gulf of Finland) |
| Reported speed over 60 kn | 3 |
| Points with 3 or more vessels | 0 |

Two jumps in one cell out of 472 pairs is not enough to call anything. It is only a sign that the method finds something in the eastern Gulf of Finland and should be watched over a week before any cell is shown.

## Output plan

- H3-style hex cells (or 0.5° cells, no new dependency), each with count, time window, signals used and "aday" (candidate) label.
- Runs in GitHub Actions on a schedule, never in the Worker; result published as a small JSON release asset like the sea layer packs.

## Licences

- Digitraffic AIS: CC BY 4.0, credit Fintraffic / digitraffic.fi.
- Other keyless AIS feeds already used by CAELUS can be added the same way. AISStream is not used (prompt 13 list).

## What is not measured

- False alarm rate: **ölçülemedi** without a known jamming event to compare against.
- Coverage outside Finnish waters: this run used Digitraffic only.
