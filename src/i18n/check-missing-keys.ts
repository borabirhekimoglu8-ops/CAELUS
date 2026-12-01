/**
 * CAELUS OS · Dalga 2 · i18n CI Eksik Anahtar, Yer Tutucu ve Jargon Denetleyicisi
 *
 * Tüm 4 dil sözlüğü (tr.json, en.json, el.json, fr.json) arasında:
 *   1) %100 anahtar eşitliği (0 eksik, 0 fazla anahtar),
 *   2) 0 boş çeviri değeri,
 *   3) `{{degisken}}` interpolasyon değişken eşitliği,
 *   4) 0 yasaklı teknik jargon (`findForbiddenJargon`)
 * doğrulaması yapar.
 */

import trDict from '../locales/tr.json';
import enDict from '../locales/en.json';
import elDict from '../locales/el.json';
import frDict from '../locales/fr.json';
import { findForbiddenJargon } from '../utils/jargonGuard';

export interface I18nCompletenessReport {
  ok: boolean;
  referenceLocale: 'tr';
  totalKeys: number;
  localesChecked: ('tr' | 'en' | 'el' | 'fr')[];
  missingKeysByLocale: Record<string, string[]>;
  extraKeysByLocale: Record<string, string[]>;
  emptyValuesByLocale: Record<string, string[]>;
  placeholderMismatches: Array<{ locale: string; key: string; expected: string[]; actual: string[] }>;
  forbiddenJargonHits: Array<{ locale: string; key: string; hits: string[] }>;
}

export function flattenDictionary(
  obj: Record<string, unknown>,
  prefix = ''
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenDictionary(v as Record<string, unknown>, fullKey));
    } else {
      out[fullKey] = String(v ?? '');
    }
  }
  return out;
}

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{\{([a-zA-Z0-9_]+)\}\}/g) ?? [];
  return Array.from(new Set(matches)).sort();
}

export function validateI18nDictionaries(
  dicts: Record<'tr' | 'en' | 'el' | 'fr', Record<string, unknown>> = {
    tr: trDict as unknown as Record<string, unknown>,
    en: enDict as unknown as Record<string, unknown>,
    el: elDict as unknown as Record<string, unknown>,
    fr: frDict as unknown as Record<string, unknown>,
  }
): I18nCompletenessReport {
  const locales: ('tr' | 'en' | 'el' | 'fr')[] = ['tr', 'en', 'el', 'fr'];
  const flattened = {
    tr: flattenDictionary(dicts.tr),
    en: flattenDictionary(dicts.en),
    el: flattenDictionary(dicts.el),
    fr: flattenDictionary(dicts.fr),
  };

  const refKeys = Object.keys(flattened.tr).sort();
  const refSet = new Set(refKeys);

  const missingKeysByLocale: Record<string, string[]> = {};
  const extraKeysByLocale: Record<string, string[]> = {};
  const emptyValuesByLocale: Record<string, string[]> = {};
  const placeholderMismatches: I18nCompletenessReport['placeholderMismatches'] = [];
  const forbiddenJargonHits: I18nCompletenessReport['forbiddenJargonHits'] = [];

  for (const loc of locales) {
    const map = flattened[loc];
    const keys = Object.keys(map).sort();
    const keySet = new Set(keys);

    missingKeysByLocale[loc] = refKeys.filter((k) => !keySet.has(k));
    extraKeysByLocale[loc] = keys.filter((k) => !refSet.has(k));
    emptyValuesByLocale[loc] = keys.filter((k) => map[k].trim().length === 0);

    for (const key of keys) {
      const val = map[key];
      const jargon = findForbiddenJargon(val);
      if (jargon.length > 0) {
        forbiddenJargonHits.push({ locale: loc, key, hits: jargon });
      }
      if (loc !== 'tr' && key in flattened.tr) {
        const expectedPh = extractPlaceholders(flattened.tr[key]);
        const actualPh = extractPlaceholders(val);
        if (expectedPh.join('|') !== actualPh.join('|')) {
          placeholderMismatches.push({
            locale: loc,
            key,
            expected: expectedPh,
            actual: actualPh,
          });
        }
      }
    }
  }

  const ok =
    locales.every(
      (loc) =>
        missingKeysByLocale[loc].length === 0 &&
        extraKeysByLocale[loc].length === 0 &&
        emptyValuesByLocale[loc].length === 0
    ) &&
    placeholderMismatches.length === 0 &&
    forbiddenJargonHits.length === 0;

  return {
    ok,
    referenceLocale: 'tr',
    totalKeys: refKeys.length,
    localesChecked: locales,
    missingKeysByLocale,
    extraKeysByLocale,
    emptyValuesByLocale,
    placeholderMismatches,
    forbiddenJargonHits,
  };
}
