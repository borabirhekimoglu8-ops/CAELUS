import { describe, expect, it } from 'vitest';
import { localizeStraitName, localizeStraitTreaty } from '../src/i18n/runtimeLocalizer';

// Every strait the daemon and the edge function send (ids from crates/caelus_daemon/src/v65_live_maritime.rs).
const STRAIT_IDS = [
  'istanbul_strait',
  'canakkale_strait',
  'suez_canal',
  'gibraltar_strait',
  'hormuz_strait',
  'bab_el_mandeb',
  'malacca_strait',
  'panama_canal',
];

const TURKISH_ONLY = /[ğĞşŞıİ]/;

describe('strait names outside Turkish', () => {
  for (const id of STRAIT_IDS) {
    it(`${id} has its own name and treaty in en, el and fr`, () => {
      for (const loc of ['en', 'el', 'fr'] as const) {
        const name = localizeStraitName(id, 'Türkçe ad Boğazı', loc);
        const treaty = localizeStraitTreaty(id, 'Türkçe sözleşme şartı', loc);
        expect(TURKISH_ONLY.test(name)).toBe(false);
        expect(TURKISH_ONLY.test(treaty)).toBe(false);
      }
    });
  }
});
