/** Motor/kanıt katmanı için DOM'suz tr-TR sayı biçimleri (ui/primitives React'e bağlı olduğundan ayrı). */

export const nInt = (n: number): string =>
  Number.isFinite(n) ? Math.round(n).toLocaleString('tr-TR') : '—';

export const nDec = (n: number, digits = 1): string =>
  Number.isFinite(n)
    ? n.toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : '—';

export const nEur = (n: number): string => (Number.isFinite(n) ? `${nInt(n)} €` : '—');

export const nSignedEur = (n: number): string =>
  !Number.isFinite(n) ? '—' : n < 0 ? `−${nInt(Math.abs(n))} €` : `${nInt(n)} €`;

export const nPct = (n: number, digits = 1): string => (Number.isFinite(n) ? `%${nDec(n, digits)}` : '—');

export const round1 = (n: number): number => Math.round(n * 10) / 10;
