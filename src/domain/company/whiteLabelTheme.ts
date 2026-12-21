/**
 * Prompt 27 (Part A.5): company white-label theme engine & shared store across the app shell.
 *
 * Applies the company's validated `brand_color` / `accent_color` and co-brand logo URL next to
 * the untouched CAELUS emblem (`AGENTS.md` Rule #2: CAELUS logo is never replaced or altered).
 */

export interface CompanyWhiteLabelBrand {
  readonly companyId: string;
  readonly legalName: string;
  readonly shortCode: string | null;
  readonly brandColor: string | null;
  readonly accentColor: string | null;
  readonly logoUrl: string | null;
}

const HEX6_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeBrandHex(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!HEX6_RE.test(trimmed)) return null;
  return trimmed.toUpperCase();
}

/** WCAG 2.1 relative luminance foreground choice (`#FFFFFF` on dark colours, `#040B14` on light). */
export function pickAccessibleForeground(hex: string): '#FFFFFF' | '#040B14' {
  const norm = normalizeBrandHex(hex);
  if (!norm) return '#FFFFFF';
  const r = parseInt(norm.slice(1, 3), 16) / 255;
  const g = parseInt(norm.slice(3, 5), 16) / 255;
  const b = parseInt(norm.slice(5, 7), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.36 ? '#040B14' : '#FFFFFF';
}

export interface WhiteLabelCssVars {
  readonly '--caelus-company-brand'?: string;
  readonly '--caelus-company-accent'?: string;
  readonly '--caelus-company-brand-fg'?: '#FFFFFF' | '#040B14';
}

export function computeWhiteLabelCssVars(brand: CompanyWhiteLabelBrand | null): WhiteLabelCssVars {
  if (!brand) return {};
  const primary = normalizeBrandHex(brand.brandColor);
  const accent = normalizeBrandHex(brand.accentColor) ?? primary;
  if (!primary && !accent) return {};
  const effective = primary ?? accent!;
  return {
    '--caelus-company-brand': effective,
    '--caelus-company-accent': accent ?? effective,
    '--caelus-company-brand-fg': pickAccessibleForeground(effective),
  };
}

const WHITE_LABEL_VAR_KEYS = [
  '--caelus-company-brand',
  '--caelus-company-accent',
  '--caelus-company-brand-fg',
] as const;

export function clearWhiteLabelFromDom(root?: HTMLElement | null): void {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!el) return;
  for (const key of WHITE_LABEL_VAR_KEYS) {
    el.style.removeProperty(key);
  }
  el.removeAttribute('data-company-whitelabel');
}

export function applyWhiteLabelToDom(
  brand: CompanyWhiteLabelBrand | null,
  root?: HTMLElement | null
): void {
  const el = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!el) return;
  const vars = computeWhiteLabelCssVars(brand);
  const entries = Object.entries(vars) as Array<[string, string | undefined]>;
  if (!brand || entries.length === 0) {
    clearWhiteLabelFromDom(el);
    return;
  }
  for (const [k, v] of entries) {
    if (v) el.style.setProperty(k, v);
  }
  el.setAttribute('data-company-whitelabel', 'true');
}

// Lightweight pub-sub store so Fleet Studio (CompanyWorkspace) updates propagate live to App shell.
type BrandListener = (brand: CompanyWhiteLabelBrand | null) => void;
let currentBrand: CompanyWhiteLabelBrand | null = null;
const listeners = new Set<BrandListener>();

export const activeCompanyBrandStore = {
  get(): CompanyWhiteLabelBrand | null {
    return currentBrand;
  },
  set(next: CompanyWhiteLabelBrand | null): void {
    currentBrand = next;
    for (const fn of listeners) fn(next);
  },
  subscribe(listener: BrandListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
