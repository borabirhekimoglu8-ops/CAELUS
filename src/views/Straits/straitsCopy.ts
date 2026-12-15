import type { StraitVesselRole } from '../../services/marketIntel';

export interface StraitsCopy {
  viewAll: string;
  viewAnchorage: string;
  viewStrait: string;
  mapViewLabel: string;
  trendTitle: string;
  trendBuilding: string;
  trendCaption: (n: number, spanMin: number) => string;
  trendQueue: string;
  trendTransit: string;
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
  viewAll: 'Tüm gemiler',
  viewAnchorage: 'Demirleme',
  viewStrait: 'Boğaz',
  mapViewLabel: 'Harita görünümü',
  trendTitle: 'Bu oturumda kuyruk',
  trendBuilding: 'Ölçümler biriktiriliyor; bir sonraki canlı okumada çizgi oluşur.',
  trendCaption: (n, m) => `${n} gerçek ölçüm · son ${m} dk`,
  trendQueue: 'Demirde bekleyen',
  trendTransit: 'Geçişte',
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
  viewAll: 'All ships',
  viewAnchorage: 'Anchorage',
  viewStrait: 'Strait',
  mapViewLabel: 'Map view',
  trendTitle: 'Queue this session',
  trendBuilding: 'Readings are being collected; the line appears after the next live reading.',
  trendCaption: (n, m) => `${n} real readings · last ${m} min`,
  trendQueue: 'Waiting at anchor',
  trendTransit: 'In transit',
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

const el: StraitsCopy = {
  viewAll: 'Όλα τα πλοία',
  viewAnchorage: 'Αγκυροβόληση',
  viewStrait: 'Στενό',
  mapViewLabel: 'Προβολή χάρτη',
  trendTitle: 'Ουρά σε αυτή τη συνεδρία',
  trendBuilding: 'Συλλέγονται μετρήσεις· η γραμμή εμφανίζεται μετά την επόμενη ζωντανή ανάγνωση.',
  trendCaption: (n, m) => `${n} πραγματικές μετρήσεις · τελευταία ${m} λεπτά`,
  trendQueue: 'Αναμονή σε αγκυροβόληση',
  trendTransit: 'Σε διέλευση',
  title: 'Στενά',
  subtitle: 'Ζωντανή κίνηση AIS, ουρά αγκυροβολίου και καιρός για τον Βόσπορο και τα Δαρδανέλια',
  live: 'ΖΩΝΤΑΝΟ AIS',
  cachedLive: 'ΤΕΛΕΥΤΑΙΑ ΖΩΝΤΑΝΗ ΚΑΤΑΓΡΑΦΗ',
  refresh: 'Ανανέωση',
  loading: 'Λήψη ζωντανού AIS',
  loadFailed: 'Δεν φορτώθηκε η κίνηση των στενών',
  retry: 'Δοκιμάστε ξανά',
  updated: 'Ενημερώθηκε',
  dataAge: 'Νεότερη αναφορά θέσης',
  inTransit: 'Σε διέλευση',
  atAnchor: 'Αναμονή σε αγκυροβόληση',
  declaredBound: 'Καθ’ οδόν',
  declaredHint: 'Πλοία των οποίων ο προορισμός AIS αναφέρει αυτό το στενό ή τα λιμάνια του',
  weather: 'Καιρός και θάλασσα',
  wind: 'Άνεμος',
  waves: 'Κύματα',
  visibility: 'Ορατότητα',
  current: 'Ρεύμα',
  seaTemp: 'Θερμοκρασία θάλασσας',
  risk: 'Κατάσταση',
  riskLabels: { normal: 'Κανονική', elevated: 'Προσοχή', high: 'Υψηλός κίνδυνος' },
  riskClear: 'Άνεμος, ορατότητα, κύματα και ουρά είναι κάτω από τα όρια',
  rules: 'Κανόνες διέλευσης',
  pilotage: 'Πλοήγηση',
  pilotageYes: 'Υποχρεωτική',
  pilotageNo: 'Μη υποχρεωτική',
  width: 'Στενότερο πλάτος',
  depth: 'Ελάχιστο βάθος',
  treaty: 'Νομικό πλαίσιο',
  avgSpeed: 'Μέση ταχύτητα διέλευσης',
  largest: 'Μακρύτερο πλοίο',
  deepest: 'Μεγαλύτερο βύθισμα',
  types: 'Τύποι πλοίων σε διέλευση',
  anchorages: 'Περιοχές αγκυροβολίου',
  waitingShips: 'πλοία',
  coverageRegion: 'Το δίκτυο πηγής δεν έχει ζωντανές αναφορές AIS μέσα σε αυτό το στενό αυτή τη στιγμή. Παρακάτω φαίνονται μόνο πλοία της περιοχής που δήλωσαν αυτό το στενό ως προορισμό.',
  coverageNone: 'Η πηγή δεν επέστρεψε δεδομένα AIS για αυτή την περιοχή.',
  coverageNote: 'Κάλυψη',
  mapLegend: 'Υπόμνημα χάρτη',
  roles: {
    transit_forward: 'Σε διέλευση',
    transit_backward: 'Σε διέλευση',
    anchored_queue: 'Αναμονή σε αγκυροβόληση',
    moored_or_other: 'Δεμένο ή άλλο',
  },
  filterAll: 'Όλα',
  filterTransit: 'Σε διέλευση',
  filterQueue: 'Αγκυροβολημένα',
  searchPlaceholder: 'Αναζήτηση ονόματος πλοίου, MMSI ή προορισμού',
  tableTitle: 'Πλοία',
  colName: 'Πλοίο',
  colType: 'Τύπος',
  colState: 'Κατάσταση',
  colSpeed: 'Ταχύτητα',
  colCourse: 'Πορεία',
  colSize: 'Μήκος / βύθισμα',
  colDest: 'Προορισμός',
  colEta: 'ETA',
  colAge: 'Ηλικία αναφοράς',
  noVessels: 'Κανένα πλοίο δεν ταιριάζει με αυτό το φίλτρο',
  popupMmsi: 'MMSI',
  popupDraught: 'Βύθισμα',
  popupLength: 'Μήκος',
  popupFlag: 'Σημαία',
  operatorTitle: 'Αρχεία χειριστή και τεκμήρια',
  operatorHint: 'Οκτώ παγκόσμια στενά, διορθώσεις χειριστή και τεκμήρια πηγών',
  units: { kn: 'kn', m: 'm', nm: 'NM', sec: 'δ', min: 'λ', none: '—' },
  osmCredit: 'Δεδομένα ακτογραμμής © συνεισφέροντες OpenStreetMap (ODbL). Θέσεις πλοίων: Open Waters AIS.',
  distance: 'μακριά',
  noneDeclared: 'Κανένα πλοίο δεν έχει δηλώσει αυτό το στενό ως προορισμό',
};

const fr: StraitsCopy = {
  viewAll: 'Tous les navires',
  viewAnchorage: 'Mouillage',
  viewStrait: 'Détroit',
  mapViewLabel: 'Vue de la carte',
  trendTitle: 'File d’attente de la session',
  trendBuilding: 'Les mesures sont collectées ; la courbe apparaît après la prochaine lecture en direct.',
  trendCaption: (n, m) => `${n} mesures réelles · ${m} dernières min`,
  trendQueue: 'En attente au mouillage',
  trendTransit: 'En transit',
  title: 'Détroits',
  subtitle: 'Trafic AIS en direct, file au mouillage et météo pour le Bosphore et les Dardanelles',
  live: 'AIS EN DIRECT',
  cachedLive: 'DERNIER ENREGISTREMENT EN DIRECT',
  refresh: 'Actualiser',
  loading: 'Réception de l’AIS en direct',
  loadFailed: 'Impossible de charger le trafic des détroits',
  retry: 'Réessayer',
  updated: 'Mis à jour',
  dataAge: 'Rapport de position le plus récent',
  inTransit: 'En transit',
  atAnchor: 'En attente au mouillage',
  declaredBound: 'En route',
  declaredHint: 'Navires dont la destination AIS mentionne ce détroit ou ses ports',
  weather: 'Météo et mer',
  wind: 'Vent',
  waves: 'Vagues',
  visibility: 'Visibilité',
  current: 'Courant',
  seaTemp: 'Température de la mer',
  risk: 'État',
  riskLabels: { normal: 'Normal', elevated: 'Vigilance', high: 'Risque élevé' },
  riskClear: 'Vent, visibilité, vagues et file d’attente sont sous les seuils',
  rules: 'Règles de transit',
  pilotage: 'Pilotage',
  pilotageYes: 'Obligatoire',
  pilotageNo: 'Non obligatoire',
  width: 'Largeur minimale',
  depth: 'Profondeur minimale',
  treaty: 'Cadre juridique',
  avgSpeed: 'Vitesse moyenne en transit',
  largest: 'Navire le plus long',
  deepest: 'Tirant d’eau maximal',
  types: 'Types de navires en transit',
  anchorages: 'Zones de mouillage',
  waitingShips: 'navires',
  coverageRegion: 'Le réseau source n’a actuellement aucun rapport AIS en direct dans ce détroit. Seuls figurent ci-dessous les navires de la région ayant déclaré ce détroit comme destination.',
  coverageNone: 'La source n’a renvoyé aucune donnée AIS pour cette zone.',
  coverageNote: 'Couverture',
  mapLegend: 'Légende de la carte',
  roles: {
    transit_forward: 'En transit',
    transit_backward: 'En transit',
    anchored_queue: 'En attente au mouillage',
    moored_or_other: 'À quai ou autre',
  },
  filterAll: 'Tous',
  filterTransit: 'En transit',
  filterQueue: 'Au mouillage',
  searchPlaceholder: 'Rechercher un nom de navire, un MMSI ou une destination',
  tableTitle: 'Navires',
  colName: 'Navire',
  colType: 'Type',
  colState: 'État',
  colSpeed: 'Vitesse',
  colCourse: 'Cap',
  colSize: 'Longueur / tirant d’eau',
  colDest: 'Destination',
  colEta: 'ETA',
  colAge: 'Âge du rapport',
  noVessels: 'Aucun navire ne correspond à ce filtre',
  popupMmsi: 'MMSI',
  popupDraught: 'Tirant d’eau',
  popupLength: 'Longueur',
  popupFlag: 'Pavillon',
  operatorTitle: 'Registres opérateur et preuves',
  operatorHint: 'Huit détroits mondiaux, corrections opérateur et preuves des sources',
  units: { kn: 'nd', m: 'm', nm: 'NM', sec: 's', min: 'min', none: '—' },
  osmCredit: 'Données du littoral © contributeurs OpenStreetMap (ODbL). Positions des navires : Open Waters AIS.',
  distance: 'de distance',
  noneDeclared: 'Aucun navire n’a déclaré ce détroit comme destination',
};




export function straitsCopyFor(locale: string): StraitsCopy {
  return locale === 'tr' ? tr : locale === 'el' ? el : locale === 'fr' ? fr : en;
}

export const ROLE_COLORS: Record<StraitVesselRole, string> = {
  transit_forward: '#38bdf8',
  transit_backward: '#fbbf24',
  anchored_queue: '#f87171',
  moored_or_other: '#64748b',
};
