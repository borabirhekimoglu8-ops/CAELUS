/**
 * CAELUS OS — Runtime Localization Layer for Daemon, Feeds, Formal Gates & Maritime Registries
 *
 * Ensures zero Turkish leaks into English (`en`), Greek (`el`), or French (`fr`) views
 * even when local daemon payloads (`caelus_daemon`) include Turkish metadata strings.
 */
import { getActiveLocale, type ActiveLocaleCode } from './activeLocale';

export function localizeFeedModeLabel(rawMode: string | undefined, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  const m = (rawMode || '').trim();
  if (!m) return '';
  if (loc === 'tr') return m;

  const lastLiveMatch = m.match(/\((?:Son Canlı|Last Live|Τελευταία|Dernier direct)\s*:\s*([^)]+)\)/i);
  const tsSuffix = lastLiveMatch ? lastLiveMatch[1].trim() : null;

  if (m.includes('ÇEVRİMDIŞI ÖNBELLEK') || m.toLowerCase() === 'cached_offline') {
    if (loc === 'el') {
      return tsSuffix ? `ΠΡΟΣΩΡΙΝΗ ΜΝΗΜΗ (Τελευταία: ${tsSuffix})` : 'ΠΡΟΣΩΡΙΝΗ ΜΝΗΜΗ ΕΚΤΟΣ ΣΥΝΔΕΣΗΣ';
    }
    if (loc === 'fr') {
      return tsSuffix ? `CACHE HORS LIGNE (Dernier direct : ${tsSuffix})` : 'CACHE HORS LIGNE';
    }
    return tsSuffix ? `OFFLINE CACHE (Last Live: ${tsSuffix})` : 'OFFLINE CACHE';
  }
  if (m.includes('KAYITLI TEKRAR') || m.toLowerCase() === 'recorded_replay') {
    return loc === 'el' ? 'ΚΑΤΑΓΕΓΡΑΜΜΕΝΗ ΑΝΑΠΑΡΑΓΩΓΗ' : loc === 'fr' ? 'RELECTURE ENREGISTRÉE' : 'RECORDED REPLAY';
  }
  if (m.includes('YEREL NMEA') || m.toLowerCase() === 'local_nmea') {
    return loc === 'el' ? 'ΤΟΠΙΚΟ NMEA' : loc === 'fr' ? 'NMEA LOCAL' : 'LOCAL NMEA';
  }
  if (m.includes('CANLI AIS') || m.toLowerCase() === 'live_ais') {
    return loc === 'el' ? 'ΖΩΝΤΑΝΟ AIS' : loc === 'fr' ? 'AIS EN DIRECT' : 'LIVE AIS';
  }
  if (m === 'CANLI' || m.toLowerCase() === 'live') {
    return loc === 'el' ? 'ΖΩΝΤΑΝΑ' : loc === 'fr' ? 'EN DIRECT' : 'LIVE';
  }
  return m;
}

const FEED_NAMES_BY_ID: Record<string, { en: string; el: string; fr: string }> = {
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

export function localizeFeedName(id: string, fallbackName: string, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return fallbackName;
  const entry = FEED_NAMES_BY_ID[id];
  if (entry) return entry[loc];
  return fallbackName;
}

const STRAIT_META_BY_ID: Record<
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

export function localizeStraitName(id: string, fallbackName: string, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return fallbackName;
  return STRAIT_META_BY_ID[id]?.name[loc] ?? fallbackName;
}

export function localizeStraitTreaty(id: string, fallbackTreaty: string, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return fallbackTreaty;
  return STRAIT_META_BY_ID[id]?.treaty[loc] ?? fallbackTreaty;
}

const SPARK_GATE_REGULATIONS: Record<string, { en: string; el: string; fr: string }> = {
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

export function localizeSparkGateRegulation(
  gateId: string,
  fallbackReg: string,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return fallbackReg;
  return SPARK_GATE_REGULATIONS[gateId]?.[loc] ?? fallbackReg;
}

const IMO_STAGE_LABELS: Record<string, { en: string; el: string; fr: string }> = {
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

export function localizeImoStageLabel(
  stageId: string,
  fallbackLabel: string,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return fallbackLabel;
  return IMO_STAGE_LABELS[stageId]?.[loc] ?? fallbackLabel;
}

export function localizeBrainTierRole(
  tierKey: 'fast_local' | 'reasoning',
  fallbackRole: string | undefined,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return fallbackRole ?? '';
  if (tierKey === 'fast_local') {
    return loc === 'el'
      ? 'Ταξινόμηση, σύνοψη, σχήμα και προέλεγχος'
      : loc === 'fr'
        ? 'Classification, synthèse, schéma et pré-vérification'
        : 'Classification, summarization, schema & pre-verification';
  }
  return loc === 'el'
    ? 'Πολυβηματικός ναυτιλιακός σχεδιασμός, κανονισμοί και οικονομική σύνθεση'
    : loc === 'fr'
      ? 'Planification maritime multi-étapes, réglementation et synthèse financière'
      : 'Multi-step maritime planning, regulatory & financial synthesis';
}

export function localizeResearchCitationText(
  cit: { id: string; title: string; summary: string; mode: string },
  locale?: ActiveLocaleCode
): { title: string; summary: string; mode: string } {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return { title: cit.title, summary: cit.summary, mode: cit.mode };

  let title = cit.title;
  let summary = cit.summary;

  if (cit.id === 'open-meteo-marine-straits' || title.includes('Türk Boğazları')) {
    title =
      loc === 'el'
        ? 'Open-Meteo Marine — Τηλεμετρία Κυματισμού & Ρευμάτων Στενών'
        : loc === 'fr'
          ? 'Open-Meteo Marine — Télémétrie Houle & Courants des Détroits'
          : 'Open-Meteo Marine — Turkish Straits Wave & Current Telemetry';
    const hsMatch = summary.match(/Hs=([\d.,]+)/i);
    const tpMatch = summary.match(/Tp=([\d.,]+)/i);
    const curMatch = summary.match(/=([\d.,]+)\s*m\/s/i);
    if (hsMatch) {
      const hs = hsMatch[1];
      const tp = tpMatch ? tpMatch[1] : '—';
      const cur = curMatch ? curMatch[1] : '—';
      summary =
        loc === 'el'
          ? `Σημαντικό ύψος κύματος Hs=${hs} m, περίοδος Tp=${tp} s, επιφανειακό ρεύμα=${cur} m/s.`
          : loc === 'fr'
            ? `Hauteur significative de houle Hs=${hs} m, période Tp=${tp} s, courant de surface=${cur} m/s.`
            : `Significant wave height Hs=${hs} m, period Tp=${tp} s, surface current velocity=${cur} m/s.`;
    }
  } else if (cit.id === 'ecb-fx-daily' || title.includes('(ECB)')) {
    const isCache = cit.id === 'ecb-fx-daily' && title.includes('Önbelle');
    title = isCache
      ? loc === 'el'
        ? 'Ευρωπαϊκή Κεντρική Τράπεζα (ECB) — Αποθηκευμένες Ισοτιμίες'
        : loc === 'fr'
          ? 'Banque centrale européenne (BCE) — Taux de change en cache'
          : 'European Central Bank (ECB) — Cached FX Rates'
      : loc === 'el'
        ? 'Ευρωπαϊκή Κεντρική Τράπεζα (ECB) — Ημερήσιες Ισοτιμίες'
        : loc === 'fr'
          ? 'Banque centrale européenne (BCE) — Taux de change quotidiens'
          : 'European Central Bank (ECB) — Daily FX Rates';
    const usdMatch = summary.match(/EUR\/USD=(N\/A|\d+(?:[.,]\d+)?)/);
    const tryMatch = summary.match(/EUR\/TRY=(N\/A|\d+(?:[.,]\d+)?)/);
    if (usdMatch || tryMatch) {
      const usd = usdMatch ? usdMatch[1] : '—';
      const tryRate = tryMatch ? tryMatch[1] : '—';
      const feed = summary.includes('ECB XML')
        ? loc === 'el'
          ? ' (επίσημη ροή XML της ECB)'
          : loc === 'fr'
            ? ' (flux XML officiel de la BCE)'
            : ' (official ECB XML feed)'
        : '';
      summary = `EUR/USD=${usd}, EUR/TRY=${tryRate}${feed}.`;
    }
  } else if (cit.id === 'usgs-marine-seismic' || title.includes('USGS')) {
    title =
      loc === 'el'
        ? 'USGS / UNESCO NEAMTWS — Θαλάσσια Σεισμική & Παρακολούθηση Τσουνάμι'
        : loc === 'fr'
          ? 'USGS / UNESCO NEAMTWS — Surveillance sismique marine & tsunamis'
          : 'USGS / UNESCO NEAMTWS — Marine Seismic & Tsunami Watch';
    const countMatch = summary.match(/\((\d+)\s*kay[ıi]t\)/i);
    if (countMatch) {
      const n = countMatch[1];
      summary =
        loc === 'el'
          ? `Παγκόσμια σεισμική ροή GeoJSON τελευταίου 24ώρου (${n} εγγραφές).`
          : loc === 'fr'
            ? `Flux GeoJSON sismique mondial des dernières 24 h (${n} entrées).`
            : `Global seismic GeoJSON feed for the last 24 hours (${n} records).`;
    }
  } else if (title.includes('OpenSanctions')) {
    const sanctionBytes = summary.match(/\((\d+)\s*bayt/i);
    if (sanctionBytes) {
      const b = sanctionBytes[1];
      summary =
        loc === 'el'
          ? `Επαληθευμένη βάση ναυτιλιακών κυρώσεων και ελέγχων λιμένα (${b} bytes, συνδεδεμένη με την πύλη Verify_Sanction_Lock).`
          : loc === 'fr'
            ? `Base vérifiée de sanctions maritimes et de contrôle par l'État du port (${b} octets, liée à la porte Verify_Sanction_Lock).`
            : `Verified maritime sanctions and port state control database (${b} bytes, linked to the Verify_Sanction_Lock gate).`;
    }
    title =
      loc === 'el'
        ? 'OpenSanctions — Μητρώο Ναυτιλιακών Κυρώσεων (OFAC/EU/UN)'
        : loc === 'fr'
          ? 'OpenSanctions — Registre Sanctions Maritimes (OFAC/UE/ONU)'
          : 'OpenSanctions — Maritime Sanctions Registry (OFAC/EU/UN)';
  } else if (title.includes('EUR-Lex')) {
    title =
      loc === 'el'
        ? 'EUR-Lex — Κανονισμοί EU ETS & FuelEU Maritime'
        : loc === 'fr'
          ? 'EUR-Lex — Règlements EU ETS & FuelEU Maritime'
          : 'EUR-Lex — EU ETS & FuelEU Maritime Regulations';
  } else if (title.includes('PortWatch')) {
    const portwatchBytes = summary.match(/\((\d+)\s*bayt/i);
    if (portwatchBytes) {
      const b = portwatchBytes[1];
      summary =
        loc === 'el'
          ? `Πακέτο πραγματικών παρατηρήσεων για τα Τουρκικά Στενά, το Σουέζ και τα παγκόσμια θαλάσσια περάσματα (${b} bytes).`
          : loc === 'fr'
            ? `Paquet d'observations réelles des détroits turcs, de Suez et des passages maritimes mondiaux (${b} octets).`
            : `Real observation package for the Turkish Straits, Suez and global sea passages (${b} bytes).`;
    }
    title =
      loc === 'el'
        ? 'IMF PortWatch — Παρακολούθηση Παγκόσμιων Στενών'
        : loc === 'fr'
          ? 'IMF PortWatch — Surveillance des Détroits Mondiaux'
          : 'IMF PortWatch — Global Chokepoints & Port Monitor';
  } else if (title.includes('NOAA')) {
    title =
      loc === 'el'
        ? 'NOAA SWPC / NDBC — Ναυτιλιακός Καιρός & Σημαδούρες'
        : loc === 'fr'
          ? 'NOAA SWPC / NDBC — Météo Marine & Bouées'
          : 'NOAA SWPC / NDBC — Marine Weather & Buoy Telemetry';
  }

  return {
    title,
    summary,
    mode: localizeFeedModeLabel(cit.mode, loc),
  };
}

const REGION_LABEL_EN: Record<string, string> = {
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

export function localizePortRegionLabel(regionLabel: string, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return regionLabel;
  return REGION_LABEL_EN[regionLabel] ?? regionLabel;
}

const V7_HYPOTHESIS_LABELS: Record<string, { tr: string; en: string; el: string; fr: string }> = {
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

export function localizeV7HypothesisTitle(
  code: string,
  fallbackTr?: string,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  const entry = V7_HYPOTHESIS_LABELS[code];
  if (entry) return entry[loc];
  if (loc === 'tr' && fallbackTr) return fallbackTr;
  return code.replace(/_/g, ' ');
}

const V7_AGENT_PURPOSE_LABELS: Record<string, { tr: string; en: string; el: string; fr: string }> = {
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

export function localizeV7AgentPurpose(
  agentId: string,
  fallbackTr?: string,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  const entry = V7_AGENT_PURPOSE_LABELS[agentId];
  if (entry) return entry[loc];
  if (loc === 'tr' && fallbackTr) return fallbackTr;
  return agentId;
}

export function localizeV7CoreName(rawCoreName: string | undefined, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return rawCoreName || 'CAELUS Çekirdek';
  if (loc === 'el') return 'Πυρήνας CAELUS';
  if (loc === 'fr') return 'Noyau CAELUS';
  return 'CAELUS Core';
}

export function localizeV7OnnxSlotState(slotState: string | undefined, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (slotState === 'ONNX_WEIGHTS_STAGED_HYBRID_PHYSICS_ACTIVE') {
    if (loc === 'tr') return 'ONNX Ağırlıkları Yüklü · Hibrit Fizik Aktif';
    if (loc === 'el') return 'Βάρη ONNX Φορτωμένα · Υβριδική Φυσική Ενεργή';
    if (loc === 'fr') return 'Poids ONNX Chargés · Physique Hybride Active';
    return 'ONNX Weights Staged · Hybrid Physics Active';
  }
  if (loc === 'tr') return 'Deterministik Fizik Aktif · ONNX Slotu Hazır (Eğitilmiş Ağırlık Yok)';
  if (loc === 'el') return 'Ντετερμινιστική Φυσική Ενεργή · Θέση ONNX Έτοιμη (Χωρίς Εκπαιδευμένα Βάρη)';
  if (loc === 'fr') return 'Physique Déterministe Active · Slot ONNX Prêt (Aucun Poids Entraîné)';
  return 'Deterministic Physics Active · ONNX Slot Ready (No Trained Weights Staged)';
}

export function localizeV7StrategyTitle(
  strategyId: string,
  fallbackTitle: string,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  if (strategyId === 'caelus-incumbent-baseline-v6') {
    if (loc === 'tr') return 'Standart Sabit Hız ve Emniyetli Dinlenme Politikası';
    if (loc === 'el') return 'Τυπική Πολιτική Σταθερής Ταχύτητας & Ασφαλούς Ανάπαυσης';
    if (loc === 'fr') return 'Politique Standard Vitesse Constante & Repos Sécurisé';
    return 'Standard Fixed-Speed & Safe STCW Rest Baseline Policy';
  }
  if (strategyId === 'candidate-A-verified-jit-squat-optimal') {
    if (loc === 'tr') return 'Kanıtlı JIT Tıkanıklık Yavaşlatma ve Dinamik Squat Emniyet Stratejisi';
    if (loc === 'el') return 'Επαληθευμένη Στρατηγική JIT & Δυναμικού Squat Ασφαλείας';
    if (loc === 'fr') return 'Stratégie Vérifiée JIT Congestion & Sécurité Squat Dynamique';
    return 'Verified JIT Congestion Slow-Steam & Dynamic Squat Safety Strategy';
  }
  if (strategyId === 'candidate-B-greedy-unsafe-overload') {
    if (loc === 'tr') return 'Yüksek Karlı Aşırı Yükleme ve STCW İhlalli Strateji (Güvensiz)';
    if (loc === 'el') return 'Μη Ασφαλής Στρατηγική Υπερφόρτωσης & Παραβίασης STCW';
    if (loc === 'fr') return 'Stratégie Surcharge & Violation STCW (Non Sécurisée)';
    return 'High-Margin Overload & STCW-Violating Strategy (Unsafe)';
  }
  if (loc !== 'tr' && /[çğıöşüÇĞİÖŞÜ]/.test(fallbackTitle)) {
    return strategyId;
  }
  return fallbackTitle;
}

export function localizeV7PolicyCode(policyCode: string, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  const map: Record<string, { tr: string; en: string; el: string; fr: string }> = {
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
  return map[policyCode]?.[loc] ?? policyCode.replace(/_/g, ' ');
}

export function localizeV7SelfCritique(
  critique: {
    dominant_thesis_code: string;
    dominant_probability: number;
    strongest_antithesis_code: string;
    antithesis_probability: number;
    entropy_reduction_nats: number;
    critique_summary_tr: string;
    falsification_check_tr: string;
  },
  locale?: ActiveLocaleCode
): { summary: string; falsification: string } {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') {
    return {
      summary: critique.critique_summary_tr,
      falsification: critique.falsification_check_tr,
    };
  }
  const thesis = localizeV7HypothesisTitle(critique.dominant_thesis_code, undefined, loc);
  const anti = localizeV7HypothesisTitle(critique.strongest_antithesis_code, undefined, loc);
  const domPct = (critique.dominant_probability * 100).toFixed(1);
  const antiPct = (critique.antithesis_probability * 100).toFixed(1);
  const dH = critique.entropy_reduction_nats.toFixed(3);
  if (loc === 'el') {
    return {
      summary: `Κυρίαρχη θέση: ${thesis} (${domPct}%) έναντι αντιθέσεως ${anti} (${antiPct}%). Μείωση εντροπίας: ${dH} nats.`,
      falsification: `Έλεγχος διάψευσης Κόκκινης/Μπλε Ομάδας: η εναλλακτική υπόθεση (${anti}) διατηρεί βαθμονομημένη πιθανότητα ${antiPct}% έως την πλήρη επαλήθευση αισθητήρων.`,
    };
  }
  if (loc === 'fr') {
    return {
      summary: `Thèse dominante : ${thesis} (${domPct} %) face à l’antithèse ${anti} (${antiPct} %). Réduction d’entropie : ${dH} nats.`,
      falsification: `Contrôle de falsification Red/Blue Team : l’hypothèse concurrente (${anti}) conserve ${antiPct} % de masse calibrée jusqu’à contre-vérification capteurs.`,
    };
  }
  return {
    summary: `Dominant thesis: ${thesis} (${domPct}%) vs strongest antithesis ${anti} (${antiPct}%). Epistemic entropy reduction: ${dH} nats.`,
    falsification: `Red/Blue falsification check: competing hypothesis (${anti}) retains ${antiPct}% calibrated posterior mass pending cross-sensor corroboration.`,
  };
}
