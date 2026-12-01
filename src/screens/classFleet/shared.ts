import type { CalcEvidence, Provenance } from '../../platform/types';
import { IACS_VERIFIED_AS_OF_ISO, type IacsMember } from '../../engines/classFleet/iacs';

/** IACS üye bilgisi: yerleşik, web ile doğrulanmış referans tablo → "Önbellek" etiketi (canlı değil). */
export const IACS_PROVENANCE: Provenance = {
  kind: 'cache',
  sourceTr: 'IACS üye listesi ve kuruluş bilgileri (iacs.org.uk, web doğrulaması 1 Aralık 2026)',
  asOfIso: IACS_VERIFIED_AS_OF_ISO,
  reliability: 85,
};

export function iacsMemberEvidence(m: IacsMember): CalcEvidence {
  return {
    titleTr: `${m.abbr} — kayıt dayanağı`,
    formulaTr: 'Kayıt = IACS üye listesi ile doğrulanmış kuruluş bilgisinin eşleşmesi (referans kayıt; hesap yok)',
    inputs: [
      { labelTr: 'Kuruluş', value: m.nameEn },
      { labelTr: 'Merkez', value: `${m.headquartersCity}, ${m.countryTr}` },
      { labelTr: 'Kuruluş yılı', value: String(m.foundedYear) },
    ],
    resultLabelTr: 'IACS statüsü',
    resultValue: m.statusTr,
    basisTr: m.sourcesTr.join(' · '),
  };
}

/** Sınıf adı birleştirici (boş/yinelenen yok). */
export const cn = (...parts: (string | false | null | undefined)[]): string =>
  parts.filter(Boolean).join(' ');
