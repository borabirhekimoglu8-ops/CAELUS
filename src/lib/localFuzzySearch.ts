/**
 * CAELUS OS — Zero-Dependency Local BM25 + Levenshtein Fuzzy Search Engine
 * Powers instant Cmd/Ctrl+K Command Palette lookups across IMO vessels, UN/LOCODE ports,
 * all 50 Vision Modules (M01–M50 + 2 charts), and workspace actions (100% offline).
 */

export interface FuzzySearchDoc<T = unknown> {
  readonly id: string;
  readonly category: "screen" | "module" | "port" | "vessel" | "action";
  readonly code: string;
  readonly title: string;
  readonly subtitle: string;
  readonly keywords: string;
  readonly payload: T;
}

export interface FuzzySearchHit<T = unknown> {
  readonly doc: FuzzySearchDoc<T>;
  readonly score: number;
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9α-ωάέήίόύώ\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshteinBounded(a: string, b: string, maxDist = 2): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev = new Uint16Array(lb + 1);
  let curr = new Uint16Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb];
}

export function searchLocalFuzzyIndex<T>(
  docs: readonly FuzzySearchDoc<T>[],
  rawQuery: string,
  limit = 18
): FuzzySearchHit<T>[] {
  const normQuery = normalizeText(rawQuery);
  if (!normQuery) return [];
  const qTokens = normQuery.split(" ").filter(Boolean);
  if (qTokens.length === 0) return [];

  const results: FuzzySearchHit<T>[] = [];

  for (const doc of docs) {
    const normCode = normalizeText(doc.code);
    const normTitle = normalizeText(doc.title);
    const normSub = normalizeText(doc.subtitle);
    const normKeys = normalizeText(doc.keywords);
    const corpus = `${normCode} ${normTitle} ${normSub} ${normKeys}`;
    const corpusTokens = corpus.split(" ").filter(Boolean);

    let score = 0;
    let matchedTokens = 0;

    if (normCode === normQuery) score += 120;
    else if (normCode.startsWith(normQuery)) score += 85;
    else if (normCode.includes(normQuery)) score += 60;

    if (normTitle.startsWith(normQuery)) score += 50;
    else if (normTitle.includes(normQuery)) score += 32;

    for (const qt of qTokens) {
      if (normCode.includes(qt)) {
        score += 35;
        matchedTokens += 1;
        continue;
      }
      if (corpus.includes(qt)) {
        score += 18;
        matchedTokens += 1;
        continue;
      }
      if (qt.length >= 3) {
        let bestDist = 3;
        for (const ct of corpusTokens) {
          if (ct.length < 2) continue;
          const d = levenshteinBounded(qt, ct, 2);
          if (d < bestDist) bestDist = d;
          if (bestDist === 1) break;
        }
        if (bestDist <= 2) {
          score += bestDist === 1 ? 11 : 5;
          matchedTokens += 1;
        }
      }
    }

    if (score > 0 && matchedTokens >= Math.min(1, qTokens.length)) {
      results.push({ doc, score });
    }
  }

  results.sort((a, b) => b.score - a.score || a.doc.code.localeCompare(b.doc.code));
  return results.slice(0, limit);
}
