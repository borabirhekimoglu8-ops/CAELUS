# Compare Mode — Two Ships or Two Ports Side by Side (Prompt 27 / Part A.2)

- **Feature flag:** `compare_mode` (default `false` in `src/domain/flags/featureFlags.ts`; flip in KV `CAELUS_FLAGS` or via `?flags=compare_mode`).
- **Bundle impact:** UI drawer (`src/components/compare/CompareDrawer.tsx`) is dynamically imported via `React.lazy` so the main entry bundle remains `<= 250 KB` gzip.

## Problem
Operators regularly compare two candidate vessels (dimensions, tonnage, build year, flag, class, source provenance) or two candidate ports of call (authority, PSC regime, ECA status, entry requirement counts, IMF PortWatch daily call estimates) before nominating a vessel or fixing a call. Switching back and forth between single-entity screens hides differences and drops provenance.

## Free, Keyless Data Sources
Zero new external services, zero paid keys, zero new Cloudflare resources:
- **Ships:** Reuses the user's real fleet records (`fleetVaultStore`) and the existing keyless `/api/v1/fleet/imo/:imo/identity` endpoint (Wikidata / USCG PSIX / Digitraffic AIS, validated via `VesselIdentityReplySchema`).
- **Ports:** Reuses the existing keyless `/api/ports` UN/LOCODE index, `/api/v1/port-entry/requirements` (authority, PSC regime, ECA verdict, rule summary), and `/api/v1/ports/activity` (IMF PortWatch satellite AIS estimate, explicitly labelled as an estimate).

## Design
- Pure model in `src/domain/compare/compareModels.ts` builds aligned comparison rows (`buildShipComparisonRows`, `buildPortComparisonRows`). Every single value carries a `TrustEvidenceChain` (rendered with the shared `TrustDot`) and its source label.
- Unknown or missing values are never fabricated or filled with defaults; they render explicitly as localized `"bilinmiyor"` with a grey `TrustDot` (`isUnknown: true`).
- Shared presentational component `src/components/compare/CompareTable.tsx` uses the CAELUS design system (`src/styles/tokens.css`, sapphire + gold accents, `0px` square corners, tabular numerals) and ships with Storybook stories (`src/stories/CompareTable.stories.tsx`).
- Lazy-loaded drawer `src/components/compare/CompareDrawer.tsx` opens from a flag-gated header button (`compare_mode`), lets the user toggle between **Ships** and **Ports**, swap sides, clear slots, select from real fleet/ports, or look up by 7-digit IMO / 5-char UN/LOCODE.

## Risks & Mitigations
- **Bundle growth:** `CompareDrawer` is lazy-loaded and imports no 3D/map/WASM libraries (`WebGLRenderer <= 1` preserved).
- **Default visual stability:** Flag defaults to `false`, so default screens have zero visual diff until enabled.
- **Misleading estimates:** IMF PortWatch daily call figures are explicitly marked `isEstimate: true` (grey `TrustDot`) and carry their attribution URL (`https://portwatch.imf.org`).
- **Offline / API error:** If a live lookup fails, only real local fields (if any) are shown and unavailable fields remain `"bilinmiyor"`.
