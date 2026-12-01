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

export type {
  CorrespondenceActionItem,
  CorrespondenceLang,
  SampleMaritimeEmail,
  TranslatedCorrespondenceResult,
};
export { detectCorrespondenceLanguage, SAMPLE_MARITIME_EMAILS };

export interface MultilingualMailTriageResult extends TranslatedCorrespondenceResult {
  legalRiskLevel: 'Kritik' | 'Yüksek' | 'Orta' | 'Düşük';
  regulatoryTags: string[];
  persistedActionCount: number;
}

function inferRegulatoryTags(rawText: string): string[] {
  const lower = rawText.toLowerCase();
  const tags: string[] = [];
  if (/(solas|hsc|mes|waterjet|survey|sörvey)/i.test(lower)) tags.push('SOLAS / HSC Kodu');
  if (/(schengen|biometric|manifest|βιομετρικ|καταλόγου)/i.test(lower)) {
    tags.push('Schengen e-Manifesto');
  }
  if (/(ets|emission|émissions|carbon|0\.1%|mgo|soufre)/i.test(lower)) {
    tags.push('AB Emisyon & Yakıt Uyumu');
  }
  if (/(blue card|p&i|liability|athens|sigorta|insurance)/i.test(lower)) {
    tags.push('Atina Sözleşmesi & P&I');
  }
  if (/(sanction|ofac|embargo|blacklist|restriction)/i.test(lower)) {
    tags.push('Yaptırım & Uyum Denetimi');
  }
  if (/(berth|quay|πρυμνοδέτ|rıhtım|slot)/i.test(lower)) {
    tags.push('Liman Rıhtım Tahsisi');
  }
  return tags.length > 0 ? tags : ['Genel Denizcilik Yazışması'];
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
  const criticalCount = base.actionItems.filter((a) => a.priority === 'Kritik').length;
  const highCount = base.actionItems.filter((a) => a.priority === 'Yüksek').length;

  const legalRiskLevel: MultilingualMailTriageResult['legalRiskLevel'] =
    criticalCount >= 1 && /(suspension|réserve|penalty|fine|embargo|sanction|48)/i.test(params.rawText)
      ? 'Kritik'
      : criticalCount >= 1
        ? 'Yüksek'
        : highCount >= 1
          ? 'Orta'
          : 'Düşük';

  let persistedActionCount = 0;
  if (params.persistActionsToGBrain) {
    for (const item of base.actionItems) {
      try {
        await persistMeetingActionItem({
          id: `MAIL-${base.id}-${item.id}`,
          sourceChannel: `Yazışma Triyajı (${base.detectedLanguage.toUpperCase()})`,
          taskTitle: item.actionTr,
          portOrVessel: params.activeCorridorLabel || params.activeVesselLabel || 'Filo Genel',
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
