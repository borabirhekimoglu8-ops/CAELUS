# White-Label Across the App — Company Colour & Co-Brand Logo (Prompt 27 / Part A.5)

- **Feature flag:** `company_white_label` (default `false` in `src/domain/flags/featureFlags.ts`; flip in KV `CAELUS_FLAGS` or via `?flags=company_white_label`).
- **Sacred Logo Compliance (`AGENTS.md` Rule #2):** The CAELUS 3-crescent emblem (`/brand/caelus-logo.svg`) and `"CAELUS"` wordmark are **never replaced, altered, or redrawn**. The member's company logo sits **next to** the CAELUS logo in the application header.

## Problem
Companies already configure their `brand_color`, `accent_color`, and company logo in Fleet Studio (`CompanyWorkspace.tsx`), but those brand cues stay confined to the company profile card rather than carrying across the app shell for signed-in company members.

## Free, Keyless Data Source
Zero new APIs, zero new D1 tables, zero external services:
- Reuses existing authenticated company endpoints `GET /api/v1/auth/me`, `GET /api/v1/companies/:cid`, and `GET /api/v1/companies/:cid/logo` (`src/data/companyApi.ts`).
- Synchronises live with `CompanyWorkspace.tsx` via an in-memory pub-sub store (`activeCompanyBrandStore`).

## Design
- **Pure theme engine (`src/domain/company/whiteLabelTheme.ts`):**
  - Strictly validates hex colours (`/^#[0-9a-fA-F]{6}$/`) before touching CSS custom properties (prevents malformed CSS injection).
  - Computes WCAG-accessible foreground (`#FFFFFF` vs `#040B14`) via relative luminance.
  - Applies `--caelus-company-brand`, `--caelus-company-accent`, `--caelus-company-brand-fg` and `data-company-whitelabel="true"` on `document.documentElement` when an active company has a valid colour; clears cleanly on sign-out or when the flag is off.
- **Co-brand header badge (`src/components/brand/CompanyCoBrandBadge.tsx`):**
  - Renders adjacent to `<button data-testid="header-caelus-logo">` inside `TopTelemetryBar.tsx` only when `company_white_label` is enabled and the user belongs to a company.
  - Displays the company's uploaded logo (with safe fallback when no logo is uploaded or if image load fails), company short code / legal name, and a 3 px square brand-colour stripe (`0px` corners).
- **App shell boot (`src/App.tsx`):**
  - When `company_white_label` is enabled, silently checks `companyApi.me()` once on boot (skipping in jsdom unless already published to `activeCompanyBrandStore`) and loads the first company's detail & logo URL without blocking initial render.

## Risks & Mitigations
- **Logo rule violation:** Enforced by component separation and Playwright E2E assertions verifying `/brand/caelus-logo.svg` remains visible and unchanged alongside `header-company-cobrand`.
- **Invalid/unreadable colours:** Strict 6-digit hex allowlist + WCAG luminance foreground calculation guarantees contrast.
- **Default visual stability:** Flag defaults to `false`, producing zero DOM or visual diff on `main`.
