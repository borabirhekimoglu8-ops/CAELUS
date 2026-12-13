/**
 * P&I olay defteri: olayın ilk saatlerinde toplanacak kanıtların listesi ve kulübe (ya da yerel
 * muhabire) gidecek ilk bildirimin taslağı.
 *
 * Her alan kullanıcıdan gelir; motor hiçbir olay, isim ya da numara uydurmaz. Boş bırakılan alan
 * taslakta "belirtilmedi" olarak kalır. Taslak gönderilmez: kullanıcı kontrol edip kendisi yollar.
 * Kanıt listeleri IG kulüplerinin olay sonrası genel rehberlerindeki ortak maddelerdir; belirli bir
 * kulübün kuralı değildir.
 */

export type IncidentCategory =
  | 'personal_injury'
  | 'passenger'
  | 'collision'
  | 'contact'
  | 'pollution'
  | 'cargo'
  | 'stowaway'
  | 'other';

export interface Bilingual {
  tr: string;
  en: string;
}

export const INCIDENT_CATEGORIES: ReadonlyArray<{ id: IncidentCategory; label: Bilingual }> = [
  { id: 'personal_injury', label: { tr: 'Mürettebat yaralanması / hastalığı', en: 'Crew injury or illness' } },
  { id: 'passenger', label: { tr: 'Yolcu yaralanması / şikâyeti', en: 'Passenger injury or claim' } },
  { id: 'collision', label: { tr: 'Çatışma', en: 'Collision' } },
  { id: 'contact', label: { tr: 'İskele / sabit yapıya temas', en: 'Contact with a berth or fixed object' } },
  { id: 'pollution', label: { tr: 'Kirlilik (yakıt, yağ)', en: 'Pollution (fuel, oil)' } },
  { id: 'cargo', label: { tr: 'Yük / araç hasarı', en: 'Cargo or vehicle damage' } },
  { id: 'stowaway', label: { tr: 'Kaçak yolcu', en: 'Stowaway' } },
  { id: 'other', label: { tr: 'Diğer', en: 'Other' } },
];

const COMMON_EVIDENCE: readonly Bilingual[] = [
  { tr: 'Gemi jurnali ve makine jurnali kaydı (saat ve mevki ile)', en: 'Deck and engine log entries (with time and position)' },
  { tr: 'Tarih ve saat damgalı fotoğraf ya da video', en: 'Time-stamped photos or video' },
  { tr: 'Tanıkların adları ve kısa ifadeleri', en: 'Names and short statements of witnesses' },
  { tr: 'VDR / ECDIS kaydının üzerine yazılmadan saklanması', en: 'VDR / ECDIS data saved before it is overwritten' },
  { tr: 'Kaptanın olay raporu', en: "Master's incident report" },
];

const CATEGORY_EVIDENCE: Readonly<Record<IncidentCategory, readonly Bilingual[]>> = {
  personal_injury: [
    { tr: 'Gemi doktoru ya da sağlık görevlisi notu', en: "Ship's doctor or medical officer note" },
    { tr: 'Çalışma izni / risk değerlendirmesi kaydı', en: 'Permit to work or risk assessment record' },
    { tr: 'Kişinin dinlenme saatleri kaydı', en: 'Hours of rest record for the person' },
  ],
  passenger: [
    { tr: 'Yolcunun bilet ve rezervasyon bilgisi', en: "Passenger's ticket and booking details" },
    { tr: 'Olay yerinin kamera kaydı', en: 'CCTV of the location' },
    { tr: 'Verilen ilk yardımın kaydı', en: 'Record of first aid given' },
  ],
  collision: [
    { tr: 'Radar / AIS ekran görüntüleri', en: 'Radar and AIS screenshots' },
    { tr: 'Köprüüstü ekibinin listesi ve vardiya bilgisi', en: 'Bridge team list and watch details' },
    { tr: 'Diğer geminin adı, IMO numarası ve sigortacısı', en: "Other ship's name, IMO number and insurer" },
  ],
  contact: [
    { tr: 'Kılavuz kaptan ve römorkör bilgisi', en: 'Pilot and tug details' },
    { tr: 'Liman idaresinin hasar tespiti', en: "Port authority's damage survey" },
    { tr: 'Rüzgâr ve akıntı kaydı', en: 'Wind and current record' },
  ],
  pollution: [
    { tr: 'Tahmini dökülen miktar ve ürün türü', en: 'Estimated quantity and type of product spilled' },
    { tr: 'SOPEP kapsamında alınan önlemler', en: 'Actions taken under the SOPEP' },
    { tr: 'Kıyı devletine yapılan bildirimin saati', en: 'Time of report to the coastal state' },
  ],
  cargo: [
    { tr: 'Yükleme belgesi / araç listesi', en: 'Bill of lading or vehicle list' },
    { tr: 'Bağlama (lashing) kaydı', en: 'Lashing record' },
    { tr: 'Hasarın yükleme öncesi durumu (varsa)', en: 'Pre-loading condition of the item, if any' },
  ],
  stowaway: [
    { tr: 'Kişinin bulunduğu yer ve saat', en: 'Where and when the person was found' },
    { tr: 'Kimlik belgesi bilgisi (varsa)', en: 'Identity document details, if any' },
    { tr: 'Son limandaki güvenlik kayıtları', en: 'Security records at the last port' },
  ],
  other: [],
};

export function evidenceChecklist(category: IncidentCategory): readonly Bilingual[] {
  return [...COMMON_EVIDENCE, ...CATEGORY_EVIDENCE[category]];
}

export interface IncidentRecord {
  id: string;
  imo: string;
  category: IncidentCategory;
  /** Yerel saat, "YYYY-MM-DDTHH:mm" (kullanıcının girdiği). */
  occurredAt: string;
  place: string;
  description: string;
  peopleInvolved: string;
  actionsTaken: string;
  /** Toplanan kanıtların checklist sırasındaki indeksleri. */
  evidenceDone: number[];
  createdAtUtc: string;
}

export interface IncidentCover {
  shipName: string | null;
  club: string | null;
  coeNumber: string | null;
}

const orNone = (s: string | null | undefined, none: string) => {
  const t = (s ?? '').trim();
  return t ? t : none;
};

/** Saatler: olay anından bu yana geçen tam saat (girdi geçersizse null). */
export function hoursSince(occurredAt: string, now: Date): number | null {
  const ms = Date.parse(occurredAt);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((now.getTime() - ms) / 3_600_000));
}

/**
 * Kulübe ilk bildirim taslağı. Dil Türkçe ya da İngilizce; kulüp yazışması genelde İngilizce
 * olduğu için ekran varsayılan olarak İngilizce taslak gösterir.
 */
export function buildFirstNotice(
  incident: Pick<IncidentRecord, 'imo' | 'category' | 'occurredAt' | 'place' | 'description' | 'peopleInvolved' | 'actionsTaken'>,
  cover: IncidentCover,
  lang: 'tr' | 'en'
): { subject: string; body: string } {
  const none = lang === 'tr' ? 'belirtilmedi' : 'not stated';
  const cat = INCIDENT_CATEGORIES.find((c) => c.id === incident.category)?.label[lang] ?? incident.category;
  const ship = orNone(cover.shipName, lang === 'tr' ? 'Gemi' : 'Vessel');
  const when = orNone(incident.occurredAt.replace('T', ' '), none);
  const subject =
    lang === 'tr'
      ? `İlk bildirim: ${ship} (IMO ${incident.imo}) — ${cat} — ${when}`
      : `Initial notification: ${ship} (IMO ${incident.imo}) — ${cat} — ${when}`;
  const lines =
    lang === 'tr'
      ? [
          `Sayın ${orNone(cover.club, 'P&I kulübü')} yetkilisi,`,
          '',
          `${ship} (IMO ${incident.imo}) gemisinde aşağıdaki olay meydana gelmiştir. Bu bir ilk bildirimdir; ayrıntılar netleştikçe tamamlanacaktır.`,
          '',
          `Giriş belgesi no: ${orNone(cover.coeNumber, none)}`,
          `Olay türü: ${cat}`,
          `Tarih ve yerel saat: ${when}`,
          `Yer / mevki: ${orNone(incident.place, none)}`,
          `Olayın kısa anlatımı: ${orNone(incident.description, none)}`,
          `Etkilenen kişiler: ${orNone(incident.peopleInvolved, none)}`,
          `Alınan önlemler: ${orNone(incident.actionsTaken, none)}`,
          '',
          'Kanıtlar korunmaktadır. Yerel muhabir atanması ve izlenecek yol konusunda yönlendirmenizi rica ederiz.',
        ]
      : [
          `Dear ${orNone(cover.club, 'Club')},`,
          '',
          `Please accept this as initial notification of the incident below on ${ship} (IMO ${incident.imo}). Details will follow as they become clear.`,
          '',
          `Certificate of entry no: ${orNone(cover.coeNumber, none)}`,
          `Type of incident: ${cat}`,
          `Date and local time: ${when}`,
          `Place / position: ${orNone(incident.place, none)}`,
          `Brief description: ${orNone(incident.description, none)}`,
          `Persons involved: ${orNone(incident.peopleInvolved, none)}`,
          `Actions taken: ${orNone(incident.actionsTaken, none)}`,
          '',
          'Evidence is being preserved. We would be grateful for your guidance, including whether a local correspondent should attend.',
        ];
  return { subject, body: lines.join('\n') };
}
