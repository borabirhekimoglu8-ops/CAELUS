/**
 * Static 4-language lookup tables for runtimeLocalizer.ts.
 *
 * Kept under `src/i18n/locales/` alongside the `.ftl` dictionaries so Vite bundles
 * these static translation tables into the `caelus-locales` chunk instead of the
 * initial entry script.
 */

export const FEED_NAMES_BY_ID: Record<string, { en: string; el: string; fr: string }> = {
  pmtiles_basemap: {
    en: 'MapLibre v5 PMTiles Vector Basemap',
    el: 'Διανυσματικός Χάρτης MapLibre v5 PMTiles',
    fr: 'Fond Vectoriel MapLibre v5 PMTiles',
  },
  sbom_cyclonedx: {
    en: 'CycloneDX 1.5 libcrux-ed25519 + ML-KEM-768 Signed SBOM',
    el: 'Υπογεγραμμένο SBOM CycloneDX 1.5 Ed25519 + ML-KEM-768',
    fr: 'SBOM CycloneDX 1.5 Signé Ed25519 + ML-KEM-768',
  },
  open_meteo_marine: {
    en: 'Open-Meteo Marine Wave & Surface Current Telemetry',
    el: 'Τηλεμετρία Κυματισμού & Ρευμάτων Open-Meteo Marine',
    fr: 'Télémétrie Houle & Courants Open-Meteo Marine',
  },
  digitraffic_ais: {
    en: 'Digitraffic Marine Live / Recorded AIS Feed',
    el: 'Ζωντανή / Καταγεγραμμένη Ροή AIS Digitraffic Marine',
    fr: 'Flux AIS Direct / Enregistré Digitraffic Marine',
  },
  opensanctions_maritime: {
    en: 'OpenSanctions Maritime Sanctions Registry (OFAC/EU/UN)',
    el: 'Μητρώο Ναυτιλιακών Κυρώσεων OpenSanctions (OFAC/EU/UN)',
    fr: 'Registre Sanctions Maritimes OpenSanctions (OFAC/UE/ONU)',
  },
  eurlex_maritime: {
    en: 'EUR-Lex / IMO EU ETS & FuelEU Maritime Directives',
    el: 'Οδηγίες EUR-Lex / IMO EU ETS & FuelEU Maritime',
    fr: 'Directives EUR-Lex / OMI EU ETS & FuelEU Maritime',
  },
  imf_portwatch: {
    en: 'IMF PortWatch Global Straits & Port Monitor',
    el: 'Παρακολούθηση Στενών & Λιμένων IMF PortWatch',
    fr: 'Suivi Mondial des Détroits & Ports IMF PortWatch',
  },
};

export const STRAIT_META_BY_ID: Record<
  string,
  { name: { en: string; el: string; fr: string }; treaty: { en: string; el: string; fr: string } }
> = {
  istanbul_strait: {
    name: {
      en: 'Bosphorus Strait (KEGM VTS)',
      el: 'Στενό Βοσπόρου (KEGM VTS)',
      fr: 'Détroit du Bosphore (KEGM VTS)',
    },
    treaty: {
      en: 'Montreux Convention Regarding the Regime of the Straits (1936)',
      el: 'Σύμβαση του Μοντρέ για το Καθεστώς των Στενών (1936)',
      fr: 'Convention de Montreux sur le Régime des Détroits (1936)',
    },
  },
  canakkale_strait: {
    name: {
      en: 'Dardanelles Strait (KEGM VTS)',
      el: 'Στενό Δαρδανελλίων (KEGM VTS)',
      fr: 'Détroit des Dardanelles (KEGM VTS)',
    },
    treaty: {
      en: 'Montreux Convention Regarding the Regime of the Straits (1936)',
      el: 'Σύμβαση του Μοντρέ για το Καθεστώς των Στενών (1936)',
      fr: 'Convention de Montreux sur le Régime des Détroits (1936)',
    },
  },
  suez_canal: {
    name: {
      en: 'Suez Canal (SCA)',
      el: 'Διώρυγα Σουέζ (SCA)',
      fr: 'Canal de Suez (SCA)',
    },
    treaty: {
      en: 'Constantinople Convention (1888) / Suez Canal Authority',
      el: 'Σύμβαση Κωνσταντινουπόλεως (1888) / SCA',
      fr: 'Convention de Constantinople (1888) / SCA',
    },
  },
  gibraltar_strait: {
    name: {
      en: 'Strait of Gibraltar (TARIFA VTS)',
      el: 'Στενό Γιβραλτάρ (TARIFA VTS)',
      fr: 'Détroit de Gibraltar (TARIFA VTS)',
    },
    treaty: {
      en: 'UNCLOS Part III Transit Passage',
      el: 'UNCLOS Μέρος III Διέλευση Διάπλου',
      fr: 'CNUDM Partie III Passage en Transit',
    },
  },
  hormuz_strait: {
    name: {
      en: 'Strait of Hormuz',
      el: 'Στενό του Ορμούζ',
      fr: "Détroit d'Ormuz",
    },
    treaty: {
      en: 'UNCLOS Part III / IMO TSS Strait of Hormuz',
      el: 'UNCLOS Μέρος III / IMO TSS Στενό του Ορμούζ',
      fr: "CNUDM Partie III / DST OMI du détroit d'Ormuz",
    },
  },
  bab_el_mandeb: {
    name: {
      en: 'Bab el-Mandeb Strait',
      el: 'Στενό Μπαμπ ελ-Μαντέμπ',
      fr: 'Détroit de Bab el-Mandeb',
    },
    treaty: {
      en: 'UNCLOS Part III / IMO Red Sea Corridor TSS',
      el: 'UNCLOS Μέρος III / IMO TSS Διαδρόμου Ερυθράς Θάλασσας',
      fr: 'CNUDM Partie III / DST OMI du couloir de la mer Rouge',
    },
  },
  malacca_strait: {
    name: {
      en: 'Strait of Malacca (STRAITREP)',
      el: 'Στενό της Μαλάκκας (STRAITREP)',
      fr: 'Détroit de Malacca (STRAITREP)',
    },
    treaty: {
      en: 'IMO STRAITREP Mandatory Ship Reporting (MPA/Marine Dept)',
      el: 'IMO STRAITREP Υποχρεωτική Αναφορά Πλοίων (MPA/Marine Dept)',
      fr: 'OMI STRAITREP Compte rendu obligatoire des navires (MPA/Marine Dept)',
    },
  },
  panama_canal: {
    name: {
      en: 'Panama Canal (ACP)',
      el: 'Διώρυγα του Παναμά (ACP)',
      fr: 'Canal de Panama (ACP)',
    },
    treaty: {
      en: 'ACP Panama Canal Maritime Regulations',
      el: 'Ναυτιλιακοί Κανονισμοί Διώρυγας Παναμά (ACP)',
      fr: 'Règlement maritime du canal de Panama (ACP)',
    },
  },
};

export const SPARK_GATE_REGULATIONS: Record<string, { en: string; el: string; fr: string }> = {
  Verify_Berth_UKC: {
    en: 'SOLAS V / PIANC Berth Under-Keel Clearance (UKC) Safety Margin',
    el: 'SOLAS V / PIANC Περιθώριο Ασφαλείας Βυθίσματος (UKC)',
    fr: 'SOLAS V / PIANC Marge de Sécurité Pied de Pilote (UKC)',
  },
  Verify_Colreg_Rule19: {
    en: 'IMO COLREG Rule 19 Restricted Visibility Safe Speed & CPA/TCPA',
    el: 'IMO COLREG Κανόνας 19 Ασφαλής Ταχύτητα & CPA/TCPA σε Περιορισμένη Ορατότητα',
    fr: 'OMI COLREG Règle 19 Vitesse de Sécurité & CPA/TCPA par Visibilité Réduite',
  },
  Verify_IMO: {
    en: 'IMO A.1117(30) 7-Digit Mod-10 Vessel Check Digit',
    el: 'IMO A.1117(30) 7-Ψήφιο Ψηφίο Ελέγχου Mod-10 Πλοίου',
    fr: 'OMI A.1117(30) Chiffre de Contrôle Mod-10 à 7 Chiffres',
  },
  Verify_STCW_Rest_Hours: {
    en: 'STCW A-VIII/1 & MLC 2006 Rest Hours (>=10h/24h & >=77h/7d)',
    el: 'STCW A-VIII/1 & MLC 2006 Ώρες Ανάπαυσης (>=10ω/24ω & >=77ω/7ημ)',
    fr: 'STCW A-VIII/1 & MLC 2006 Heures de Repos (>=10h/24h & >=77h/7j)',
  },
  Verify_Sanction_Lock: {
    en: 'OFAC / EU / UN / UK Sanctions & Dark Fleet Interlock',
    el: 'Κλείδωμα Κυρώσεων OFAC / ΕΕ / ΟΗΕ / UK & Σκιώδους Στόλου',
    fr: 'Verrouillage Sanctions OFAC / UE / ONU / UK & Flotte Fantôme',
  },
  Verify_Weather_Wave_Limit: {
    en: 'IMO MSC.1/Circ.1228 Significant Wave Height (Hs) & Wind Limit',
    el: 'IMO MSC.1/Circ.1228 Όριο Σημαντικού Ύψους Κύματος (Hs) & Ανέμου',
    fr: 'OMI MSC.1/Circ.1228 Limite Hauteur de Houle (Hs) & Vent',
  },
};

export const IMO_STAGE_LABELS: Record<string, { en: string; el: string; fr: string }> = {
  stream_connected: { en: 'Live pipeline stream connected', el: 'Ζωντανή ροή συνδεδεμένη', fr: 'Flux pipeline en direct connecté' },
  imo_verification: { en: 'Dual Ada SPARK 2014 + Lean 4 IMO Checksum Verified', el: 'Επαλήθευση IMO Ada SPARK + Lean 4', fr: 'Vérification IMO Ada SPARK + Lean 4' },
  imo_check: { en: 'Dual Ada SPARK 2014 + Lean 4 IMO Checksum Verified', el: 'Επαλήθευση IMO Ada SPARK + Lean 4', fr: 'Vérification IMO Ada SPARK + Lean 4' },
  identity_resolution: { en: 'Vessel Identity & Hull Archetype Resolved', el: 'Ταυτότητα Πλοίου & Τύπος Κύτους', fr: 'Identité Navire & Archétype Coque Résolus' },
  photo_harvest: { en: 'Multi-Source Maritime Photo & Anti-Junk Gate', el: 'Φωτογραφία Πλοίου & Φίλτρο Ποιότητας', fr: 'Photo Maritime Multi-Sources & Filtre Qualité' },
  palette_extraction: { en: 'Hull Livery & Superstructure Palette Extracted', el: 'Εξαγωγή Χρωματικής Παλέτας Κύτους', fr: 'Extraction Palette Coque & Superstructure' },
  glb_forge: { en: '6-Part Cutaway Naval Architecture .GLB Forged', el: 'Δημιουργία 3D .GLB Τομής 6 Τμημάτων', fr: 'Forge .GLB Architecture Navale Coupe 6 Parties' },
  openusd_pack: { en: 'Standard #usda 1.0 + 64-Byte Aligned .USDZ Packaged', el: 'Πακέτο #usda 1.0 + 64-Byte .USDZ', fr: 'Archive #usda 1.0 + .USDZ Alignée 64 Octets' },
  pq_seal: { en: 'Ed25519 + NIST FIPS 203 ML-KEM-768 Vault Seal Applied', el: 'Σφραγίδα Ed25519 + ML-KEM-768', fr: 'Scellement Ed25519 + ML-KEM-768 Appliqué' },
};

export const REGION_LABEL_EN: Record<string, string> = {
  'Asya ve Orta Doğu': 'Asia & Middle East',
  'Güney Amerika': 'South America',
  'Küresel Deniz Limanı': 'Global Seaport',
  'Malakka Boğazı Küresel Kavşağı': 'Strait of Malacca Global Hub',
  'Doğu Çin Denizi': 'East China Sea',
  'Kuzeydoğu Pasifik Kapısı': 'Northeast Pacific Gateway',
  'Kuzey Atlantik Doğu Kıyısı': 'North Atlantic East Coast',
  'Kuzey Avrupa & Kuzey Denizi': 'Northern Europe & North Sea',
  'Kuzey Avrupa': 'Northern Europe',
  'Kuzey Amerika': 'North America',
  'Batı Akdeniz': 'Western Mediterranean',
  'Doğu Akdeniz': 'Eastern Mediterranean',
  'Doğu Akdeniz & Ege': 'Eastern Mediterranean & Aegean',
  'Ege Denizi': 'Aegean Sea',
  'Ege Kıyısı (Türkiye)': 'Aegean Coast (Turkey)',
  'Ege Adaları (Yunanistan)': 'Aegean Islands (Greece)',
  'Marmara & Türk Boğazları': 'Marmara & Turkish Straits',
  'Karadeniz': 'Black Sea',
  'Kızıldeniz & Süveyş': 'Red Sea & Suez',
  'Basra Körfezi': 'Persian Gulf',
  'Afrika': 'Africa',
  'Okyanusya': 'Oceania',
  'Akdeniz': 'Mediterranean',
  'Adriyatik': 'Adriatic',
  'Baltık Denizi': 'Baltic Sea',
};

export const V7_HYPOTHESIS_LABELS: Record<string, { tr: string; en: string; el: string; fr: string }> = {
  NOMINAL_TRANSIT: {
    tr: 'Olağan Seyir ve Sensör Varyansı',
    en: 'Nominal Transit & Sensor Variance',
    el: 'Κανονικός Πλους & Διακύμανση Αισθητήρα',
    fr: 'Transit Nominal & Variance Capteur',
  },
  TRANSIENT_SENSOR_OR_NMEA_GLITCH: {
    tr: 'Geçici GNSS / NMEA Alıcı Sapması',
    en: 'Transient GNSS / NMEA Receiver Glitch',
    el: 'Παροδικό Σφάλμα Δέκτη GNSS / NMEA',
    fr: 'Anomalie Transitoire Récepteur GNSS / NMEA',
  },
  SPOOFING_DARK_SHIP_OR_SANCTION_RISK: {
    tr: 'Kasıtlı Konum Aldatma (Spoofing), AIS Karartma veya Yaptırım Riski',
    en: 'Deliberate GNSS Spoofing, AIS Dark-Ship Silence, or Sanction Risk',
    el: 'Σκόπιμη Παραποίηση GNSS (Spoofing), Σίγαση AIS ή Κίνδυνος Κυρώσεων',
    fr: 'Usurpation GNSS (Spoofing), Coupure AIS ou Risque de Sanctions',
  },
  HULL_FOULING_OR_PROPULSION_DRIFT: {
    tr: 'Gövde Kirlenmesi veya Sevk Yakıt Verim Sapması',
    en: 'Hull Bio-Fouling or Propulsion Fuel Efficiency Drift',
    el: 'Ρύπανση Κύτους ή Απόκλιση Απόδοσης Καυσίμου Πρόωσης',
    fr: 'Encrassement de Coque ou Dérive de Rendement Propulsif',
  },
  METOCEAN_OR_CORRIDOR_HAZARD: {
    tr: 'Ağır Deniz/Rüzgar Cephesi, Sığlaşma veya Boğaz Koridor Kısıtı',
    en: 'Severe Metocean Front, Bathymetric Shoaling, or Strait Corridor Constraint',
    el: 'Έντονο Καιρικό Μέτωπο, Αβαθή ή Περιορισμός Διαδρόμου Στενών',
    fr: 'Front Météo-Océanique Sévère, Hauts-Fonds ou Contrainte de Détroit',
  },
};

export const V7_AGENT_PURPOSE_LABELS: Record<string, { tr: string; en: string; el: string; fr: string }> = {
  'caelus-traffic-agent': {
    tr: 'Canlı AIS/NMEA kinematik doğrulama ve boğaz trafik çapraz kontrolü',
    en: 'Live AIS/NMEA kinematic verification & strait corridor cross-check',
    el: 'Ζωντανή κινηματική επαλήθευση AIS/NMEA & διασταύρωση στενών',
    fr: 'Vérification cinématique AIS/NMEA en direct & contrôle des détroits',
  },
  'caelus-spark-verifier': {
    tr: 'Ada SPARK 2014 + Lean 4 çift çekirdekli yaptırım, UKC ve COLREG güvenlik kilidi',
    en: 'Dual-kernel Ada SPARK 2014 + Lean 4 sanction, UKC & COLREG safety interlock',
    el: 'Διπλός πυρήνας Ada SPARK 2014 + Lean 4 για κυρώσεις, UKC & COLREG',
    fr: 'Double noyau Ada SPARK 2014 + Lean 4 pour sanctions, UKC & COLREG',
  },
  'caelus-web-research-agent': {
    tr: 'Resmi OpenSanctions, KEGM VTS ve metocean kaynak çapraz doğrulaması',
    en: 'Official OpenSanctions, VTS & metocean source cross-verification',
    el: 'Επίσημη διασταύρωση OpenSanctions, VTS & μετεωρολογικών πηγών',
    fr: 'Vérification croisée OpenSanctions, VTS & sources météo-océaniques',
  },
  'caelus-vessel-harvester': {
    tr: 'IMO kimlik, gövde arketipi ve 3B yapısal profil doğrulaması',
    en: 'IMO vessel identity, hull archetype & structural profile verification',
    el: 'Επαλήθευση ταυτότητας IMO, τύπου κύτους & δομικού προφίλ',
    fr: 'Vérification identité IMO, archétype de coque & profil structurel',
  },
  'caelus-finance-class-agent': {
    tr: 'Sevk yakıt sapması, demuraj ve klas bakım etkisi analizi',
    en: 'Propulsion fuel drift, demurrage & class maintenance impact analysis',
    el: 'Ανάλυση απόκλισης καυσίμου, επισταλιών & συντήρησης κλάσης',
    fr: 'Analyse dérive carburant, surestaries & impact maintenance classe',
  },
  'caelus-port-docs-agent': {
    tr: 'Liman rıhtım derinliği, acente ve manifesto kısıt denetimi',
    en: 'Port berth depth, agency & manifest constraint audit',
    el: 'Έλεγχος βάθους προβλήτας, πρακτόρευσης & δηλωτικού',
    fr: 'Audit profondeur de quai, agence & contraintes de manifeste',
  },
  'caelus-vault-voice-agent': {
    tr: 'Ed25519 + ML-KEM-768 yerel kasa mühürleme ve denetim zinciri',
    en: 'Ed25519 + ML-KEM-768 local vault sealing & cryptographic audit trail',
    el: 'Σφράγιση Ed25519 + ML-KEM-768 & κρυπτογραφική αλυσίδα ελέγχου',
    fr: 'Scellement Ed25519 + ML-KEM-768 & piste d’audit cryptographique',
  },
};

export const V7_POLICY_CODE_LABELS: Record<string, { tr: string; en: string; el: string; fr: string }> = {
  NAIVE_GREEDY_FULL_SPEED: {
    tr: 'Ham Tam Yol (Açgözlü Temel)',
    en: 'Naive Greedy Full Speed',
    el: 'Άπληστη Πλήρης Ταχύτητα',
    fr: 'Pleine Vitesse Gloutonne',
  },
  JIT_SLOW_STEAM_TO_STRAIT_REOPEN: {
    tr: 'Boğaz Açılışına JIT Ekonomik Seyir',
    en: 'JIT Slow-Steam to Strait Reopen',
    el: 'Οικονομικός Πλους JIT για Άνοιγμα Στενών',
    fr: 'Marche Lente JIT vers Réouverture Détroit',
  },
  WEATHER_SHELTER_HOLD_AND_PRIORITY_BERTH: {
    tr: 'Hava Korunaklı Bekleme & Öncelikli Rıhtım',
    en: 'Weather Shelter Hold & Priority Berth',
    el: 'Αναμονή Προστασίας Καιρού & Προτεραιότητα Προβλήτας',
    fr: 'Attente Abri Météo & Quai Prioritaire',
  },
  COORDINATED_JIT_CVAR_OPTIMAL: {
    tr: 'Koordineli Filo JIT · CVaR-95 Optimal',
    en: 'Coordinated Fleet JIT · CVaR-95 Optimal',
    el: 'Συντονισμένο JIT Στόλου · Βέλτιστο CVaR-95',
    fr: 'JIT Flotte Coordonné · Optimal CVaR-95',
  },
};
