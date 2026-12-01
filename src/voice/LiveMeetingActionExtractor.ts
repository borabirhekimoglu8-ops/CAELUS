/**
 * CAELUS OS · Dalga 2 · Modül 4 (Neon)
 * Canlı Toplantı / VHF Dinleyici & Otomatik Aksiyon Çıkarıcı (LiveMeetingActionExtractor)
 *
 * Çevrimdışı toplantı veya VHF telsiz görüşmesini (Ch 16 / Ch 12 / Köprüüstü / Yönetim Kurulu)
 * dinleyip kararları, liman/gemi görevlerini, sorumluları ve son tarihleri otomatik olarak
 * Kurumsal Karar Hafızasına (GBrain) yazar.
 */

import {
  addCorporateDecisionRecord,
  persistMeetingActionItem,
} from '../corporate/gbrainPgliteStore';
import { localEntityRegistry, type VaultMeetingTranscriptRecord } from '../data/localEntityRegistry';

export type MeetingSourceChannel = 'VHF Ch 16' | 'VHF Ch 12 (Liman)' | 'Yönetim Kurulu Toplantısı' | 'Köprüüstü Brifingi';

export interface ExtractedMeetingDecision {
  id: string;
  decisionTitle: string;
  corridorCode: string;
  speaker: string;
  expectedAnnualEbitdaEur: number;
  rationaleTr: string;
}

export interface ExtractedMeetingTask {
  id: string;
  titleTr: string;
  portOrVesselRef: string;
  ownerRoleTr: string;
  deadlineTr: string;
  priority: 'Kritik' | 'Yüksek' | 'Normal';
  category: 'Liman & Gümrük' | 'Teknik & Klas' | 'Ticari & Tarife' | 'Emniyet & Seyir';
}

export interface LiveMeetingExtractionResult {
  sessionId: string;
  sourceChannel: MeetingSourceChannel;
  corridorCode: string;
  analyzedAtIso: string;
  participants: string[];
  decisions: ExtractedMeetingDecision[];
  tasks: ExtractedMeetingTask[];
  executiveDigestTr: string;
  persistedDecisionsCount: number;
  persistedTasksCount: number;
}

const liveMeetingTranscriptsMirror: VaultMeetingTranscriptRecord[] = [];
function syncMeetingTranscriptsMirror(): void {
  const rows = localEntityRegistry.queryMeetingTranscripts().items;
  liveMeetingTranscriptsMirror.splice(0, liveMeetingTranscriptsMirror.length, ...rows);
}
syncMeetingTranscriptsMirror();
localEntityRegistry.subscribe(syncMeetingTranscriptsMirror);

export const SAMPLE_MEETING_VHF_TRANSCRIPTS: ReadonlyArray<VaultMeetingTranscriptRecord> =
  liveMeetingTranscriptsMirror;

function detectSourceChannel(text: string, hint?: MeetingSourceChannel): MeetingSourceChannel {
  if (hint) return hint;
  const lower = text.toLowerCase();
  if (/vhf\s*(ch\s*)?16|mayday|pan-?pan|securite/i.test(lower)) return 'VHF Ch 16';
  if (/vhf\s*(ch\s*)?12|liman kontrol|port control|harbour master|rıhtım|mendirek/i.test(lower)) {
    return 'VHF Ch 12 (Liman)';
  }
  if (/genel müdür|yönetim kurulu|finans direktörü|bütçe|favök|ebitda|board/i.test(lower)) {
    return 'Yönetim Kurulu Toplantısı';
  }
  return 'Köprüüstü Brifingi';
}

function extractOwnerRole(sentence: string, speaker: string): string {
  const s = `${speaker} ${sentence}`.toLowerCase();
  if (/(başmühendis|teknik|su jeti|makine|sörvey|dnv|havuz|engineer)/i.test(s)) {
    return 'Teknik Müdür / Başmühendis';
  }
  if (/(finans|bütçe|yakıt|hedge|sözleşme|tarife|fiyat|finance)/i.test(s)) {
    return 'Finans Direktörü';
  }
  if (/(kaptan|köprüüstü|rıhtım|palamar|seyir|vhf|captain)/i.test(s)) {
    return 'Gemi Kaptanı / Deniz Emniyeti';
  }
  if (/(acente|gümrük|manifesto|vize|liman|customs|agent)/i.test(s)) {
    return 'Operasyon & Acente Koordinatörü';
  }
  return speaker && speaker !== 'Genel' ? speaker : 'Operasyon Müdürü';
}

function extractDeadline(sentence: string): string {
  const m = sentence.match(
    /(\b20\d{2}-\d{2}-\d{2}\b|\b\d{1,2}\s+(?:Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık|June|July|August)\s+20\d{2}\b|\byarın\s+\d{1,2}:\d{2}\b|\bbu hafta\s+\w+\s+\d{1,2}:\d{2}\b|\b48\s*saat\s*önce\b|\b\d{1,2}\s*dakika\s*içinde\b|\b\d{1,2}:\d{2}\b)/i
  );
  return m ? m[1].trim() : '24 saat içinde';
}

function extractEurAmount(sentence: string): number {
  const m = sentence.match(/(\d[\d.,\s]*)\s*(?:eur|€|avro)/i);
  if (!m) return 0;
  const cleaned = m[1].replace(/\s+/g, '').replace(/\./g, '').replace(',', '.');
  const val = Number(cleaned);
  return Number.isFinite(val) ? Math.round(val) : 0;
}

function extractPortOrVesselRef(sentence: string, defaultCorridor: string): string {
  const imoMatch = sentence.match(/\bIMO\s*(\d{7})\b/i);
  if (imoMatch) return `IMO ${imoMatch[1]}`;
  const portMatch = sentence.match(
    /\b(Samos|Vathy|Sığacık|Seferihisar|Kuşadası|Çeşme|Sakız|Chios|Pire|Piraeus|İzmir|Rotterdam|Singapur|TRSEF|GRSMI|TRKUS)\b/i
  );
  if (portMatch) return portMatch[1];
  return defaultCorridor;
}

function categorizeTask(sentence: string): ExtractedMeetingTask['category'] {
  const l = sentence.toLowerCase();
  if (/(su jeti|makine|sörvey|dnv|klas|havuz|sensör|pervane|yedek)/i.test(l)) {
    return 'Teknik & Klas';
  }
  if (/(yakıt|tarife|fiyat|bilet|bütçe|hedge|sözleşme)/i.test(l)) {
    return 'Ticari & Tarife';
  }
  if (/(gümrük|manifesto|acente|vize|polis|rıhtım|protokol|mesai)/i.test(l)) {
    return 'Liman & Gümrük';
  }
  return 'Emniyet & Seyir';
}

/**
 * Çevrimdışı toplantı veya VHF telsiz dökümünü ayrıştırıp kararları ve
 * liman/gemi aksiyon görevlerini çıkarır; opsiyonel olarak GBrain hafızasına yazar.
 */
export function parseMeetingOrVhfTranscript(params: {
  transcript: string;
  sourceChannel?: MeetingSourceChannel;
  corridorCode?: string;
}): Omit<LiveMeetingExtractionResult, 'persistedDecisionsCount' | 'persistedTasksCount'> {
  const raw = params.transcript.trim();
  const corridorCode = params.corridorCode || 'UNCONFIGURED_NO_CORRIDOR';
  const sourceChannel = detectSourceChannel(raw, params.sourceChannel);
  const sessionId = `MTG-${Date.now().toString(36).toUpperCase()}`;

  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 4);

  const participantsSet = new Set<string>();
  const decisions: ExtractedMeetingDecision[] = [];
  const tasks: ExtractedMeetingTask[] = [];

  lines.forEach((line, idx) => {
    const speakerMatch = line.match(/^([A-Za-zÇĞİÖŞÜçğıöşü0-9\s/.-]{2,28}):\s*(.+)$/);
    const speaker = speakerMatch ? speakerMatch[1].trim() : 'Operasyon';
    const content = speakerMatch ? speakerMatch[2].trim() : line;
    participantsSet.add(speaker);

    const isDecision =
      /(karar verildi|onaylandı|kabul edildi|tahsis edildi|uygulanacak|agreed|approved|decided|αποφασίστηκε|décidé)/i.test(
        content
      );
    const isTask =
      /(yapılacak|tamamlanacak|tamamlayacağız|hazırlanmalı|imzalayalım|iletilecek|kontrol edilecek|geçilmeli|bitirin|submit|prepare|confirm|schedule|inspect|deadline|tarihine kadar|saatine kadar)/i.test(
        content
      );

    if (isDecision) {
      const eur = extractEurAmount(content);
      const cleanTitle = content
        .replace(/^(karar verildi\s*[—:-]?\s*)/i, '')
        .slice(0, 128);
      decisions.push({
        id: `${sessionId}-DEC-${idx + 1}`,
        decisionTitle: cleanTitle,
        corridorCode,
        speaker,
        expectedAnnualEbitdaEur: eur,
        rationaleTr: `${sourceChannel} (${speaker}) kayıtlı kurumsal karar.`,
      });
    }

    if (isTask || (!isDecision && /\b(\d{1,2}:\d{2}|20\d{2}-\d{2}-\d{2}|yarın|48 saat)\b/i.test(content))) {
      const deadlineTr = extractDeadline(content);
      const urgent = /(acil|hemen|kritik|40 dakika|yarın|dnv|emniyet|fırtına|sensör|vhf ch 16)/i.test(
        content
      );
      tasks.push({
        id: `${sessionId}-TSK-${idx + 1}`,
        titleTr: content.slice(0, 145),
        portOrVesselRef: extractPortOrVesselRef(content, corridorCode),
        ownerRoleTr: extractOwnerRole(content, speaker),
        deadlineTr,
        priority: urgent ? 'Kritik' : deadlineTr !== '24 saat içinde' ? 'Yüksek' : 'Normal',
        category: categorizeTask(content),
      });
    }
  });

  // Hiç belirgin kalıp yoksa yine de en az 1 özet aksiyon çıkar
  if (decisions.length === 0 && tasks.length === 0 && raw.length > 0) {
    tasks.push({
      id: `${sessionId}-TSK-1`,
      titleTr: raw.slice(0, 140),
      portOrVesselRef: corridorCode,
      ownerRoleTr: 'Operasyon Müdürü',
      deadlineTr: '24 saat içinde',
      priority: 'Normal',
      category: 'Emniyet & Seyir',
    });
  }

  const participants = Array.from(participantsSet);
  const executiveDigestTr =
    `${sourceChannel} oturumunda ${participants.length} konuşmacıdan ` +
    `${decisions.length} kurumsal karar ve ${tasks.length} liman/gemi görevi ayrıştırıldı (${corridorCode}).`;

  return {
    sessionId,
    sourceChannel,
    corridorCode,
    analyzedAtIso: new Date().toISOString(),
    participants,
    decisions,
    tasks,
    executiveDigestTr,
  };
}

/**
 * Toplantı/VHF metnini ayrıştırır ve çıkarılan tüm kararları + görevleri doğrudan
 * GBrain yerel kurumsal veritabanına yazar.
 */
export async function extractAndPersistMeetingActions(params: {
  transcript: string;
  sourceChannel?: MeetingSourceChannel;
  corridorCode?: string;
}): Promise<LiveMeetingExtractionResult> {
  const parsed = parseMeetingOrVhfTranscript(params);
  let persistedDecisionsCount = 0;
  let persistedTasksCount = 0;

  for (const dec of parsed.decisions) {
    try {
      await addCorporateDecisionRecord({
        decisionTitle: dec.decisionTitle,
        corridorCode: dec.corridorCode,
        citationSource: `${parsed.sourceChannel} • ${dec.speaker}`,
        expectedAnnualEbitdaEur: dec.expectedAnnualEbitdaEur,
      });
      persistedDecisionsCount++;
    } catch {
      // Kısıtlı ortamda sessiz devam
    }
  }

  for (const task of parsed.tasks) {
    try {
      await persistMeetingActionItem({
        id: task.id,
        sourceChannel: parsed.sourceChannel,
        taskTitle: task.titleTr,
        portOrVessel: task.portOrVesselRef,
        ownerRole: task.ownerRoleTr,
        deadlineText: task.deadlineTr,
        priority: task.priority,
      });
      persistedTasksCount++;
    } catch {
      // Kısıtlı ortamda sessiz devam
    }
  }

  return {
    ...parsed,
    persistedDecisionsCount,
    persistedTasksCount,
  };
}
