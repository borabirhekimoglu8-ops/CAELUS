import { pickLocaleText } from '../i18n/activeLocale';

export type KnowledgeSourceCategory =
  | 'Regulation'
  | 'Class & Maintenance'
  | 'Port Notice'
  | 'Commercial Tariff'
  | 'User Document'
  | 'Mevzuat'
  | 'Klas & Bakım'
  | 'Liman Duyurusu'
  | 'Ticari Tarife'
  | 'Kullanıcı Belgesi';

export interface KnowledgeSourceDocument {
  id: string;
  title: string;
  category: KnowledgeSourceCategory;
  sourceOrigin: string;
  capturedAt: string;
  checked: boolean;
  trustScore: number; // 0-100 Güven Puanı
  markdownContent: string;
}

export function localizeKnowledgeCategory(category: KnowledgeSourceCategory): KnowledgeSourceCategory {
  switch (category) {
    case 'Mevzuat':
    case 'Regulation':
      return pickLocaleText({ tr: 'Mevzuat', en: 'Regulation' });
    case 'Klas & Bakım':
    case 'Class & Maintenance':
      return pickLocaleText({ tr: 'Klas & Bakım', en: 'Class & Maintenance' });
    case 'Liman Duyurusu':
    case 'Port Notice':
      return pickLocaleText({ tr: 'Liman Duyurusu', en: 'Port Notice' });
    case 'Ticari Tarife':
    case 'Commercial Tariff':
      return pickLocaleText({ tr: 'Ticari Tarife', en: 'Commercial Tariff' });
    case 'Kullanıcı Belgesi':
    case 'User Document':
      return pickLocaleText({ tr: 'Kullanıcı Belgesi', en: 'User Document' });
  }
}

interface InitialKnowledgeSeed {
  id: string;
  title: { tr: string; en: string };
  category: { tr: KnowledgeSourceCategory; en: KnowledgeSourceCategory };
  sourceOrigin: { tr: string; en: string };
  capturedAt: string;
  checked: boolean;
  trustScore: number;
  markdownContent: { tr: string; en: string };
}

const INITIAL_KNOWLEDGE_SEEDS: readonly InitialKnowledgeSeed[] = [
  {
    id: 'src-schengen-2026',
    title: {
      tr: 'Ege Adaları Kapıda Vize ve Biyometrik Hudut Geçiş Esasları (2026)',
      en: 'Aegean Islands Express Gate-Visa & Biometric Border Rules (2026)',
    },
    category: { tr: 'Mevzuat', en: 'Regulation' },
    sourceOrigin: {
      tr: 'Deniz Hudut ve Liman İşletme Rehberi',
      en: 'Maritime Border & Port Operations Guide',
    },
    capturedAt: '2026-03-15',
    checked: true,
    trustScore: 96,
    markdownContent: {
      tr: '# Ege Adaları Kapıda Vize ve Biyometrik Geçiş 2026\n\nSamos (Vathy, Pythagorion), Sakız, Midilli, İstanköy (Kos) ve Rodos limanlarında 7 günlük ekspres kapıda vize uygulaması 2026 sezonunda devam etmektedir. Avrupa Birliği yeni biyometrik giriş sistemi nedeniyle ilk kez kayıt yaptıran yolcularda ortalama işlem süresi 75 saniyedir. Acenteler tarafından seferden 48 saat önce dijital yolcu manifestosu iletildiğinde gemi liman dönüş süresi 14 dakika kısalmaktadır.',
      en: '# Aegean Islands Express Gate-Visa & Biometric Entry 2026\n\nThe 7-day express gate-visa program remains active across Samos (Vathy, Pythagorion), Chios, Lesvos, Kos, and Rhodes ports for the 2026 season. Under the new EU biometric Entry/Exit System, first-time traveler enrollment averages 75 seconds. Submitting digital passenger pre-manifests 48 hours ahead via port agencies reduces vessel turnaround time by 14 minutes.',
    },
  },
  {
    id: 'src-solas-hsc',
    title: {
      tr: 'SOLAS Bölüm X Yüksek Hızlı Yolcu Gemileri İşletme ve Sörvey Kuralları',
      en: 'SOLAS Chapter X High-Speed Passenger Craft Operations & Survey Rules',
    },
    category: { tr: 'Klas & Bakım', en: 'Class & Maintenance' },
    sourceOrigin: {
      tr: 'Uluslararası Klas ve Deniz Emniyet Kuralları',
      en: 'International Classification & Maritime Safety Rules',
    },
    capturedAt: '2026-01-20',
    checked: true,
    trustScore: 98,
    markdownContent: {
      tr: '# Yüksek Hızlı Yolcu Tekneleri (HSC) Klas ve Sörvey Esasları\n\nSOLAS Bölüm X kapsamındaki alüminyum katamaran yolcu gemilerinde Yüksek Hızlı Tekne Emniyet Belgesi yıllık sörveye ve her yıl karina su altı/kızaklama muayenesine tabidir. Su jeti sevk ünitelerinde (KaMeWa / Rolls-Royce) aşınma halkası boşluğu, hidrolik kovan sızdırmazlığı ve katodik koruma anotları her 1.500 çalışma saatinde denetlenmelidir.',
      en: '# High-Speed Craft (HSC) Class & Survey Standards\n\nAluminum high-speed passenger catamarans under SOLAS Chapter X require annual High-Speed Craft Safety Certificate surveys and yearly hull bottom / slipway inspections. Waterjet propulsion units (KaMeWa / Rolls-Royce) require wear-ring clearance checks, hydraulic housing seal verification, and cathodic anode inspection every 1,500 operating hours.',
    },
  },
  {
    id: 'src-eu-ets-2026',
    title: {
      tr: '2026 Denizcilik Emisyon Ticaret Sistemi ve Yakıt Uyum Esasları',
      en: '2026 Maritime Emissions Trading System (EU ETS) & Fuel Compliance Rules',
    },
    category: { tr: 'Mevzuat', en: 'Regulation' },
    sourceOrigin: {
      tr: 'Avrupa Deniz Emniyeti ve Çevre Mevzuatı',
      en: 'European Maritime Safety & Environmental Regulation',
    },
    capturedAt: '2026-02-01',
    checked: true,
    trustScore: 95,
    markdownContent: {
      tr: '# 2026 Denizcilik Karbon ve Yakıt Rejimi\n\n1 Ocak 2026 itibarıyla denizcilik emisyon yükümlülüğü %100 oranında devreye girmiştir. Türkiye ile Yunanistan limanları arasındaki uluslararası seferlerde yakıt kaynaklı emisyonun %50 oranı kapsam dahilindedir; iki Yunan adası arasındaki hatlarda ise %100 kapsam uygulanır. 5.000 gros ton altındaki hızlı yolcu katamaranları doğrudan karbon teslim yükümlülüğünden muaf olmakla birlikte liman çevre harçlarında düşük kükürtlü deniz dizeli (MGO %0.1) kullanımı zorunludur.',
      en: '# 2026 Maritime Carbon & Fuel Regime\n\nEffective 1 January 2026, maritime EU ETS surrender phase-in reached 100%. Voyages between non-EU and EU ports carry 50% emissions coverage, while intra-EU island routes carry 100% coverage. Fast passenger catamarans under 5,000 GT are exempt from direct EU ETS surrender obligations, though low-sulfur marine gas oil (MGO 0.1%) remains mandatory for port environmental compliance.',
    },
  },
  {
    id: 'src-aegean-tariffs-2026',
    title: {
      tr: '2026 Ege Yolcu Hatları Bilet Tarifeleri ve Acente Komisyon Yapısı',
      en: '2026 Aegean Passenger Corridor Fare Tariffs & Agency Commission Structure',
    },
    category: { tr: 'Ticari Tarife', en: 'Commercial Tariff' },
    sourceOrigin: {
      tr: 'Ege Deniz Ticaret ve Hat Kıyas Raporu',
      en: 'Aegean Maritime Commerce & Corridor Benchmark Report',
    },
    capturedAt: '2026-04-10',
    checked: true,
    trustScore: 92,
    markdownContent: {
      tr: '# 2026 Ege Hatları Tarife ve Dağıtım Kanalları\n\nSığacık – Samos hattında yetişkin tek yön biletleri 35 € – 40 €, aynı gün gidiş-dönüş 45 €, farklı gün gidiş-dönüş 60 € bandındadır. Kuşadası – Samos hattında tek yön 39 € – 45 €, gidiş-dönüş 55 € – 60 € seviyesindedir. Çeşme – Sakız hattında tek yön 35 € – 42 €, Bodrum – Kos hattında 28 € – 38 € uygulanmaktadır. TÜRSAB acente komisyonları %12–15, küresel bilet platformları %14–18 bandındadır.',
      en: '# 2026 Aegean Corridor Tariffs & Distribution Channels\n\nOn Sigacik – Samos, adult one-way fares range €35–€40, same-day return €45, and open return €60. Kusadasi – Samos ranges €39–€45 one-way and €55–€60 return. Cesme – Chios operates at €35–€42 one-way and Bodrum – Kos at €28–€38. B2B regional agency commissions run 12–15%, and global online ticket aggregators run 14–18%.',
    },
  },
];

/** Notes that came with the app: they name no document, so nothing shows them as a checked source. */
export const isReadyNote = (id: string): boolean => INITIAL_KNOWLEDGE_SEEDS.some((s) => s.id === id);

export const INITIAL_KNOWLEDGE_SOURCES: KnowledgeSourceDocument[] = INITIAL_KNOWLEDGE_SEEDS.map(
  (s) => ({
    id: s.id,
    get title(): string {
      return pickLocaleText(s.title);
    },
    get category(): KnowledgeSourceCategory {
      return pickLocaleText(s.category);
    },
    get sourceOrigin(): string {
      return pickLocaleText(s.sourceOrigin);
    },
    capturedAt: s.capturedAt,
    checked: s.checked,
    trustScore: s.trustScore,
    get markdownContent(): string {
      return pickLocaleText(s.markdownContent);
    },
  })
);
