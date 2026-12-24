/** How long a document in the vault still holds, from the date the user wrote and nothing else. */
const DAY_MS = 86_400_000;
const NO_DATE = Number.MAX_SAFE_INTEGER;

/** Whole days from today to the last day a document holds; null when no usable date was written. */
export function daysLeft(validUntil: string, now: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(validUntil);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const end = Date.UTC(y, mo - 1, d);
  // 31 February would roll over into March; such a date is no date.
  if (new Date(end).getUTCDate() !== d || new Date(end).getUTCMonth() !== mo - 1) return null;
  return Math.round((end - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS);
}

/** The document that ends first comes first; those without a date come last. */
export const byExpiry = <T extends { readonly valid_until: string }>(documents: readonly T[], now: Date) =>
  documents
    .map((document) => ({ document, left: daysLeft(document.valid_until, now) }))
    .sort((a, b) => (a.left ?? NO_DATE) - (b.left ?? NO_DATE));
