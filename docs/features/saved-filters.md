# Saved Filters — Per-User Named Filters in D1 (Prompt 27 / Part A.3)

- **Feature flag:** `saved_filters` (default `false` in `src/domain/flags/featureFlags.ts`; flip in KV `CAELUS_FLAGS` or via `?flags=saved_filters`).
- **D1 migration:** `db/d1/0014_saved_filters.sql` (`0013` is reserved by PR #185 `0013_ais_history.sql`).
- **Bundle impact:** `SavedFiltersBar` is lazy-loaded via `React.lazy` where mounted, so the main entry bundle stays `<= 250 KB` gzip.

## Problem
Operators regularly apply the same filter combinations on maritime views (for example a specific strait + queue role + search text in Straits Traffic, or a regulatory section + keyword in Market Watch). Re-entering them on every session wastes time and invites inconsistent monitoring.

## Free, Keyless Data Source & Storage
Zero new external services, zero paid keys, zero new Cloudflare resources:
- Uses the existing Cloudflare D1 binding (`DB` / `caelus-db`) via numbered migration `db/d1/0014_saved_filters.sql` (`saved_filters`: `id`, `user_id`, `screen`, `name`, `query_json`, `created_utc`).
- Uses the existing company ecosystem cookie session (`requireUser` and `assertSameOrigin` in `functions/api/v1/company/_auth.ts`).

## Design
- **Shared Zod contract (`src/contracts/savedFiltersApi.ts`):** Validates request bodies on the Worker and API responses on the browser client. Enforces `screen` in `['fleet', 'straits', 'ports', 'market']`, trimmed `name` (1–80 chars), flat/bounded `query` JSON object (`<= 4096` UTF-8 bytes), and `MAX_SAVED_FILTERS_PER_USER = 20`.
- **Edge API (`functions/api/v1/saved-filters/router.ts`):**
  - `GET /api/v1/saved-filters[?screen=...]`: returns `{ ok: true, filters, limit: 20, totalCount }` for the signed-in user only.
  - `POST /api/v1/saved-filters`: enforces `assertSameOrigin`, `requireUser`, Zod schema, and `COUNT(*) < 20` per `user_id` (returns `409 SAVED_FILTER_LIMIT_REACHED` when full).
  - `DELETE /api/v1/saved-filters/:id`: enforces `assertSameOrigin`, `requireUser`, and `WHERE id = ? AND user_id = ?` (returns `404 SAVED_FILTER_NOT_FOUND` for missing or other users' rows).
- **UI (`src/components/filters/SavedFiltersBar.tsx`):** Square `0px` toolbar matching `src/styles/tokens.css`, showing saved filter chips for the active screen, click-to-apply, delete button, save-current-filter input, and `N / 20` counter. Signed-out visitors receive an honest sign-in notice rather than fake local data. Mounted behind `saved_filters` in `StraitsTrafficView` and `MarketWatchView`.

## Risks & Mitigations
- **Cross-user access:** Every query filters strictly by authenticated `user_id`; delete returns 404 (never reveals existence of another user's filter ID).
- **Storage abuse:** Hard cap of 20 filters per user and 4096 bytes per `query_json` enforced both in Zod and in the Worker.
- **Default visual stability:** Flag defaults to `false`, leaving default screens unchanged.
