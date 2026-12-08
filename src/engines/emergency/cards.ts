/**
 * Acil eylem kartları (SOPEP / SAR / yangın / çatma / kirlilik / LOF kurtarma).
 *
 * Saf TypeScript: React/DOM yok, rastgelelik yok, saat yok.
 * Telefon numarası ve e-posta KASITLI olarak yoktur; yerel numaralar şirketin
 * acil durum planından kullanıcı tarafından girilir.
 *
 * Bu tablo bir hatırlatma çerçevesidir; hukuki/yönetsel tavsiye değildir.
 * Şirketin onaylı SMS (ISM) ve SOPEP planı esastır.
 */
import type { CalcEvidence } from '../../platform/types';
import { pickLocaleText } from '../../i18n/activeLocale';

export interface EmergencyStep {
  id: string;
  textTr: string;
  /** Adımın altında gösterilen kısa ek not (isteğe bağlı). */
  hintTr?: string;
}

export interface EmergencyCallRole {
  id: string;
  roleTr: string;
  whyTr: string;
}

export interface EmergencyCard {
  id: string;
  titleTr: string;
  summaryTr: string;
  /** Aramada eşleşecek ek sözcükler (jargon değil, günlük dil). */
  keywordsTr: readonly string[];
  /** "İlk 5 dakika" adımları. */
  steps: readonly EmergencyStep[];
  /** Yasal dayanak (madde düzeyinde, yalnızca emin olunanlar). */
  legalBasis: readonly string[];
  callRoles: readonly EmergencyCallRole[];
  /** Seyir defterine yazılacak not şablonu. */
  logNoteTr: string;
  /** Dayanak kaynak adları (resmi belge / kurum adı). */
  sourcesTr: readonly string[];
}

/* -------------------------------------------------------------------------- */
/*  Referans tablo künyesi                                                    */
/* -------------------------------------------------------------------------- */

/** Tablonun gerçek tarihi (derleme günü). */
export const EMERGENCY_TABLE_AS_OF_ISO = '2026-12-01T00:00:00Z';
/** Reference table reliability (≤ 85). */
export const EMERGENCY_TABLE_RELIABILITY = 80;
export const EMERGENCY_TABLE_SOURCE_TR =
  "Emergency action cards — reference table compiled from IMO/Lloyd's texts";

export const EMERGENCY_DISCLAIMER_TR =
  'Not legal or operational advice; the company-approved SMS/SOPEP plan governs.';

export const LOCAL_NUMBER_PROMPT_TR =
  'Enter the contact number from your company emergency response plan';

const emergencyDisclaimer = (): string =>
  pickLocaleText({
    tr: 'Hukuki/yönetsel tavsiye değildir; şirketin onaylı SMS/SOPEP planı esastır.',
    en: EMERGENCY_DISCLAIMER_TR,
  });

/* -------------------------------------------------------------------------- */
/*  Common call roles (intentionally no phone numbers or emails)              */
/* -------------------------------------------------------------------------- */

function makeRole(
  id: string,
  role: { tr: string; en: string },
  why: { tr: string; en: string }
): EmergencyCallRole {
  return {
    id,
    get roleTr() {
      return pickLocaleText(role);
    },
    get whyTr() {
      return pickLocaleText(why);
    },
  };
}

function makeStep(
  id: string,
  text: { tr: string; en: string },
  hint?: { tr: string; en: string }
): EmergencyStep {
  if (hint) {
    return {
      id,
      get textTr() {
        return pickLocaleText(text);
      },
      get hintTr() {
        return pickLocaleText(hint);
      },
    };
  }
  return {
    id,
    get textTr() {
      return pickLocaleText(text);
    },
  };
}

interface LocalizedCardSpec {
  id: string;
  title: { tr: string; en: string };
  summary: { tr: string; en: string };
  keywords: { tr: readonly string[]; en: readonly string[] };
  steps: readonly EmergencyStep[];
  legalBasis: { tr: readonly string[]; en: readonly string[] };
  callRoles: readonly EmergencyCallRole[];
  logNote: { tr: string; en: string };
  sources: { tr: readonly string[]; en: readonly string[] };
}

const CARD_SEARCH_ALIASES = new Map<string, string>();

function makeCard(spec: LocalizedCardSpec): EmergencyCard {
  CARD_SEARCH_ALIASES.set(
    spec.id,
    [
      spec.title.tr,
      spec.title.en,
      spec.summary.tr,
      spec.summary.en,
      ...spec.keywords.tr,
      ...spec.keywords.en,
    ].join(' ')
  );
  return {
    id: spec.id,
    get titleTr() {
      return pickLocaleText(spec.title);
    },
    get summaryTr() {
      return pickLocaleText(spec.summary);
    },
    get keywordsTr() {
      return pickLocaleText(spec.keywords);
    },
    steps: spec.steps,
    get legalBasis() {
      return pickLocaleText(spec.legalBasis);
    },
    callRoles: spec.callRoles,
    get logNoteTr() {
      return pickLocaleText(spec.logNote);
    },
    get sourcesTr() {
      return pickLocaleText(spec.sources);
    },
  };
}

const R_DPA = makeRole(
  'dpa',
  {
    tr: 'Şirket — Atanmış Kişi (DPA) / acil durum merkezi',
    en: 'Company — Designated Person Ashore (DPA) / emergency response center',
  },
  {
    tr: 'Şirket acil durum organizasyonunu devreye sokar (ISM Kodu Madde 8).',
    en: 'Activates the company emergency response organization (ISM Code Section 8).',
  }
);
const R_AGENT = makeRole(
  'agent',
  { tr: 'Acente', en: 'Port Agent' },
  {
    tr: 'Liman otoriteleri, römorkör ve yerel hizmetlerle koordinasyon.',
    en: 'Coordination with port authorities, towage, and local services.',
  }
);
const R_CLASS = makeRole(
  'class',
  { tr: 'Klas kuruluşu', en: 'Classification Society' },
  {
    tr: 'Hasar sonrası stabilite/mukavemet desteği ve sörvey.',
    en: 'Post-casualty stability/structural engineering support and survey.',
  }
);
const R_PNI = makeRole(
  'pni',
  { tr: 'P&I kulübü (veya yerel muhabiri)', en: 'P&I Club (or local correspondent)' },
  {
    tr: 'Sorumluluk, kirlilik müdahalesi ve kurtarma sözleşmesi danışmanlığı.',
    en: 'Liability, pollution response, and salvage contract guidance.',
  }
);
const R_COAST = makeRole(
  'coast',
  { tr: 'En yakın kıyı devleti / liman otoritesi', en: 'Nearest coastal state / port authority' },
  {
    tr: 'Olay raporu ve müdahale koordinasyonu.',
    en: 'Incident reporting and response coordination.',
  }
);
const R_RCC = makeRole(
  'rcc',
  {
    tr: 'Kurtarma koordinasyon merkezi (RCC/MRCC)',
    en: 'Rescue Coordination Centre (RCC/MRCC)',
  },
  {
    tr: 'Arama-kurtarma koordinasyonu; ilk temas MAYDAY ile VHF 16 / DSC üzerinden.',
    en: 'Search and rescue coordination; initial contact via MAYDAY on VHF Ch. 16 / DSC.',
  }
);
const R_SALVOR = makeRole(
  'salvor',
  { tr: 'Kurtarma firması (kurtarıcı)', en: 'Salvage contractor (salvor)' },
  {
    tr: 'Sözleşme şartlarının görüşüldüğü taraf.',
    en: 'Counterparty for salvage contract terms.',
  }
);

/* -------------------------------------------------------------------------- */
/*  Action cards                                                              */
/* -------------------------------------------------------------------------- */

export const EMERGENCY_CARDS: readonly EmergencyCard[] = [
  makeCard({
    id: 'sopep',
    title: { tr: 'SOPEP — Petrol kirliliği', en: 'SOPEP — Oil Pollution' },
    summary: {
      tr: 'Petrol dökülmesi veya dökülme tehlikesi: durdur, kontrol et, bildir, temizle.',
      en: 'Oil spill or threat of discharge: stop flow, inspect, notify, contain, and clean up.',
    },
    keywords: {
      tr: ['petrol', 'yakıt', 'akaryakıt', 'dökülme', 'sızıntı', 'ikmal', 'bunker', 'marpol', 'sopep'],
      en: ['oil', 'fuel', 'bunker', 'spill', 'leak', 'discharge', 'pollution', 'marpol', 'sopep'],
    },
    steps: [
      makeStep('sopep-s1', {
        tr: 'Kaynağı durdurun veya azaltın: transferi/ikmali ve pompaları durdurun, vanaları kapatın, genel alarm verin.',
        en: 'Stop or reduce the outflow: halt bunkering/transfer and pumps, close valves, and sound the general alarm.',
      }),
      makeStep(
        'sopep-s2',
        {
          tr: 'Güverte ve makine dairesini kontrol edin: kaçak yeri, tank seviyeleri, denize akış, savak tıpaları, yatma/stabilite.',
          en: 'Inspect deck and engine room: locate leak source, check tank levels, overboard flow, scupper plugs, list, and stability.',
        },
        {
          tr: 'Ateş ve kıvılcım kaynaklarını önleyin.',
          en: 'Eliminate all ignition and spark sources.',
        }
      ),
      makeStep(
        'sopep-s3',
        {
          tr: 'Ön raporlama: şirket atanmış kişisine ve en yakın kıyı devletine/liman otoritesine gecikmeden bildirin.',
          en: 'Initial reporting: notify the company DPA and nearest coastal state/port authority without delay.',
        },
        {
          tr: 'Fiili veya muhtemel boşalma bildirilir. Rapor: gemi kimliği, tarih-saat-konum, petrol türü ve tahmini miktar, alınan önlem, istenen yardım.',
          en: 'Report actual or probable discharge: vessel identity, date-time-position, oil grade and estimated quantity, actions taken, and assistance required.',
        }
      ),
      makeStep('sopep-s4', {
        tr: 'Gemideki SOPEP planının ilgili senaryo listesini uygulayın; dökülmeyi sınırlayın (emici malzeme, toplama kapları).',
        en: 'Execute the relevant checklist in the shipboard SOPEP; contain the spill using sorbents and drip trays.',
      }),
      makeStep('sopep-s5', {
        tr: 'Temizliği yetkililerle koordineli yürütün; dağıtıcı madde yalnızca kıyı devletinin izniyle kullanılır. Olayı kayıt altına alın.',
        en: 'Coordinate clean-up with authorities; use dispersants only with coastal-state authorization. Log all actions.',
      }),
    ],
    legalBasis: {
      tr: [
        'MARPOL Ek I Kural 37 — Gemi Petrol Kirliliği Acil Durum Planı (tankerlerde 150 GT ve üzeri, diğer gemilerde 400 GT ve üzeri)',
        'MARPOL Madde 8 ve Protokol I — Kirlilik olaylarının raporlanması',
        'MARPOL Ek I Kural 17 — Petrol Kayıt Defteri (kaza sonucu boşalmaların kaydı)',
      ],
      en: [
        'MARPOL Annex I Reg. 37 — Shipboard Oil Pollution Emergency Plan (oil tankers ≥150 GT, other ships ≥400 GT)',
        'MARPOL Article 8 & Protocol I — Reporting of incidents involving harmful substances',
        'MARPOL Annex I Reg. 17 — Oil Record Book (recording accidental discharges)',
      ],
    },
    callRoles: [R_DPA, R_COAST, R_AGENT, R_PNI, R_CLASS],
    logNote: {
      tr: 'Saat/konum: …; olay: petrol dökülmesi/tehlikesi; durdurma önlemi alındı: …; bildirim yapılan makamlar ve saatleri: …; tahmini miktar: …; Petrol Kayıt Defteri girişi yapıldı.',
      en: 'Time/position: …; incident: oil spill/threat; containment action taken: …; authorities notified and times: …; estimated quantity: …; Oil Record Book entry completed.',
    },
    sources: {
      tr: ['MARPOL 73/78 Ek I Kural 37 (IMO)', 'MARPOL Protokol I — olay raporlama (IMO)'],
      en: ['MARPOL 73/78 Annex I Reg. 37 (IMO)', 'MARPOL Protocol I — Incident Reporting (IMO)'],
    },
  }),
  makeCard({
    id: 'sar',
    title: {
      tr: 'SAR — Tehlike, denize adam, gemiyi terk',
      en: 'SAR — Distress, Man Overboard & Abandon Ship',
    },
    summary: {
      tr: 'Çatışma, denize adam veya gemiyi terk durumunda tehlike çağrısı ve kurtarma koordinasyonu.',
      en: 'Distress alerting, muster, and rescue coordination for distress, MOB, or abandon ship.',
    },
    keywords: {
      tr: ['mayday', 'denize adam', 'mob', 'terk', 'can salı', 'tehlike', 'arama kurtarma', 'sar', 'iamsar', 'vhf', 'dsc'],
      en: ['mayday', 'man overboard', 'mob', 'abandon ship', 'liferaft', 'distress', 'search and rescue', 'sar', 'iamsar', 'vhf', 'dsc'],
    },
    steps: [
      makeStep(
        'sar-s1',
        {
          tr: 'MAYDAY çağrısı: VHF kanal 16 ve DSC ile tehlike uyarısı; gemi adı, konum, tehlike türü, yardım ihtiyacı, kişi sayısı.',
          en: 'Transmit MAYDAY: alert on VHF Ch. 16 and DSC with vessel name, position, nature of distress, assistance required, and persons on board.',
        },
        {
          tr: 'Genel alarmı verin; denize adam varsa can simidi atın ve konumu işaretleyin.',
          en: 'Sound the general alarm; for MOB deploy lifebuoy and mark GPS/ECDIS position.',
        }
      ),
      makeStep('sar-s2', {
        tr: 'Kurtarma koordinasyon merkeziyle IAMSAR usulüne göre haberleşin; sahadaki koordinatörün talimatlarına uyun.',
        en: 'Communicate with the RCC/MRCC per IAMSAR procedures and follow On-Scene Coordinator instructions.',
      }),
      makeStep('sar-s3', {
        tr: 'Güncel konum, yön-hız ve tahmini varış (ETA) bilgisini düzenli olarak bildirin.',
        en: 'Provide regular updates on position, course, speed, and ETA.',
      }),
      makeStep('sar-s4', {
        tr: 'Mürettebat ve yolcu sayımı: toplanma yerlerinde sayın; eksikleri koordinasyon merkezine bildirin.',
        en: 'Conduct crew and passenger muster at assembly stations; report any missing persons to RCC.',
      }),
      makeStep('sar-s5', {
        tr: 'Can salı ve filikaları hazırlayın; gemiyi terk emri yalnızca kaptandan gelir. Telsiz, konum işaret vericisi ve acil durum çantasını alın.',
        en: 'Prepare liferafts and survival craft; abandon ship order is issued solely by the Master. Take portable VHF, EPIRB/SART, and grab bag.',
      }),
    ],
    legalBasis: {
      tr: [
        'SOLAS Kural V/33 — Tehlikedeki kişilere yardım yükümlülüğü ve usulleri',
        'SOLAS Bölüm IV — Telsiz haberleşmesi (GMDSS)',
        'SOLAS Bölüm III — Can kurtarma araçları ve düzenlemeleri',
        'BM Deniz Hukuku Sözleşmesi (UNCLOS) Madde 98 — Yardım yükümlülüğü',
        'IAMSAR El Kitabı (IMO/ICAO)',
      ],
      en: [
        'SOLAS Reg. V/33 — Distress situations: obligations and procedures',
        'SOLAS Chapter IV — Radiocommunications (GMDSS)',
        'SOLAS Chapter III — Life-saving appliances and arrangements',
        'UNCLOS Article 98 — Duty to render assistance',
        'IAMSAR Manual (IMO/ICAO)',
      ],
    },
    callRoles: [R_RCC, R_DPA, R_AGENT, R_COAST],
    logNote: {
      tr: 'Saat/konum: …; olay: tehlike/denize adam/terk; MAYDAY saati ve kanalı: …; koordinasyon merkezi: …; sayım sonucu: …; kurtarılan/kayıp: …',
      en: 'Time/position: …; incident: distress/MOB/abandon ship; MAYDAY time & channel: …; RCC/MRCC: …; muster count: …; rescued/missing: …',
    },
    sources: {
      tr: ['SOLAS Bölüm V ve IV (IMO)', 'IAMSAR El Kitabı (IMO/ICAO)', 'UNCLOS Madde 98 (BM)'],
      en: ['SOLAS Chapters V & IV (IMO)', 'IAMSAR Manual (IMO/ICAO)', 'UNCLOS Article 98 (UN)'],
    },
  }),
  makeCard({
    id: 'yangin',
    title: { tr: 'Yangın', en: 'Fire On Board' },
    summary: {
      tr: 'Gemide yangın: alarm, söndürme, sınırlandırma, bildirim.',
      en: 'Shipboard fire response: alarm, attack, boundary cooling, isolation, and notification.',
    },
    keywords: {
      tr: ['yangın', 'duman', 'söndürme', 'yangın pompası', 'karbondioksit', 'solas'],
      en: ['fire', 'smoke', 'extinguishing', 'fire pump', 'co2', 'solas'],
    },
    steps: [
      makeStep('yangin-s1', {
        tr: 'Yangın alarmını verin; yerini ve türünü (elektrik, yakıt, kabin) belirleyin; kaptana ve köprüye bildirin.',
        en: 'Sound the fire alarm; identify location and class (electrical, fuel, accommodation); report to the Master and bridge.',
      }),
      makeStep('yangin-s2', {
        tr: 'Yangın ekibini görevlendirin; yangın pompasını çalıştırın; uygun söndürücüyü kullanın.',
        en: 'Deploy fire teams, start fire pumps, and apply the appropriate extinguishing medium.',
      }),
      makeStep('yangin-s3', {
        tr: 'Sınırlandırın: yangın kapılarını kapatın, havalandırmayı durdurun, yakıt ve yağ vanalarını uzaktan kapatın, çevre bölmeleri soğutun.',
        en: 'Contain the fire: close fire doors, stop ventilation, activate remote fuel/lube oil shut-offs, and cool adjacent boundaries.',
      }),
      makeStep('yangin-s4', {
        tr: 'Şirkete ve gerekiyorsa kıyı otoritelerine bildirin; kontrol dışıysa MAYDAY (VHF 16 / DSC) verin.',
        en: 'Notify the company and coastal authorities as required; transmit MAYDAY (VHF 16 / DSC) if uncontrolled.',
      }),
      makeStep('yangin-s5', {
        tr: 'Sayım yapın; sabit söndürme sistemi kullanımına yalnızca sayımdan ve bölme kapatılmasından sonra kaptan karar verir.',
        en: 'Complete headcount; fixed fire-extinguishing release is authorized only by the Master after full muster and space sealing.',
      }),
    ],
    legalBasis: {
      tr: [
        'SOLAS Bölüm II-2 — Yangından korunma, yangın algılama ve söndürme',
        'ISM Kodu Madde 8 — Acil durumlara hazırlık',
      ],
      en: [
        'SOLAS Chapter II-2 — Fire protection, fire detection and fire extinction',
        'ISM Code Section 8 — Emergency preparedness',
      ],
    },
    callRoles: [R_DPA, R_COAST, R_RCC, R_AGENT, R_CLASS],
    logNote: {
      tr: 'Saat/konum: …; yangın yeri ve türü: …; alarm saati: …; kullanılan söndürme yöntemi: …; sayım sonucu: …; bildirim yapılan makamlar: …',
      en: 'Time/position: …; fire location & class: …; alarm time: …; extinguishing method used: …; muster count: …; authorities notified: …',
    },
    sources: {
      tr: ['SOLAS Bölüm II-2 (IMO)', 'ISM Kodu (IMO)'],
      en: ['SOLAS Chapter II-2 (IMO)', 'ISM Code (IMO)'],
    },
  }),
  makeCard({
    id: 'catma',
    title: { tr: 'Çatışma ve hasar kontrol', en: 'Collision & Damage Control' },
    summary: {
      tr: 'Başka bir gemiyle çatışma sonrası ilk önlemler ve su geçirmez bölme kontrolü.',
      en: 'Immediate actions after vessel collision, flooding checks, and watertight integrity.',
    },
    keywords: {
      tr: ['çatma', 'çatışma', 'çarpışma', 'hasar', 'su alma', 'su geçirmez', 'yolcu gemisi', 'colreg'],
      en: ['collision', 'allision', 'damage', 'flooding', 'watertight', 'passenger ship', 'colreg'],
    },
    steps: [
      makeStep('catma-s1', {
        tr: 'Makineleri durdurun veya manevra yapın; genel alarmı verin ve köprüde komutayı sağlayın.',
        en: 'Stop engines or maneuver clear; sound the general alarm and establish bridge command.',
      }),
      makeStep('catma-s2', {
        tr: 'Yaralıları ve eksik kişileri belirleyin; ilk yardımı başlatın; sayım yapın.',
        en: 'Account for injuries and missing persons; initiate first aid and complete muster.',
      }),
      makeStep('catma-s3', {
        tr: 'Hasar kontrol: su alma, tank ve sintine seviyeleri; yolcu gemisinde su geçirmez kapıları kapatın; yatma ve stabiliteyi izleyin.',
        en: 'Damage control: sound tanks and bilges for flooding; close watertight doors on passenger vessels; monitor list and stability.',
      }),
      makeStep('catma-s4', {
        tr: 'Diğer gemiye yardım edin; tehlikeye yol açmıyorsa gemi adı ve limanlarını karşılıklı bildirin. Şirkete ve gerekiyorsa kıyı otoritelerine bildirin.',
        en: 'Render assistance to the other vessel if safe to do so; exchange vessel names and ports of registry. Notify company and coastal authorities.',
      }),
      makeStep('catma-s5', {
        tr: 'Kirlilik riski varsa SOPEP kartına geçin; seyir defterine olayı yazın; kayıtları ve fotoğrafları saklayın.',
        en: 'Escalate to the SOPEP card if pollution is threatened; log the incident and preserve VDR/ECDIS records and photographs.',
      }),
    ],
    legalBasis: {
      tr: [
        'COLREG 1972 — Çatışmayı önleme kuralları',
        'SOLAS Bölüm II-1 — Bölmelendirme ve stabilite (yolcu gemisi su geçirmez bölmeler)',
        'BM Deniz Hukuku Sözleşmesi (UNCLOS) Madde 98 — Yardım yükümlülüğü',
      ],
      en: [
        'COLREG 1972 — International Regulations for Preventing Collisions at Sea',
        'SOLAS Chapter II-1 — Subdivision and stability (passenger ship watertight integrity)',
        'UNCLOS Article 98 — Duty to render assistance',
      ],
    },
    callRoles: [R_DPA, R_COAST, R_CLASS, R_PNI, R_AGENT],
    logNote: {
      tr: 'Saat/konum: …; olay: çatışma; karşı gemi: …; yaralı/eksik: …; hasar ve su alma durumu: …; yapılan bildirimler: …; kayıtlar saklandı.',
      en: 'Time/position: …; incident: collision; other vessel: …; injured/missing: …; damage & flooding status: …; notifications sent: …; records preserved.',
    },
    sources: {
      tr: ['COLREG 1972 (IMO)', 'SOLAS Bölüm II-1 (IMO)', 'UNCLOS Madde 98 (BM)'],
      en: ['COLREG 1972 (IMO)', 'SOLAS Chapter II-1 (IMO)', 'UNCLOS Article 98 (UN)'],
    },
  }),
  makeCard({
    id: 'kirlilik',
    title: {
      tr: 'Deniz kirliliği (petrol dışı)',
      en: 'Marine Pollution (Non-Oil / NLS & Harmful Substances)',
    },
    summary: {
      tr: 'Zararlı sıvı, ambalajlı madde veya diğer kirletici boşalması: tanımla, durdur, bildir.',
      en: 'Release of noxious liquid, packaged harmful substance, or other pollutant: identify, stop, notify.',
    },
    keywords: {
      tr: ['kirlilik', 'kimyasal', 'zararlı madde', 'atık', 'boşalma', 'marpol', 'smpep'],
      en: ['pollution', 'chemical', 'noxious', 'harmful substance', 'waste', 'discharge', 'marpol', 'smpep'],
    },
    steps: [
      makeStep('kirlilik-s1', {
        tr: 'Kaynağı durdurun veya azaltın; tehlikeli bölgeyi sınırlayın.',
        en: 'Stop or minimize release at the source and cordon off the hazard area.',
      }),
      makeStep('kirlilik-s2', {
        tr: 'Maddeyi tanımlayın: yük belgesi ve güvenlik bilgi formundaki tehlike ve müdahale bilgilerini okuyun.',
        en: 'Identify the substance: consult cargo manifest and Safety Data Sheet (SDS) for hazard and response instructions.',
      }),
      makeStep('kirlilik-s3', {
        tr: 'Personel güvenliği: koruyucu donanım, havalandırma, gerekiyorsa bölgeyi boşaltın.',
        en: 'Protect personnel: don required PPE, manage ventilation, and evacuate affected spaces if needed.',
      }),
      makeStep('kirlilik-s4', {
        tr: 'Şirkete ve en yakın kıyı devletine/liman otoritesine gecikmeden bildirin (ne, nerede, ne kadar, alınan önlem).',
        en: 'Notify the company and nearest coastal state/port authority immediately (substance, position, quantity, actions taken).',
      }),
      makeStep('kirlilik-s5', {
        tr: 'Gemideki ilgili acil durum planını uygulayın ve olayı ilgili kayıt defterine ve seyir defterine yazın.',
        en: 'Follow the applicable shipboard emergency plan (SMPEP) and record the incident in the Cargo/Garbage Record Book and deck log.',
      }),
    ],
    legalBasis: {
      tr: [
        'MARPOL Madde 8 ve Protokol I — Kirlilik olaylarının raporlanması',
        'MARPOL Ek II Kural 17 — Zararlı sıvı maddeler için gemi deniz kirliliği acil durum planı',
      ],
      en: [
        'MARPOL Article 8 & Protocol I — Reporting of pollution incidents',
        'MARPOL Annex II Reg. 17 — Shipboard Marine Pollution Emergency Plan for Noxious Liquid Substances (SMPEP)',
      ],
    },
    callRoles: [R_DPA, R_COAST, R_AGENT, R_PNI],
    logNote: {
      tr: 'Saat/konum: …; madde ve tahmini miktar: …; durdurma önlemi: …; bildirim yapılan makamlar ve saatleri: …; kayıt defteri girişi yapıldı.',
      en: 'Time/position: …; substance & estimated quantity: …; containment action: …; authorities notified and times: …; record book entry completed.',
    },
    sources: {
      tr: ['MARPOL 73/78 Madde 8 ve Protokol I (IMO)', 'MARPOL Ek II Kural 17 (IMO)'],
      en: ['MARPOL 73/78 Article 8 & Protocol I (IMO)', 'MARPOL Annex II Reg. 17 (IMO)'],
    },
  }),
  makeCard({
    id: 'lof',
    title: {
      tr: "Kurtarma — Lloyd's Open Form (LOF 2020)",
      en: "Salvage — Lloyd's Open Form (LOF 2020)",
    },
    summary: {
      tr: 'Kurtarıcı yardım teklif ettiğinde sözleşme, SCOPIC ve kayıt adımları.',
      en: 'Contracting, SCOPIC clause, and logging steps when salvage assistance is offered.',
    },
    keywords: {
      tr: ['lof', 'lloyd', 'kurtarma', 'kurtarıcı', 'salvage', 'scopic', 'no cure no pay', 'römorkaj', 'sözleşme', 'imza'],
      en: ['lof', 'lloyd', 'salvage', 'salvor', 'scopic', 'no cure no pay', 'towage', 'contract', 'signature'],
    },
    steps: [
      makeStep('lof-s1', {
        tr: 'Şirkete, P&I kulübüne ve kasko sigortacısına danışın; zaman yoksa ve tehlike sürüyorsa karar kaptanındır.',
        en: 'Consult the company, P&I club, and H&M underwriters; if imminent peril prevents delay, authority rests with the Master.',
      }),
      makeStep(
        'lof-s2',
        {
          tr: '"No Cure – No Pay" ilkesini hatırlayın: yararlı sonuç alınmazsa kurtarıcıya ödeme yapılmaz.',
          en: 'Remember the "No Cure – No Pay" principle: no salvage award is payable without a useful result.',
        },
        {
          tr: 'Çevre tehdidi varsa SCOPIC maddesi kurtarıcıya özel tazminat güvencesi verir; devreye alınışını P&I kulübüyle görüşün.',
          en: 'Where environmental threat exists, the SCOPIC clause provides special compensation security; coordinate invocation with the P&I club.',
        }
      ),
      makeStep(
        'lof-s3',
        {
          tr: 'Sözleşmeyi imzalamadan önce metni okuyun; kaptan, gemi/yük/navlun/yakıt malikleri adına acente sıfatıyla imzalar.',
          en: 'Review the text before signing; the Master signs as agent for the owners of vessel, cargo, freight, and bunkers.',
        },
        {
          tr: 'İmza, her maliki ayrı ayrı bağlar; kaptanı kişisel olarak bağlamaz.',
          en: 'Signature binds each property owner severally and does not bind the Master personally.',
        }
      ),
      makeStep('lof-s4', {
        tr: "Sözleşmenin yapıldığını şirkete, P&I kulübüne ve yük ilgililerine bildirin; Lloyd's Kurtarma Tahkim Birimine bildirimin yapıldığını doğrulayın (ek anlaşmalar dahil).",
        en: "Notify the company, P&I club, and cargo interests of signing; confirm notification to Lloyd's Salvage Arbitration Branch (including side agreements).",
      }),
      makeStep('lof-s5', {
        tr: 'Kayıt tutun: kurtarıcının adı, saatler, konum, verilen yardım, gemi durumu, görüşmeler, fotoğraflar; seyir defterine yazın.',
        en: 'Maintain detailed logs: salvor name, timestamps, position, services rendered, vessel condition, communications, and photos; enter in deck log.',
      }),
    ],
    legalBasis: {
      tr: [
        "Lloyd's Open Form (LOF 2020) ve Lloyd's Salvage Arbitration Clauses (LSAC 2020)",
        'SCOPIC Maddesi (Special Compensation P&I Clause)',
        '1989 Uluslararası Kurtarma Sözleşmesi — Madde 6 (kaptanın sözleşme yetkisi), Madde 12 (yararlı sonuç), Madde 14 (özel tazminat)',
      ],
      en: [
        "Lloyd's Open Form (LOF 2020) and Lloyd's Salvage Arbitration Clauses (LSAC 2020)",
        'SCOPIC Clause (Special Compensation P&I Clause)',
        'International Convention on Salvage 1989 — Art. 6 (Master authority), Art. 12 (useful result), Art. 14 (special compensation)',
      ],
    },
    callRoles: [R_DPA, R_PNI, R_SALVOR, R_AGENT, R_CLASS],
    logNote: {
      tr: 'Saat/konum: …; kurtarıcı: …; sözleşme türü: LOF 2020 (SCOPIC var/yok): …; imza saati ve imzalayan: …; bildirim yapılanlar: …; kurtarma sürecinin saatli özeti: …',
      en: 'Time/position: …; salvor: …; contract type: LOF 2020 (SCOPIC invoked yes/no): …; signing time & signatory: …; parties notified: …; chronological salvage summary: …',
    },
    sources: {
      tr: [
        "Lloyd's Open Form 2020 (Lloyd's)",
        "Lloyd's Salvage Arbitration Clauses 2020",
        '1989 Uluslararası Kurtarma Sözleşmesi (IMO)',
      ],
      en: [
        "Lloyd's Open Form 2020 (Lloyd's)",
        "Lloyd's Salvage Arbitration Clauses 2020",
        'International Convention on Salvage 1989 (IMO)',
      ],
    },
  }),
];

/* -------------------------------------------------------------------------- */
/*  Saf fonksiyonlar                                                          */
/* -------------------------------------------------------------------------- */

export interface CardProgress {
  done: number;
  total: number;
  /** 0–100, tam sayıya yuvarlanmış. */
  pct: number;
  complete: boolean;
  /** İşaretlenmemiş ilk adım (yoksa null). */
  nextStepId: string | null;
}

/** Yalnızca karta ait ve tekrarsız adımlar sayılır. */
export function cardProgress(card: EmergencyCard, checkedStepIds: readonly string[]): CardProgress {
  const checked = new Set(checkedStepIds);
  const total = card.steps.length;
  const done = card.steps.filter((s) => checked.has(s.id)).length;
  const next = card.steps.find((s) => !checked.has(s.id));
  return {
    done,
    total,
    pct: total === 0 ? 0 : Math.round((done / total) * 100),
    complete: total > 0 && done === total,
    nextStepId: next ? next.id : null,
  };
}

/** Türkçe büyük/küçük harf ve aksan duyarsız karşılaştırma anahtarı. */
export function normalizeTr(text: string): string {
  return text
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cardSearchText(card: EmergencyCard): string {
  return normalizeTr(
    [
      card.titleTr,
      card.summaryTr,
      ...card.keywordsTr,
      ...card.steps.map((s) => s.textTr),
      ...card.legalBasis,
      ...card.callRoles.map((r) => r.roleTr),
      CARD_SEARCH_ALIASES.get(card.id) ?? '',
    ].join(' ')
  );
}

/** Empty query returns all cards; all whitespace-separated tokens must match. */
export function filterCards(cards: readonly EmergencyCard[], query: string): EmergencyCard[] {
  const tokens = normalizeTr(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return [...cards];
  return cards.filter((c) => {
    const hay = cardSearchText(c);
    return tokens.every((t) => hay.includes(t));
  });
}

/** Card progress calculation evidence — derived from the same `cardProgress` function. */
export function cardEvidence(card: EmergencyCard, checkedStepIds: readonly string[]): CalcEvidence {
  const p = cardProgress(card, checkedStepIds);
  return {
    titleTr: pickLocaleText({
      tr: `${card.titleTr} — ilerleme`,
      en: `${card.titleTr} — progress`,
    }),
    formulaTr: pickLocaleText({
      tr: 'İlerleme = tamamlanan ÷ toplam adım',
      en: 'Progress = completed ÷ total steps',
    }),
    inputs: [
      {
        labelTr: pickLocaleText({ tr: 'Tamamlanan adım', en: 'Completed steps' }),
        value: p.done,
      },
      {
        labelTr: pickLocaleText({ tr: 'Toplam adım', en: 'Total steps' }),
        value: p.total,
      },
    ],
    steps: [
      {
        labelTr: pickLocaleText({ tr: 'Oran', en: 'Ratio' }),
        expression: `${p.done} ÷ ${p.total}`,
        value: pickLocaleText({ tr: `%${p.pct}`, en: `${p.pct}%` }),
      },
    ],
    resultLabelTr: pickLocaleText({ tr: 'İlerleme', en: 'Progress' }),
    resultValue: pickLocaleText({
      tr: `${p.done}/${p.total} adım (%${p.pct})`,
      en: `${p.done}/${p.total} steps (${p.pct}%)`,
    }),
    basisTr: `${card.sourcesTr.join('; ')}. ${emergencyDisclaimer()}`,
  };
}
