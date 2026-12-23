/**
 * CAELUS OS — Runtime Localization Layer for Daemon, Feeds, Formal Gates & Maritime Registries
 *
 * Ensures zero Turkish leaks into English (`en`), Greek (`el`), or French (`fr`) views
 * even when local daemon payloads (`caelus_daemon`) include Turkish metadata strings.
 */
import { getActiveLocale, type ActiveLocaleCode } from './activeLocale';
import {
  FEED_NAMES_BY_ID,
  IMO_STAGE_LABELS,
  REGION_LABEL_EN,
  SPARK_GATE_REGULATIONS,
  STRAIT_META_BY_ID,
  V7_AGENT_PURPOSE_LABELS,
  V7_HYPOTHESIS_LABELS,
  V7_POLICY_CODE_LABELS,
} from './locales/runtimeTables';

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

export function localizeFeedName(id: string, fallbackName: string, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return fallbackName;
  const entry = FEED_NAMES_BY_ID[id];
  if (entry) return entry[loc];
  return fallbackName;
}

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

export function localizeSparkGateRegulation(
  gateId: string,
  fallbackReg: string,
  locale?: ActiveLocaleCode
): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return fallbackReg;
  return SPARK_GATE_REGULATIONS[gateId]?.[loc] ?? fallbackReg;
}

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

export function localizePortRegionLabel(regionLabel: string, locale?: ActiveLocaleCode): string {
  const loc = locale ?? getActiveLocale();
  if (loc === 'tr') return regionLabel;
  return REGION_LABEL_EN[regionLabel] ?? regionLabel;
}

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
  return V7_POLICY_CODE_LABELS[policyCode]?.[loc] ?? policyCode.replace(/_/g, ' ');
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
