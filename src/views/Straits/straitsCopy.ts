import type { StraitVesselRole } from '../../services/marketIntel';

export interface StraitsCopy {
  title: string;
  subtitle: string;
  live: string;
  cachedLive: string;
  refresh: string;
  loading: string;
  loadFailed: string;
  retry: string;
  updated: string;
  dataAge: string;
  inTransit: string;
  atAnchor: string;
  declaredBound: string;
  declaredHint: string;
  weather: string;
  wind: string;
  waves: string;
  visibility: string;
  current: string;
  seaTemp: string;
  risk: string;
  riskLabels: { normal: string; elevated: string; high: string };
  riskClear: string;
  rules: string;
  pilotage: string;
  pilotageYes: string;
  pilotageNo: string;
  width: string;
  depth: string;
  treaty: string;
  avgSpeed: string;
  largest: string;
  deepest: string;
  types: string;
  anchorages: string;
  waitingShips: string;
  coverageRegion: string;
  coverageNone: string;
  coverageNote: string;
  mapLegend: string;
  roles: Record<StraitVesselRole, string>;
  filterAll: string;
  filterTransit: string;
  filterQueue: string;
  searchPlaceholder: string;
  tableTitle: string;
  colName: string;
  colType: string;
  colState: string;
  colSpeed: string;
  colCourse: string;
  colSize: string;
  colDest: string;
  colEta: string;
  colAge: string;
  noVessels: string;
  popupMmsi: string;
  popupDraught: string;
  popupLength: string;
  popupFlag: string;
  operatorTitle: string;
  operatorHint: string;
  units: { kn: string; m: string; nm: string; sec: string; min: string; none: string };
  osmCredit: string;
  distance: string;
  noneDeclared: string;
}

const tr: StraitsCopy = {
  title: 'Boğazlar',
  subtitle: 'İstanbul ve Çanakkale boğazlarında canlı AIS trafiği, demirleme kuyruğu ve hava',
  live: 'CANLI AIS',
  cachedLive: 'SON CANLI KAYIT',
  refresh: 'Yenile',
  loading: 'Canlı AIS alınıyor',
  loadFailed: 'Boğaz trafiği alınamadı',
  retry: 'Yeniden dene',
  updated: 'Güncelleme',
  dataAge: 'En yeni konum raporu',
  inTransit: 'Geçişte',
  atAnchor: 'Demirde bekleyen',
  declaredBound: 'Yolda olanlar',
  declaredHint: 'AIS hedefi bu boğaz veya limanı gösteren gemiler',
  weather: 'Hava ve deniz',
  wind: 'Rüzgâr',
  waves: 'Dalga',
  visibility: 'Görüş',
  current: 'Akıntı',
  seaTemp: 'Deniz suyu',
  risk: 'Durum',
  riskLabels: { normal: 'Normal', elevated: 'Dikkat', high: 'Yüksek risk' },
  riskClear: 'Rüzgâr, görüş, dalga ve kuyruk eşiklerin altında',
  rules: 'Geçiş kuralları',
  pilotage: 'Kılavuzluk',
  pilotageYes: 'Zorunlu',
  pilotageNo: 'Zorunlu değil',
  width: 'En dar genişlik',
  depth: 'En az derinlik',
  treaty: 'Hukuki çerçeve',
  avgSpeed: 'Geçişteki ortalama hız',
  largest: 'En uzun gemi',
  deepest: 'En derin su çekimi',
  types: 'Geçişteki gemi türleri',
  anchorages: 'Demirleme bölgeleri',
  waitingShips: 'gemi',
  coverageRegion: 'Bu boğazın içinde şu an kaynak ağında canlı AIS raporu yok. Aşağıda yalnızca bölgede olup hedefini bu boğaza bildirmiş gemiler gösteriliyor.',
  coverageNone: 'Bu bölge için kaynaktan hiç AIS verisi alınamadı.',
  coverageNote: 'Kapsam',
  mapLegend: 'Harita göstergesi',
  roles: {
    transit_forward: 'Geçişte',
    transit_backward: 'Geçişte',
    anchored_queue: 'Demirde bekliyor',
    moored_or_other: 'Bağlı veya diğer',
  },
  filterAll: 'Tümü',
  filterTransit: 'Geçişte',
  filterQueue: 'Demirde',
  searchPlaceholder: 'Gemi adı, MMSI veya hedef ara',
  tableTitle: 'Gemiler',
  colName: 'Gemi',
  colType: 'Tür',
  colState: 'Durum',
  colSpeed: 'Hız',
  colCourse: 'Rota',
  colSize: 'Boy / su çekimi',
  colDest: 'Hedef',
  colEta: 'ETA',
  colAge: 'Rapor yaşı',
  noVessels: 'Bu filtreyle eşleşen gemi yok',
  popupMmsi: 'MMSI',
  popupDraught: 'Su çekimi',
  popupLength: 'Boy',
  popupFlag: 'Bayrak',
  operatorTitle: 'Operatör kayıtları ve kanıtlar',
  operatorHint: 'Sekiz küresel boğaz, operatör düzeltmeleri ve kaynak kanıtları',
  units: { kn: 'kn', m: 'm', nm: 'NM', sec: 'sn', min: 'dk', none: '—' },
  osmCredit: 'Kıyı verisi © OpenStreetMap katkıcıları (ODbL). Gemi konumları: Open Waters AIS.',
  distance: 'uzaklık',
  noneDeclared: 'Hedefini bu boğaza bildiren gemi yok',
};

const en: StraitsCopy = {
  title: 'Straits',
  subtitle: 'Live AIS traffic, anchorage queue and weather for the Bosphorus and the Dardanelles',
  live: 'LIVE AIS',
  cachedLive: 'LAST LIVE RECORD',
  refresh: 'Refresh',
  loading: 'Fetching live AIS',
  loadFailed: 'Could not load strait traffic',
  retry: 'Try again',
  updated: 'Updated',
  dataAge: 'Newest position report',
  inTransit: 'In transit',
  atAnchor: 'Waiting at anchor',
  declaredBound: 'En route',
  declaredHint: 'Vessels whose AIS destination names this strait or its ports',
  weather: 'Weather and sea',
  wind: 'Wind',
  waves: 'Waves',
  visibility: 'Visibility',
  current: 'Current',
  seaTemp: 'Sea temperature',
  risk: 'Status',
  riskLabels: { normal: 'Normal', elevated: 'Caution', high: 'High risk' },
  riskClear: 'Wind, visibility, waves and queue are below thresholds',
  rules: 'Transit rules',
  pilotage: 'Pilotage',
  pilotageYes: 'Compulsory',
  pilotageNo: 'Not compulsory',
  width: 'Narrowest width',
  depth: 'Minimum depth',
  treaty: 'Legal framework',
  avgSpeed: 'Average speed in transit',
  largest: 'Longest vessel',
  deepest: 'Deepest draught',
  types: 'Vessel types in transit',
  anchorages: 'Anchorage areas',
  waitingShips: 'ships',
  coverageRegion: 'The source network has no live AIS reports inside this strait right now. Below are only vessels in the region that declared this strait as their destination.',
  coverageNone: 'No AIS data came back from the source for this area.',
  coverageNote: 'Coverage',
  mapLegend: 'Map legend',
  roles: {
    transit_forward: 'In transit',
    transit_backward: 'In transit',
    anchored_queue: 'Waiting at anchor',
    moored_or_other: 'Moored or other',
  },
  filterAll: 'All',
  filterTransit: 'In transit',
  filterQueue: 'At anchor',
  searchPlaceholder: 'Search vessel name, MMSI or destination',
  tableTitle: 'Vessels',
  colName: 'Vessel',
  colType: 'Type',
  colState: 'State',
  colSpeed: 'Speed',
  colCourse: 'Course',
  colSize: 'Length / draught',
  colDest: 'Destination',
  colEta: 'ETA',
  colAge: 'Report age',
  noVessels: 'No vessels match this filter',
  popupMmsi: 'MMSI',
  popupDraught: 'Draught',
  popupLength: 'Length',
  popupFlag: 'Flag',
  operatorTitle: 'Operator records and evidence',
  operatorHint: 'Eight global straits, operator overrides and source evidence',
  units: { kn: 'kn', m: 'm', nm: 'NM', sec: 's', min: 'min', none: '—' },
  osmCredit: 'Coastline data © OpenStreetMap contributors (ODbL). Vessel positions: Open Waters AIS.',
  distance: 'away',
  noneDeclared: 'No vessel has declared this strait as its destination',
};

export const STRAITS_COPY: Record<'tr' | 'en', StraitsCopy> = { tr, en };

export const ROLE_COLORS: Record<StraitVesselRole, string> = {
  transit_forward: '#38bdf8',
  transit_backward: '#fbbf24',
  anchored_queue: '#f87171',
  moored_or_other: '#64748b',
};
