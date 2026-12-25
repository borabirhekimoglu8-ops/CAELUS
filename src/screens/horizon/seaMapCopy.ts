/**
 * Self-contained 4-locale copy (`tr`, `en`, `el`, `fr`) for the Horizon Map & Sea Stage page (`K5.05` `harita`).
 * Zero module codes, zero banned phrases.
 */
import type { CaelusLocale } from '../../i18n';

export type SeaRegionFilter = 'all' | 'med_europe' | 'atlantic' | 'indo_pacific' | 'americas_polar';

export interface SeaMapCopy {
  readonly loadingTitle: string;
  readonly unreadTitle: string;
  readonly warningsHeadline: (warningsCount: number, stormsCount: number | null) => string;
  readonly leadUnread: string;
  readonly leadSummary: (mappedCount: number, unmappedCount: number) => string;
  readonly openWorldStage: string;
  readonly openRoutePlanner: string;
  readonly openStraitsWatch: string;
  readonly refresh: string;
  readonly regionsAria: string;
  readonly regions: Record<SeaRegionFilter, string>;
  readonly warningsSection: string;
  readonly warningsSectionNote: string;
  readonly prevWarning: string;
  readonly nextWarning: string;
  readonly counterOf: (idx: number, total: number) => string;
  readonly officialBulletin: string;
  readonly coordinatesLabel: string;
  readonly navareaOnlyCoordinate: string;
  readonly issuedAtLabel: string;
  readonly issuerLabel: string;
  readonly noWarningsInRegion: string;
  readonly allWarningsHeading: (count: number) => string;
  readonly cyclonesSection: string;
  readonly cyclonesNote: string;
  readonly cyclonesUnknown: string;
  readonly cyclonesNone: string;
  readonly cycloneWind: (knots: number | null) => string;
  readonly layersSection: string;
  readonly layersNote: string;
  readonly layerNavWarnings: string;
  readonly layerCyclones: string;
  readonly layerWaves: string;
  readonly layerWind: string;
  readonly layerAis: string;
  readonly statusUnknown: string;
  readonly statusNoWeather: string;
  readonly statusStale: string;
  readonly activeCount: (n: number) => string;
}

const tr: SeaMapCopy = {
  loadingTitle: 'Dünya deniz uyarıları ve hava katmanları okunuyor…',
  unreadTitle: 'Canlı seyir uyarılarına şu an ulaşılamadı',
  warningsHeadline: (w, s) =>
    s && s > 0
      ? `Denizlerde ${w} aktif seyir uyarısı ve ${s} tropikal fırtına`
      : `Denizlerde ${w} aktif resmi seyir uyarısı`,
  leadUnread: 'Resmi NAVAREA / NGA MSI akışı çevrimdışı olduğunda sahte uyarı veya hava verisi gösterilmez; tek kameralı 3B dünya sahnesine doğrudan geçebilirsiniz.',
  leadSummary: (mapped, unmapped) =>
    `${mapped} uyarı koordinatlı olarak deniz üzerinde, ${unmapped} uyarı ise bölge genelinde kayıtlı.`,
  openWorldStage: '3B Dünya ve Deniz Sahnesini Aç',
  openRoutePlanner: 'Rota planlayıcıya geç',
  openStraitsWatch: 'Boğaz geçişlerini aç',
  refresh: 'Yeniden oku',
  regionsAria: 'Deniz bölgesi filtresi',
  regions: {
    all: 'Tüm denizler',
    med_europe: 'Akdeniz ve Avrupa',
    atlantic: 'Atlantik',
    indo_pacific: 'Hint-Pasifik',
    americas_polar: 'Amerika ve Kutuplar',
  },
  warningsSection: 'Seçili resmi seyir uyarısı',
  warningsSectionNote: 'Koordinat içermeyen ilanlar için konum tahmin edilmez; yalnızca resmi bölge adı gösterilir.',
  prevWarning: 'Önceki uyarı',
  nextWarning: 'Sonraki uyarı',
  counterOf: (idx, total) => `${idx} / ${total}`,
  officialBulletin: 'Resmi kaynağı aç',
  coordinatesLabel: 'Ayrıştırılan koordinatlar',
  navareaOnlyCoordinate: 'Yalnızca NAVAREA bölge ilanı (metinde koordinat yok)',
  issuedAtLabel: 'Yayın zamanı (UTC)',
  issuerLabel: 'Yayınlayan otorite',
  noWarningsInRegion: 'Bu bölgede gösterilecek aktif seyir uyarısı bulunamadı.',
  allWarningsHeading: (n) => `Bölgedeki tüm uyarılar (${n})`,
  cyclonesSection: 'Aktif tropikal siklonlar (GDACS)',
  cyclonesNote: 'Yalnızca resmi GDACS paketinden doğrulanan aktif fırtınalar listelenir.',
  cyclonesUnknown: 'Siklon verisi okunamadı (bilinmiyor).',
  cyclonesNone: 'Doğrulanan pakette şu an aktif tropikal siklon yok.',
  cycloneWind: (kn) => (kn === null ? 'Rüzgâr hızı bilinmiyor' : `En yüksek rüzgâr: ${Math.round(kn)} kn`),
  layersSection: 'Canlı deniz ve atmosfer katmanları',
  layersNote: 'Tek kameralı dünya sahnesini besleyen küresel veri katmanlarının anlık durumu.',
  layerNavWarnings: 'Seyir uyarıları (NGA MSI / WWNWS)',
  layerCyclones: 'Tropikal fırtınalar (GDACS)',
  layerWaves: 'Küresel dalga modeli',
  layerWind: 'Küresel rüzgâr modeli',
  layerAis: 'Canlı AIS gemi akışı',
  statusUnknown: 'Bilinmiyor',
  statusNoWeather: 'Hava verisi yok',
  statusStale: 'Eski önbellek',
  activeCount: (n) => `${n} kayıt`,
};

const en: SeaMapCopy = {
  loadingTitle: 'Reading global navigational warnings and sea layers…',
  unreadTitle: 'Live navigational warnings are currently unreachable',
  warningsHeadline: (w, s) =>
    s && s > 0
      ? `${w} active navigational ${w === 1 ? 'warning' : 'warnings'} and ${s} tropical ${s === 1 ? 'storm' : 'storms'} at sea`
      : `${w} active official navigational ${w === 1 ? 'warning' : 'warnings'} at sea`,
  leadUnread: 'When official NAVAREA / NGA MSI feeds are offline, no synthetic alerts or weather are shown; you can enter the single-camera 3D world stage directly.',
  leadSummary: (mapped, unmapped) =>
    `${mapped} ${mapped === 1 ? 'warning carries' : 'warnings carry'} explicit sea coordinates; ${unmapped} ${unmapped === 1 ? 'applies' : 'apply'} across ${unmapped === 1 ? 'its' : 'their'} NAVAREA region.`,
  openWorldStage: 'Open 3D World & Sea Stage',
  openRoutePlanner: 'Go to route planner',
  openStraitsWatch: 'Open straits watch',
  refresh: 'Reload feeds',
  regionsAria: 'Sea region filter',
  regions: {
    all: 'All seas',
    med_europe: 'Mediterranean & Europe',
    atlantic: 'Atlantic',
    indo_pacific: 'Indo-Pacific',
    americas_polar: 'Americas & Polar',
  },
  warningsSection: 'Selected official navigational warning',
  warningsSectionNote: 'Warnings without explicit coordinates are never guessed on the water.',
  prevWarning: 'Previous warning',
  nextWarning: 'Next warning',
  counterOf: (idx, total) => `${idx} of ${total}`,
  officialBulletin: 'Open official bulletin',
  coordinatesLabel: 'Parsed coordinates',
  navareaOnlyCoordinate: 'NAVAREA-wide notice only (no coordinates in text)',
  issuedAtLabel: 'Issued (UTC)',
  issuerLabel: 'Issuing authority',
  noWarningsInRegion: 'No active navigational warnings in this region.',
  allWarningsHeading: (n) => `All warnings in region (${n})`,
  cyclonesSection: 'Active tropical cyclones (GDACS)',
  cyclonesNote: 'Only active storms verified in the GDACS feed are listed.',
  cyclonesUnknown: 'Cyclone feed unavailable (unknown).',
  cyclonesNone: 'No active tropical cyclones in the verified pack.',
  cycloneWind: (kn) => (kn === null ? 'Wind speed unknown' : `Max wind: ${Math.round(kn)} kn`),
  layersSection: 'Live sea and atmosphere layers',
  layersNote: 'Current state of the global feeds driving the single-camera world stage.',
  layerNavWarnings: 'Navigational warnings (NGA MSI / WWNWS)',
  layerCyclones: 'Tropical cyclones (GDACS)',
  layerWaves: 'Global wave forecast grid',
  layerWind: 'Global wind forecast grid',
  layerAis: 'Live AIS vessel stream',
  statusUnknown: 'Unknown',
  statusNoWeather: 'No weather data',
  statusStale: 'Stale cache',
  activeCount: (n) => `${n} active`,
};

const el: SeaMapCopy = {
  loadingTitle: 'Ανάγνωση αγγελιών ναυσιπλοΐας και θαλάσσιων στρωμάτων…',
  unreadTitle: 'Οι ζωντανές προειδοποιήσεις ναυσιπλοΐας δεν είναι διαθέσιμες',
  warningsHeadline: (w, s) =>
    s && s > 0
      ? `${w} ενεργές αγγελίες ναυσιπλοΐας και ${s} τροπικές καταιγίδες`
      : `${w} ενεργές επίσημες αγγελίες ναυσιπλοΐας`,
  leadUnread: 'Χωρίς σύνδεση στις επίσημες ροές NAVAREA / NGA MSI δεν εμφανίζονται εικονικά δεδομένα· μπορείτε να ανοίξετε απευθείας τη σκηνή κόσμου 3D.',
  leadSummary: (mapped, unmapped) =>
    `${mapped} αγγελίες έχουν ακριβείς συντεταγμένες και ${unmapped} ισχύουν σε επίπεδο περιοχής NAVAREA.`,
  openWorldStage: 'Άνοιγμα Σκηνής Κόσμου & Θάλασσας 3D',
  openRoutePlanner: 'Σχεδίαση διαδρομής',
  openStraitsWatch: 'Επιτήρηση στενών',
  refresh: 'Ανανέωση ροών',
  regionsAria: 'Φίλτρο θαλάσσιας περιοχής',
  regions: {
    all: 'Όλες οι θάλασσες',
    med_europe: 'Μεσόγειος & Ευρώπη',
    atlantic: 'Ατλαντικός',
    indo_pacific: 'Ινδο-Ειρηνικός',
    americas_polar: 'Αμερική & Πόλοι',
  },
  warningsSection: 'Επιλεγμένη επίσημη αγγελία ναυσιπλοΐας',
  warningsSectionNote: 'Για αγγελίες χωρίς συντεταγμένες δεν γίνεται καμία εικασία θέσης.',
  prevWarning: 'Προηγούμενη αγγελία',
  nextWarning: 'Επόμενη αγγελία',
  counterOf: (idx, total) => `${idx} από ${total}`,
  officialBulletin: 'Επίσημο δελτίο',
  coordinatesLabel: 'Συντεταγμένες',
  navareaOnlyCoordinate: 'Αγγελία περιοχής NAVAREA (χωρίς συντεταγμένες)',
  issuedAtLabel: 'Έκδοση (UTC)',
  issuerLabel: 'Εκδίδουσα αρχή',
  noWarningsInRegion: 'Δεν βρέθηκαν ενεργές αγγελίες σε αυτή την περιοχή.',
  allWarningsHeading: (n) => `Όλες οι αγγελίες περιοχής (${n})`,
  cyclonesSection: 'Ενεργοί τροπικοί κυκλώνες (GDACS)',
  cyclonesNote: 'Εμφανίζονται μόνο επιβεβαιωμένες ενεργές καταιγίδες.',
  cyclonesUnknown: 'Μη διαθέσιμη ροή κυκλώνων (άγνωστο).',
  cyclonesNone: 'Κανένας ενεργός τροπικός κυκλώνας στο επιβεβαιωμένο πακέτο.',
  cycloneWind: (kn) => (kn === null ? 'Άγνωστη ταχύτητα ανέμου' : `Μέγιστος άνεμος: ${Math.round(kn)} kn`),
  layersSection: 'Ζωντανά στρώματα θάλασσας και ατμόσφαιρας',
  layersNote: 'Τρέχουσα κατάσταση των παγκόσμιων ροών της σκηνής κόσμου.',
  layerNavWarnings: 'Αγγελίες ναυσιπλοΐας (NGA MSI / WWNWS)',
  layerCyclones: 'Τροπικοί κυκλώνες (GDACS)',
  layerWaves: 'Παγκόσμιο πλέγμα κυματισμού',
  layerWind: 'Παγκόσμιο πλέγμα ανέμου',
  layerAis: 'Ζωντανή ροή πλοίων AIS',
  statusUnknown: 'Άγνωστο',
  statusNoWeather: 'Χωρίς δεδομένα καιρού',
  statusStale: 'Παλαιά μνήμη',
  activeCount: (n) => `${n} εγγραφές`,
};

const fr: SeaMapCopy = {
  loadingTitle: 'Lecture des avis aux navigateurs et des couches marines…',
  unreadTitle: 'Avis aux navigateurs en direct indisponibles',
  warningsHeadline: (w, s) =>
    s && s > 0
      ? `${w} avis aux navigateurs actifs et ${s} tempêtes tropicales`
      : `${w} avis officiels aux navigateurs actifs`,
  leadUnread: 'Hors connexion aux flux officiels NAVAREA / NGA MSI, aucune alerte ni météo fictive n’est affichée ; vous pouvez ouvrir directement la scène mondiale 3D.',
  leadSummary: (mapped, unmapped) =>
    `${mapped} avis portent des coordonnées marines précises ; ${unmapped} s’appliquent à toute leur zone NAVAREA.`,
  openWorldStage: 'Ouvrir la Scène Mondiale & Marine 3D',
  openRoutePlanner: 'Ouvrir le planificateur de route',
  openStraitsWatch: 'Ouvrir la veille des détroits',
  refresh: 'Recharger les flux',
  regionsAria: 'Filtre de région maritime',
  regions: {
    all: 'Toutes les mers',
    med_europe: 'Méditerranée & Europe',
    atlantic: 'Atlantique',
    indo_pacific: 'Indo-Pacifique',
    americas_polar: 'Amériques & Pôles',
  },
  warningsSection: 'Avis officiel aux navigateurs sélectionné',
  warningsSectionNote: 'Aucune position n’est inventée pour les avis dépourvus de coordonnées.',
  prevWarning: 'Avis précédent',
  nextWarning: 'Avis suivant',
  counterOf: (idx, total) => `${idx} sur ${total}`,
  officialBulletin: 'Ouvrir le bulletin officiel',
  coordinatesLabel: 'Coordonnées relevées',
  navareaOnlyCoordinate: 'Avis régional NAVAREA uniquement (sans coordonnées)',
  issuedAtLabel: 'Émission (UTC)',
  issuerLabel: 'Autorité émettrice',
  noWarningsInRegion: 'Aucun avis actif dans cette région.',
  allWarningsHeading: (n) => `Tous les avis de la région (${n})`,
  cyclonesSection: 'Cyclones tropicaux actifs (GDACS)',
  cyclonesNote: 'Seules les tempêtes actives confirmées par GDACS figurent ici.',
  cyclonesUnknown: 'Flux cyclones indisponible (inconnu).',
  cyclonesNone: 'Aucun cyclone tropical actif dans le paquet vérifié.',
  cycloneWind: (kn) => (kn === null ? 'Vent inconnu' : `Vent maximal : ${Math.round(kn)} nd`),
  layersSection: 'Couches marines et atmosphériques en direct',
  layersNote: 'État actuel des flux mondiaux alimentant la scène mondiale.',
  layerNavWarnings: 'Avis aux navigateurs (NGA MSI / WWNWS)',
  layerCyclones: 'Cyclones tropicaux (GDACS)',
  layerWaves: 'Grille mondiale de houle',
  layerWind: 'Grille mondiale de vent',
  layerAis: 'Flux AIS des navires en direct',
  statusUnknown: 'Inconnu',
  statusNoWeather: 'Pas de données météo',
  statusStale: 'Cache ancien',
  activeCount: (n) => `${n} actifs`,
};

export const SEA_MAP_COPY: Record<CaelusLocale, SeaMapCopy> = { tr, en, el, fr };
