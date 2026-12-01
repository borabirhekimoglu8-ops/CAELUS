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
/** Referans tablo güvenilirliği (≤ 85). */
export const EMERGENCY_TABLE_RELIABILITY = 80;
export const EMERGENCY_TABLE_SOURCE_TR = 'Acil eylem kartları — IMO/Lloyd\'s metinlerinden derlenen referans tablo';

export const EMERGENCY_DISCLAIMER_TR =
  'Hukuki/yönetsel tavsiye değildir; şirketin onaylı SMS/SOPEP planı esastır.';

export const LOCAL_NUMBER_PROMPT_TR = 'Şirket acil durum planındaki numarayı girin';

/* -------------------------------------------------------------------------- */
/*  Ortak rol tanımları (telefon/e-posta yok)                                 */
/* -------------------------------------------------------------------------- */

const R_DPA: EmergencyCallRole = {
  id: 'dpa',
  roleTr: 'Şirket — Atanmış Kişi (DPA) / acil durum merkezi',
  whyTr: 'Şirket acil durum organizasyonunu devreye sokar (ISM Kodu Madde 8).',
};
const R_AGENT: EmergencyCallRole = {
  id: 'agent',
  roleTr: 'Acente',
  whyTr: 'Liman otoriteleri, römorkör ve yerel hizmetlerle koordinasyon.',
};
const R_CLASS: EmergencyCallRole = {
  id: 'class',
  roleTr: 'Klas kuruluşu',
  whyTr: 'Hasar sonrası stabilite/mukavemet desteği ve sörvey.',
};
const R_PNI: EmergencyCallRole = {
  id: 'pni',
  roleTr: 'P&I kulübü (veya yerel muhabiri)',
  whyTr: 'Sorumluluk, kirlilik müdahalesi ve kurtarma sözleşmesi danışmanlığı.',
};
const R_COAST: EmergencyCallRole = {
  id: 'coast',
  roleTr: 'En yakın kıyı devleti / liman otoritesi',
  whyTr: 'Olay raporu ve müdahale koordinasyonu.',
};
const R_RCC: EmergencyCallRole = {
  id: 'rcc',
  roleTr: 'Kurtarma koordinasyon merkezi (RCC/MRCC)',
  whyTr: 'Arama-kurtarma koordinasyonu; ilk temas MAYDAY ile VHF 16 / DSC üzerinden.',
};
const R_SALVOR: EmergencyCallRole = {
  id: 'salvor',
  roleTr: 'Kurtarma firması (kurtarıcı)',
  whyTr: 'Sözleşme şartlarının görüşüldüğü taraf.',
};

/* -------------------------------------------------------------------------- */
/*  Kartlar                                                                   */
/* -------------------------------------------------------------------------- */

export const EMERGENCY_CARDS: readonly EmergencyCard[] = [
  {
    id: 'sopep',
    titleTr: 'SOPEP — Petrol kirliliği',
    summaryTr: 'Petrol dökülmesi veya dökülme tehlikesi: durdur, kontrol et, bildir, temizle.',
    keywordsTr: ['petrol', 'yakıt', 'akaryakıt', 'dökülme', 'sızıntı', 'ikmal', 'bunker', 'marpol', 'sopep'],
    steps: [
      {
        id: 'sopep-s1',
        textTr: 'Kaynağı durdurun veya azaltın: transferi/ikmali ve pompaları durdurun, vanaları kapatın, genel alarm verin.',
      },
      {
        id: 'sopep-s2',
        textTr: 'Güverte ve makine dairesini kontrol edin: kaçak yeri, tank seviyeleri, denize akış, savak tıpaları, yatma/stabilite.',
        hintTr: 'Ateş ve kıvılcım kaynaklarını önleyin.',
      },
      {
        id: 'sopep-s3',
        textTr: 'Ön raporlama: şirket atanmış kişisine ve en yakın kıyı devletine/liman otoritesine gecikmeden bildirin.',
        hintTr: 'Fiili veya muhtemel boşalma bildirilir. Rapor: gemi kimliği, tarih-saat-konum, petrol türü ve tahmini miktar, alınan önlem, istenen yardım.',
      },
      {
        id: 'sopep-s4',
        textTr: 'Gemideki SOPEP planının ilgili senaryo listesini uygulayın; dökülmeyi sınırlayın (emici malzeme, toplama kapları).',
      },
      {
        id: 'sopep-s5',
        textTr: 'Temizliği yetkililerle koordineli yürütün; dağıtıcı madde yalnızca kıyı devletinin izniyle kullanılır. Olayı kayıt altına alın.',
      },
    ],
    legalBasis: [
      'MARPOL Ek I Kural 37 — Gemi Petrol Kirliliği Acil Durum Planı (tankerlerde 150 GT ve üzeri, diğer gemilerde 400 GT ve üzeri)',
      'MARPOL Madde 8 ve Protokol I — Kirlilik olaylarının raporlanması',
      'MARPOL Ek I Kural 17 — Petrol Kayıt Defteri (kaza sonucu boşalmaların kaydı)',
    ],
    callRoles: [R_DPA, R_COAST, R_AGENT, R_PNI, R_CLASS],
    logNoteTr:
      'Saat/konum: …; olay: petrol dökülmesi/tehlikesi; durdurma önlemi alındı: …; bildirim yapılan makamlar ve saatleri: …; tahmini miktar: …; Petrol Kayıt Defteri girişi yapıldı.',
    sourcesTr: ['MARPOL 73/78 Ek I Kural 37 (IMO)', 'MARPOL Protokol I — olay raporlama (IMO)'],
  },
  {
    id: 'sar',
    titleTr: 'SAR — Tehlike, denize adam, gemiyi terk',
    summaryTr: 'Çatışma, denize adam veya gemiyi terk durumunda tehlike çağrısı ve kurtarma koordinasyonu.',
    keywordsTr: ['mayday', 'denize adam', 'mob', 'terk', 'can salı', 'tehlike', 'arama kurtarma', 'sar', 'iamsar', 'vhf', 'dsc'],
    steps: [
      {
        id: 'sar-s1',
        textTr: 'MAYDAY çağrısı: VHF kanal 16 ve DSC ile tehlike uyarısı; gemi adı, konum, tehlike türü, yardım ihtiyacı, kişi sayısı.',
        hintTr: 'Genel alarmı verin; denize adam varsa can simidi atın ve konumu işaretleyin.',
      },
      {
        id: 'sar-s2',
        textTr: 'Kurtarma koordinasyon merkeziyle IAMSAR usulüne göre haberleşin; sahadaki koordinatörün talimatlarına uyun.',
      },
      {
        id: 'sar-s3',
        textTr: 'Güncel konum, yön-hız ve tahmini varış (ETA) bilgisini düzenli olarak bildirin.',
      },
      {
        id: 'sar-s4',
        textTr: 'Mürettebat ve yolcu sayımı: toplanma yerlerinde sayın; eksikleri koordinasyon merkezine bildirin.',
      },
      {
        id: 'sar-s5',
        textTr: 'Can salı ve filikaları hazırlayın; gemiyi terk emri yalnızca kaptandan gelir. Telsiz, konum işaret vericisi ve acil durum çantasını alın.',
      },
    ],
    legalBasis: [
      'SOLAS Kural V/33 — Tehlikedeki kişilere yardım yükümlülüğü ve usulleri',
      'SOLAS Bölüm IV — Telsiz haberleşmesi (GMDSS)',
      'SOLAS Bölüm III — Can kurtarma araçları ve düzenlemeleri',
      'BM Deniz Hukuku Sözleşmesi (UNCLOS) Madde 98 — Yardım yükümlülüğü',
      'IAMSAR El Kitabı (IMO/ICAO)',
    ],
    callRoles: [R_RCC, R_DPA, R_AGENT, R_COAST],
    logNoteTr:
      'Saat/konum: …; olay: tehlike/denize adam/terk; MAYDAY saati ve kanalı: …; koordinasyon merkezi: …; sayım sonucu: …; kurtarılan/kayıp: …',
    sourcesTr: ['SOLAS Bölüm V ve IV (IMO)', 'IAMSAR El Kitabı (IMO/ICAO)', 'UNCLOS Madde 98 (BM)'],
  },
  {
    id: 'yangin',
    titleTr: 'Yangın',
    summaryTr: 'Gemide yangın: alarm, söndürme, sınırlandırma, bildirim.',
    keywordsTr: ['yangın', 'duman', 'söndürme', 'yangın pompası', 'karbondioksit', 'solas'],
    steps: [
      {
        id: 'yangin-s1',
        textTr: 'Yangın alarmını verin; yerini ve türünü (elektrik, yakıt, kabin) belirleyin; kaptana ve köprüye bildirin.',
      },
      {
        id: 'yangin-s2',
        textTr: 'Yangın ekibini görevlendirin; yangın pompasını çalıştırın; uygun söndürücüyü kullanın.',
      },
      {
        id: 'yangin-s3',
        textTr: 'Sınırlandırın: yangın kapılarını kapatın, havalandırmayı durdurun, yakıt ve yağ vanalarını uzaktan kapatın, çevre bölmeleri soğutun.',
      },
      {
        id: 'yangin-s4',
        textTr: 'Şirkete ve gerekiyorsa kıyı otoritelerine bildirin; kontrol dışıysa MAYDAY (VHF 16 / DSC) verin.',
      },
      {
        id: 'yangin-s5',
        textTr: 'Sayım yapın; sabit söndürme sistemi kullanımına yalnızca sayımdan ve bölme kapatılmasından sonra kaptan karar verir.',
      },
    ],
    legalBasis: [
      'SOLAS Bölüm II-2 — Yangından korunma, yangın algılama ve söndürme',
      'ISM Kodu Madde 8 — Acil durumlara hazırlık',
    ],
    callRoles: [R_DPA, R_COAST, R_RCC, R_AGENT, R_CLASS],
    logNoteTr:
      'Saat/konum: …; yangın yeri ve türü: …; alarm saati: …; kullanılan söndürme yöntemi: …; sayım sonucu: …; bildirim yapılan makamlar: …',
    sourcesTr: ['SOLAS Bölüm II-2 (IMO)', 'ISM Kodu (IMO)'],
  },
  {
    id: 'catma',
    titleTr: 'Çatışma ve hasar kontrol',
    summaryTr: 'Başka bir gemiyle çatışma sonrası ilk önlemler ve su geçirmez bölme kontrolü.',
    keywordsTr: ['çatma', 'çatışma', 'çarpışma', 'hasar', 'su alma', 'su geçirmez', 'yolcu gemisi', 'colreg'],
    steps: [
      {
        id: 'catma-s1',
        textTr: 'Makineleri durdurun veya manevra yapın; genel alarmı verin ve köprüde komutayı sağlayın.',
      },
      {
        id: 'catma-s2',
        textTr: 'Yaralıları ve eksik kişileri belirleyin; ilk yardımı başlatın; sayım yapın.',
      },
      {
        id: 'catma-s3',
        textTr: 'Hasar kontrol: su alma, tank ve sintine seviyeleri; yolcu gemisinde su geçirmez kapıları kapatın; yatma ve stabiliteyi izleyin.',
      },
      {
        id: 'catma-s4',
        textTr: 'Diğer gemiye yardım edin; tehlikeye yol açmıyorsa gemi adı ve limanlarını karşılıklı bildirin. Şirkete ve gerekiyorsa kıyı otoritelerine bildirin.',
      },
      {
        id: 'catma-s5',
        textTr: 'Kirlilik riski varsa SOPEP kartına geçin; seyir defterine olayı yazın; kayıtları ve fotoğrafları saklayın.',
      },
    ],
    legalBasis: [
      'COLREG 1972 — Çatışmayı önleme kuralları',
      'SOLAS Bölüm II-1 — Bölmelendirme ve stabilite (yolcu gemisi su geçirmez bölmeler)',
      'BM Deniz Hukuku Sözleşmesi (UNCLOS) Madde 98 — Yardım yükümlülüğü',
    ],
    callRoles: [R_DPA, R_COAST, R_CLASS, R_PNI, R_AGENT],
    logNoteTr:
      'Saat/konum: …; olay: çatışma; karşı gemi: …; yaralı/eksik: …; hasar ve su alma durumu: …; yapılan bildirimler: …; kayıtlar saklandı.',
    sourcesTr: ['COLREG 1972 (IMO)', 'SOLAS Bölüm II-1 (IMO)', 'UNCLOS Madde 98 (BM)'],
  },
  {
    id: 'kirlilik',
    titleTr: 'Deniz kirliliği (petrol dışı)',
    summaryTr: 'Zararlı sıvı, ambalajlı madde veya diğer kirletici boşalması: tanımla, durdur, bildir.',
    keywordsTr: ['kirlilik', 'kimyasal', 'zararlı madde', 'atık', 'boşalma', 'marpol', 'smpep'],
    steps: [
      {
        id: 'kirlilik-s1',
        textTr: 'Kaynağı durdurun veya azaltın; tehlikeli bölgeyi sınırlayın.',
      },
      {
        id: 'kirlilik-s2',
        textTr: 'Maddeyi tanımlayın: yük belgesi ve güvenlik bilgi formundaki tehlike ve müdahale bilgilerini okuyun.',
      },
      {
        id: 'kirlilik-s3',
        textTr: 'Personel güvenliği: koruyucu donanım, havalandırma, gerekiyorsa bölgeyi boşaltın.',
      },
      {
        id: 'kirlilik-s4',
        textTr: 'Şirkete ve en yakın kıyı devletine/liman otoritesine gecikmeden bildirin (ne, nerede, ne kadar, alınan önlem).',
      },
      {
        id: 'kirlilik-s5',
        textTr: 'Gemideki ilgili acil durum planını uygulayın ve olayı ilgili kayıt defterine ve seyir defterine yazın.',
      },
    ],
    legalBasis: [
      'MARPOL Madde 8 ve Protokol I — Kirlilik olaylarının raporlanması',
      'MARPOL Ek II Kural 17 — Zararlı sıvı maddeler için gemi deniz kirliliği acil durum planı',
    ],
    callRoles: [R_DPA, R_COAST, R_AGENT, R_PNI],
    logNoteTr:
      'Saat/konum: …; madde ve tahmini miktar: …; durdurma önlemi: …; bildirim yapılan makamlar ve saatleri: …; kayıt defteri girişi yapıldı.',
    sourcesTr: ['MARPOL 73/78 Madde 8 ve Protokol I (IMO)', 'MARPOL Ek II Kural 17 (IMO)'],
  },
  {
    id: 'lof',
    titleTr: 'Kurtarma — Lloyd\'s Open Form (LOF 2020)',
    summaryTr: 'Kurtarıcı yardım teklif ettiğinde sözleşme, SCOPIC ve kayıt adımları.',
    keywordsTr: ['lof', 'lloyd', 'kurtarma', 'kurtarıcı', 'salvage', 'scopic', 'no cure no pay', 'römorkaj', 'sözleşme', 'imza'],
    steps: [
      {
        id: 'lof-s1',
        textTr: 'Şirkete, P&I kulübüne ve kasko sigortacısına danışın; zaman yoksa ve tehlike sürüyorsa karar kaptanındır.',
      },
      {
        id: 'lof-s2',
        textTr: '"No Cure – No Pay" ilkesini hatırlayın: yararlı sonuç alınmazsa kurtarıcıya ödeme yapılmaz.',
        hintTr: 'Çevre tehdidi varsa SCOPIC maddesi kurtarıcıya özel tazminat güvencesi verir; devreye alınışını P&I kulübüyle görüşün.',
      },
      {
        id: 'lof-s3',
        textTr: 'Sözleşmeyi imzalamadan önce metni okuyun; kaptan, gemi/yük/navlun/yakıt malikleri adına acente sıfatıyla imzalar.',
        hintTr: 'İmza, her maliki ayrı ayrı bağlar; kaptanı kişisel olarak bağlamaz.',
      },
      {
        id: 'lof-s4',
        textTr: 'Sözleşmenin yapıldığını şirkete, P&I kulübüne ve yük ilgililerine bildirin; Lloyd\'s Kurtarma Tahkim Birimine bildirimin yapıldığını doğrulayın (ek anlaşmalar dahil).',
      },
      {
        id: 'lof-s5',
        textTr: 'Kayıt tutun: kurtarıcının adı, saatler, konum, verilen yardım, gemi durumu, görüşmeler, fotoğraflar; seyir defterine yazın.',
      },
    ],
    legalBasis: [
      "Lloyd's Open Form (LOF 2020) ve Lloyd's Salvage Arbitration Clauses (LSAC 2020)",
      'SCOPIC Maddesi (Special Compensation P&I Clause)',
      '1989 Uluslararası Kurtarma Sözleşmesi — Madde 6 (kaptanın sözleşme yetkisi), Madde 12 (yararlı sonuç), Madde 14 (özel tazminat)',
    ],
    callRoles: [R_DPA, R_PNI, R_SALVOR, R_AGENT, R_CLASS],
    logNoteTr:
      'Saat/konum: …; kurtarıcı: …; sözleşme türü: LOF 2020 (SCOPIC var/yok): …; imza saati ve imzalayan: …; bildirim yapılanlar: …; kurtarma sürecinin saatli özeti: …',
    sourcesTr: [
      "Lloyd's Open Form 2020 (Lloyd's)",
      "Lloyd's Salvage Arbitration Clauses 2020",
      '1989 Uluslararası Kurtarma Sözleşmesi (IMO)',
    ],
  },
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
    ].join(' ')
  );
}

/** Boş sorgu tüm kartları döndürür; birden çok sözcük varsa hepsi eşleşmelidir. */
export function filterCards(cards: readonly EmergencyCard[], query: string): EmergencyCard[] {
  const tokens = normalizeTr(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return [...cards];
  return cards.filter((c) => {
    const hay = cardSearchText(c);
    return tokens.every((t) => hay.includes(t));
  });
}

/** Kartın hesaplama kanıtı — ekrandaki ilerlemeyle aynı fonksiyondan. */
export function cardEvidence(card: EmergencyCard, checkedStepIds: readonly string[]): CalcEvidence {
  const p = cardProgress(card, checkedStepIds);
  return {
    titleTr: `${card.titleTr} — ilerleme`,
    formulaTr: 'İlerleme = tamamlanan ÷ toplam adım',
    inputs: [
      { labelTr: 'Tamamlanan adım', value: p.done },
      { labelTr: 'Toplam adım', value: p.total },
    ],
    steps: [
      {
        labelTr: 'Oran',
        expression: `${p.done} ÷ ${p.total}`,
        value: `%${p.pct}`,
      },
    ],
    resultLabelTr: 'İlerleme',
    resultValue: `${p.done}/${p.total} adım (%${p.pct})`,
    basisTr: `${card.sourcesTr.join('; ')}. ${EMERGENCY_DISCLAIMER_TR}`,
  };
}
