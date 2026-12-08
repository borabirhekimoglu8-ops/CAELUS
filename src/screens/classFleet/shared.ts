import { pickLocaleText } from '../../i18n/activeLocale';
import type { CalcEvidence, Provenance } from '../../platform/types';
import { IACS_VERIFIED_AS_OF_ISO, type IacsMember } from '../../engines/classFleet/iacs';
import { localizeIacsMember } from '../screenLocale';

/** Built-in web-verified IACS reference table -> cached provenance (not live feed). */
export const IACS_PROVENANCE: Provenance = {
  kind: 'cache',
  get sourceTr() {
    return pickLocaleText({
      tr: 'IACS üye listesi ve kuruluş bilgileri (iacs.org.uk, web doğrulaması 1 Aralık 2026)',
      en: 'IACS member list and institutional records (iacs.org.uk, web verified 1 December 2026)',
      el: 'Κατάλογος μελών IACS και θεσμικά στοιχεία (iacs.org.uk, επαλήθευση 1 Δεκεμβρίου 2026)',
      fr: 'Liste des membres IACS et fiches institutionnelles (iacs.org.uk, vérifié le 1er décembre 2026)',
    });
  },
  asOfIso: IACS_VERIFIED_AS_OF_ISO,
  reliability: 85,
};

export function iacsMemberEvidence(m: IacsMember): CalcEvidence {
  const loc = localizeIacsMember(m);
  return {
    titleTr: pickLocaleText({
      tr: `${m.abbr} — kayıt dayanağı`,
      en: `${m.abbr} — record basis`,
      el: `${m.abbr} — βάση εγγραφής`,
      fr: `${m.abbr} — source d’enregistrement`,
    }),
    formulaTr: pickLocaleText({
      tr: 'Kayıt = IACS üye listesi ile doğrulanmış kuruluş bilgisinin eşleşmesi (referans kayıt; hesap yok)',
      en: 'Record = verified society profile matched against the IACS member roster (reference record; no calculation)',
    }),
    inputs: [
      { labelTr: pickLocaleText({ tr: 'Kuruluş', en: 'Society', el: 'Οργανισμός', fr: 'Société' }), value: loc.name },
      {
        labelTr: pickLocaleText({ tr: 'Merkez', en: 'Headquarters', el: 'Έδρα', fr: 'Siège' }),
        value: `${loc.city}, ${loc.country}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Kuruluş yılı', en: 'Founded', el: 'Έτος ίδρυσης', fr: 'Année de fondation' }),
        value: String(m.foundedYear),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'IACS statüsü', en: 'IACS status', el: 'Κατάσταση IACS', fr: 'Statut IACS' }),
    resultValue: loc.status,
    basisTr: loc.sources.join(' · '),
  };
}

/** Class-name joiner (omits falsy values). */
export const cn = (...parts: (string | false | null | undefined)[]): string =>
  parts.filter(Boolean).join(' ');
