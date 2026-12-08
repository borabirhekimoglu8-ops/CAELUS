/**
 * CAELUS OS · Dalga 2 · Modül 7 (Neon)
 * Çok Dilli Yazışma Özetleyici & Aksiyon Çıkarıcı (MultilingualMailTriage)
 *
 * EN / EL / FR gelen liman, acente ve klas yazışmalarını sürükle-bırak veya metinle
 * analiz eder: Türkçe yönetici özeti + hukuki/operasyonel aksiyon listesi +
 * aynı dilde diplomatik yanıt taslağı + opsiyonel GBrain kurumsal görev kaydı.
 */

import {
  detectCorrespondenceLanguage,
  SAMPLE_MARITIME_EMAILS,
  translateAndExtractCorrespondence,
  type CorrespondenceActionItem,
  type CorrespondenceLang,
  type SampleMaritimeEmail,
  type TranslatedCorrespondenceResult,
} from '../operations/correspondenceTranslator';
import { persistMeetingActionItem } from '../corporate/gbrainPgliteStore';
import { pickLocaleText } from '../i18n/activeLocale';

export type {
  CorrespondenceActionItem,
  CorrespondenceLang,
  SampleMaritimeEmail,
  TranslatedCorrespondenceResult,
};
export { detectCorrespondenceLanguage, SAMPLE_MARITIME_EMAILS };

export interface MultilingualMailTriageResult extends TranslatedCorrespondenceResult {
  legalRiskLevel:
    | 'Critical'
    | 'High'
    | 'Medium'
    | 'Low'
    | 'Kritik'
    | 'Yüksek'
    | 'Orta'
    | 'Düşük';
  regulatoryTags: string[];
  persistedActionCount: number;
}

function inferRegulatoryTags(rawText: string): string[] {
  const lower = rawText.toLowerCase();
  const tags: string[] = [];
  if (/(solas|hsc|mes|waterjet|survey|sörvey)/i.test(lower)) {
    tags.push(pickLocaleText({ tr: 'SOLAS / HSC Kodu', en: 'SOLAS / HSC Code' }));
  }
  if (/(schengen|biometric|manifest|βιομετρικ|καταλόγου)/i.test(lower)) {
    tags.push(pickLocaleText({ tr: 'Schengen e-Manifesto', en: 'Schengen e-Manifest' }));
  }
  if (/(ets|emission|émissions|carbon|0\.1%|mgo|soufre)/i.test(lower)) {
    tags.push(pickLocaleText({ tr: 'AB Emisyon & Yakıt Uyumu', en: 'EU Emissions & Fuel Compliance' }));
  }
  if (/(blue card|p&i|liability|athens|sigorta|insurance)/i.test(lower)) {
    tags.push(pickLocaleText({ tr: 'Atina Sözleşmesi & P&I', en: 'Athens Convention & P&I' }));
  }
  if (/(sanction|ofac|embargo|blacklist|restriction)/i.test(lower)) {
    tags.push(pickLocaleText({ tr: 'Yaptırım & Uyum Denetimi', en: 'Sanctions & Compliance Screening' }));
  }
  if (/(berth|quay|πρυμνοδέτ|rıhtım|slot)/i.test(lower)) {
    tags.push(pickLocaleText({ tr: 'Liman Rıhtım Tahsisi', en: 'Port Berth Allocation' }));
  }
  return tags.length > 0
    ? tags
    : [pickLocaleText({ tr: 'Genel Denizcilik Yazışması', en: 'General Maritime Correspondence' })];
}

/**
 * EN/EL/FR denizcilik yazışmasını triyaj eder, hukuki risk puanı ve mevzuat etiketleri
 * ekler ve isteğe bağlı olarak aksiyonları GBrain yerel veritabanına yazar.
 */
export async function triageMultilingualMaritimeEmail(params: {
  rawText: string;
  filename?: string;
  activeVesselLabel?: string;
  activeCorridorLabel?: string;
  persistActionsToGBrain?: boolean;
}): Promise<MultilingualMailTriageResult> {
  const base = translateAndExtractCorrespondence({
    rawText: params.rawText,
    filename: params.filename,
    activeVesselLabel: params.activeVesselLabel,
    activeCorridorLabel: params.activeCorridorLabel,
  });

  const regulatoryTags = inferRegulatoryTags(params.rawText);
  const criticalCount = base.actionItems.filter(
    (a) => a.priority === 'Kritik' || a.priority === 'Critical'
  ).length;
  const highCount = base.actionItems.filter(
    (a) => a.priority === 'Yüksek' || a.priority === 'High'
  ).length;

  const legalRiskLevel: MultilingualMailTriageResult['legalRiskLevel'] =
    criticalCount >= 1 && /(suspension|réserve|penalty|fine|embargo|sanction|48)/i.test(params.rawText)
      ? pickLocaleText({ tr: 'Kritik', en: 'Critical' })
      : criticalCount >= 1
        ? pickLocaleText({ tr: 'Yüksek', en: 'High' })
        : highCount >= 1
          ? pickLocaleText({ tr: 'Orta', en: 'Medium' })
          : pickLocaleText({ tr: 'Düşük', en: 'Low' });

  let persistedActionCount = 0;
  if (params.persistActionsToGBrain) {
    for (const item of base.actionItems) {
      try {
        await persistMeetingActionItem({
          id: `MAIL-${base.id}-${item.id}`,
          sourceChannel: pickLocaleText({
            tr: `Yazışma Triyajı (${base.detectedLanguage.toUpperCase()})`,
            en: `Correspondence Triage (${base.detectedLanguage.toUpperCase()})`,
          }),
          taskTitle: item.actionTr,
          portOrVessel:
            params.activeCorridorLabel ||
            params.activeVesselLabel ||
            pickLocaleText({ tr: 'Filo Genel', en: 'Fleet General' }),
          ownerRole: item.ownerRoleTr,
          deadlineText: item.deadlineTr,
          priority: item.priority,
        });
        persistedActionCount++;
      } catch {
        // Sessiz koruma
      }
    }
  }

  return {
    ...base,
    legalRiskLevel,
    regulatoryTags,
    persistedActionCount,
  };
}
