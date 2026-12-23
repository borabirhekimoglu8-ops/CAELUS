/** The operational modules (M01–M15), read by the home hub and by the world screen's search. */
import type { ModuleId } from '../platform/types';
import type { PassageDrawerId } from '../theme/caelusPalette';

export const OPERATIONAL_MODULES_15: ReadonlyArray<{
  code: string;
  id: ModuleId;
  group: 'nav' | 'comm' | 'fleet' | 'vault';
  titleTr: string;
  titleEn: string;
  summaryTr: string;
  summaryEn: string;
}> = [
  { code: 'M01', id: 'route_safety', group: 'nav', titleTr: 'Rota, UKC ve What-If Senaryoları', titleEn: 'Route, UKC & What-If Scenarios', summaryTr: 'SOLAS emniyet kapısı, çökme hesabı ve hız-yakıt optimumu', summaryEn: 'SOLAS safety gates, squat & speed-fuel optimization' },
  { code: 'M02', id: 'commercial_class', group: 'comm', titleTr: 'Ticari Satış, Fiyatlama ve 6 Kanal', titleEn: 'Commercial Sales & 6-Channel Pricing', summaryTr: 'Dinamik tarife, komisyon ve doluluk katkı analizi', summaryEn: 'Dynamic fare, commission & load-factor yield analysis' },
  { code: 'M03', id: 'agents_competitors', group: 'comm', titleTr: 'Liman Acenteleri ve Rakip Analizi', titleEn: 'Port Agencies & Competitor Analysis', summaryTr: 'Altın slot dağılımı, tarife karşılaştırması ve acente rehberi', summaryEn: 'Golden slots, tariff benchmarks & port agency directory' },
  { code: 'M04', id: 'operations_ports', group: 'nav', titleTr: 'Liman Operasyonu ve Rıhtım', titleEn: 'Port Operations & Berthing', summaryTr: 'Rıhtım uyumu, rampa açısı ve dönüş süresi yönetimi', summaryEn: 'Berth compatibility, ramp angle & turnaround ops' },
  { code: 'M05', id: 'port_dossier', group: 'vault', titleTr: 'Liman Ziyareti Dosyası (FAL 1–7)', titleEn: 'Port Call Dossier (FAL 1–7)', summaryTr: 'IMO FAL 1–7 formları, BIMCO SOF ve tek-tık ZIP arşivi', summaryEn: 'IMO FAL 1–7 forms, BIMCO SOF & 1-click ZIP package' },
  { code: 'M06', id: 'class_fleet', group: 'fleet', titleTr: 'Klas, Sertifika ve Filo Uyumu', titleEn: 'Class, Certificates & Fleet Compliance', summaryTr: '5 klas kuruluşu sörvey takvimi, CII ve AB ETS takibi', summaryEn: '5 class societies survey schedule, CII & EU ETS' },
  { code: 'M07', id: 'suppliers_legal', group: 'fleet', titleTr: 'Tedarikçi, Otorite ve Hukuk Masası', titleEn: 'Suppliers, Authorities & Legal Desk', summaryTr: 'Teklif skorlama, yaptırım taraması ve mevzuat uyumu', summaryEn: 'Quote scoring, sanctions screening & maritime law' },
  { code: 'M08', id: 'finance_cash', group: 'comm', titleTr: '52 Haftalık Nakit Akışı ve NPV/IRR', titleEn: '52-Week Cashflow & NPV/IRR', summaryTr: 'OTA tahsilat vadeleri, yakıt duyarlılığı ve kasa projeksiyonu', summaryEn: 'OTA collections, bunker sensitivity & cash projections' },
  { code: 'M09', id: 'crew_stcw', group: 'nav', titleTr: 'Mürettebat STCW ve Dinlenme Saatleri', titleEn: 'Crew STCW & Rest Hours', summaryTr: 'MLC/STCW 77 saat dinlenme kapısı ve vardiya uyumu', summaryEn: 'MLC/STCW 77h rest gate & watchkeeping compliance' },
  { code: 'M10', id: 'season_calendar', group: 'comm', titleTr: 'Sezonluk Doluluk ve Ek Sefer', titleEn: 'Season Calendar & Extra Sailings', summaryTr: 'Yoğun dönem kapasite planlaması ve sefer takvimi', summaryEn: 'Peak season capacity planning & sailing calendar' },
  { code: 'M11', id: 'fleet_investment', group: 'fleet', titleTr: 'Filo Yatırımı ve Dönüşüm Analizi', titleEn: 'Fleet Investment & Retrofit Analysis', summaryTr: 'Gemi yenileme, hibrit tahrik ve CAPEX geri dönüşü', summaryEn: 'Vessel renewal, hybrid propulsion & CAPEX payback' },
  { code: 'M12', id: 'network_strategy', group: 'comm', titleTr: 'Hat Ağı ve Filo Stratejisi', titleEn: 'Route Network & Fleet Strategy', summaryTr: 'Boş koridor keşfi ve çoklu hat kaynak dağılımı', summaryEn: 'Whitespace corridor discovery & multi-line allocation' },
  { code: 'M13', id: 'emergency_cards', group: 'nav', titleTr: 'Köprüüstü Acil Durum Kartları', titleEn: 'Bridge Emergency Action Cards', summaryTr: 'Yangın, karaya oturma, dümen arızası ve tahliye kontrolü', summaryEn: 'Fire, grounding, steering failure & evacuation checklists' },
  { code: 'M14', id: 'notebook', group: 'vault', titleTr: 'Yerel Bilgi Defteri ve Kaynaklar', titleEn: 'Local Knowledge Notebook & Sources', summaryTr: 'Atıflı mevzuat/belge indeksi ve çevrimdışı hibrit arama', summaryEn: 'Cited regulatory archive & offline hybrid search' },
  { code: 'M15', id: 'executive_report', group: 'vault', titleTr: 'Yönetici Raporu ve Kurul Paketi', titleEn: 'Executive Report & Board Pack', summaryTr: 'A4 PDF, formüllü .xlsx ve NATO DIANA Quad Chart dışa aktarımı', summaryEn: 'A4 PDF, live-formula .xlsx & NATO DIANA Quad Chart' },
];

type DrawerId = NonNullable<PassageDrawerId>;

/** Drawers of the passage screen that carry no M code. */
export const EXTRA_DRAWERS: ReadonlyArray<{ id: DrawerId; titleTr: string; titleEn: string }> = [
  { id: 'deck_logbook', titleTr: 'Güverte Jurnali', titleEn: 'Deck Logbook' },
  { id: 'correspondence', titleTr: 'Yazışma ve Çeviri', titleEn: 'Correspondence & Translation' },
  { id: 'autonomous_wave2', titleTr: 'Otonom Operasyonlar Merkezi', titleEn: 'Autonomous Operations Centre' },
];

/** `#/passage?module=<id>` opens that module as its card on the home screen does. */
export const moduleHref = (id: DrawerId): string => `#/passage?module=${id}`;

export function readModuleParam(hash: string): DrawerId | null {
  const id = new URLSearchParams(hash.split('?')[1] ?? '').get('module');
  return [...OPERATIONAL_MODULES_15, ...EXTRA_DRAWERS].find((m) => m.id === id)?.id ?? null;
}
