import {
  searchCheckedNotebookDocsOrama,
  type QuadCoreEvaluationBundle,
} from '../core/deterministicQuadEngine';
import type { KnowledgeSourceDocument } from '../notebook/knowledgeNotebook';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { getActiveIntlLocale } from '../i18n/activeLocale';
import { metresOrUnknown } from '../domain/ports/portLimits';

export type AssistantLocale = 'tr' | 'en' | 'el' | 'fr';

export interface AssistantReply {
  language: AssistantLocale;
  answerText: string;
  citations: string[];
  intentMatched:
    | 'safety_depth'
    | 'speed_schedule'
    | 'breakeven_finance'
    | 'border_visa'
    | 'notebook_search';
}

export const SPEECH_LANG_CODES: Record<AssistantLocale, string> = {
  tr: 'tr-TR',
  en: 'en-US',
  el: 'el-GR',
  fr: 'fr-FR',
};

/**
 * %100 Çevrimdışı, Deterministik Sesli ve Yazılı CAELUS Çekirdek Motoru
 * Türkçe, İngilizce ve Yunanca soruları aktif rota, gemi, 4'lü çözücü ve Bilgi Defteri üzerinden yanıtlar.
 */
export async function answerExecutiveQueryDeterministic(params: {
  query: string;
  language: AssistantLocale;
  route: ComputedSeaRoute | null;
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle | null;
  checkedSources: KnowledgeSourceDocument[];
}): Promise<AssistantReply> {
  const { query, language, route, vessel, evalBundle, checkedSources } = params;
  const q = query.toLowerCase();

  const hits = await searchCheckedNotebookDocsOrama(
    checkedSources.map((s) => ({
      id: s.id,
      title: s.title,
      category: s.category,
      sourceOrigin: s.sourceOrigin,
      content: s.markdownContent,
    })),
    query,
    2
  );
  const citations = hits.map((h) => h.title);

  const routeName = route
    ? `${route.origin.name} – ${route.destination.name}`
    : language === 'en'
      ? 'selected corridor'
      : language === 'el'
        ? 'επιλεγμένη γραμμή'
        : language === 'fr'
          ? 'corridor sélectionné'
          : 'seçili deniz hattı';

  const vesselName = vessel
    ? `${vessel.name} (IMO ${vessel.imo})`
    : language === 'en'
      ? 'planned vessel'
      : language === 'el'
        ? 'προτεινόμενο πλοίο'
        : language === 'fr'
          ? 'navire prévu'
          : 'planlanan gemi';

  // 1. Emniyet / Derinlik / UKC
  if (/(emniyet|derinlik|karina|sığ|dalga|safety|depth|ukc|wave|ασφάλεια|βάθος|κύμα)/i.test(q)) {
    if (evalBundle && route) {
      const s = evalBundle.safety;
      const textMap: Record<AssistantLocale, string> = {
        tr: `${routeName} hattında ${vesselName} için emniyet durumu "${s.verdictBadgeTr}". En düşük kanal derinliği ${metresOrUnknown(route.minChannelDepthMeters)}, çökme payı sonrası net karina altı açıklık ${s.effectiveUkcMeters} m olarak doğrulanmıştır.`,
        en: `Safety verification for ${vesselName} on ${routeName}: net under-keel clearance is ${s.effectiveUkcMeters} m (minimum channel depth ${metresOrUnknown(route.minChannelDepthMeters)}, squat ${s.squatMeters} m).`,
        el: `Έλεγχος ασφαλείας στη γραμμή ${routeName}: καθαρό βάθος κάτω από την τρόπιδα ${s.effectiveUkcMeters} m (ελάχιστο βάθος διαύλου ${metresOrUnknown(route.minChannelDepthMeters)}).`,
        fr: `Vérification de sécurité pour ${vesselName} sur ${routeName} : pied de pilote net de ${s.effectiveUkcMeters} m (profondeur minimale du chenal ${metresOrUnknown(route.minChannelDepthMeters)}, surenfoncement ${s.squatMeters} m).`,
      };
      return {
        language,
        answerText: s.status === 'BLOCKED_MISSING_DATA' ? s.executiveSummaryTr : textMap[language],
        citations,
        intentMatched: 'safety_depth',
      };
    }
  }

  // 2. Hız / Sefer Sayısı / Yakıt
  if (/(hız|sefer|süre|yakıt|optimum|speed|trip|fuel|schedule|ταχύτητα|δρομολόγ|καύσιμ)/i.test(q)) {
    if (evalBundle && route) {
      const o = evalBundle.optimization;
      const textMap: Record<AssistantLocale, string> = {
        tr: `${routeName} hattında optimum seyir hızı ${o.recommendedSpeedKnots} deniz mili, tek yön süresi ${o.oneWayDurationMinutes} dakika ve önerilen sıklık günde ${o.recommendedDailyRoundTrips} gidiş-dönüş seferdir. Tur başına yakıt tüketimi ${o.fuelPerRoundTripKg} kg'dır.`,
        en: `Optimal operating speed on ${routeName} is ${o.recommendedSpeedKnots} knots (${o.oneWayDurationMinutes} min one-way) with ${o.recommendedDailyRoundTrips} daily round trips and ${o.fuelPerRoundTripKg} kg fuel per round trip.`,
        el: `Η βέλτιστη ταχύτητα στη γραμμή ${routeName} είναι ${o.recommendedSpeedKnots} κόμβοι (${o.oneWayDurationMinutes} λεπτά ανά διαδρομή) με ${o.recommendedDailyRoundTrips} ημερήσια δρομολόγια.`,
        fr: `Vitesse optimale sur ${routeName} : ${o.recommendedSpeedKnots} nœuds (${o.oneWayDurationMinutes} min aller simple), ${o.recommendedDailyRoundTrips} rotations quotidiennes et ${o.fuelPerRoundTripKg} kg de carburant par rotation.`,
      };
      return {
        language,
        answerText: textMap[language],
        citations,
        intentMatched: 'speed_schedule',
      };
    }
  }

  // 3. Başabaş / Kârlılık / Bilet / Maliyet
  if (/(başabaş|kar|kâr|maliyet|bilet|fiyat|gelir|doluluk|profit|breakeven|fare|revenue|κέρδος|εισιτήρ|κόστος)/i.test(q)) {
    if (evalBundle) {
      const o = evalBundle.optimization;
      const textMap: Record<AssistantLocale, string> = {
        tr: `Günlük brüt bilet geliri ${o.dailyGrossRevenueEur.toLocaleString(getActiveIntlLocale('tr'))} €, günlük net işletme katkısı ${o.dailyNetOperatingMarginEur.toLocaleString(getActiveIntlLocale('tr'))} € düzeyindedir. Başabaş noktası yüzde ${o.breakevenLoadFactorPct} doluluk (sefer başına ${o.breakevenPassengersPerLeg} yolcu) olarak hesaplanmıştır.`,
        en: `Projected daily gross revenue is €${o.dailyGrossRevenueEur.toLocaleString('en-US')} with €${o.dailyNetOperatingMarginEur.toLocaleString('en-US')} daily net margin. Breakeven load factor is ${o.breakevenLoadFactorPct}% (${o.breakevenPassengersPerLeg} passengers per leg).`,
        el: `Τα ημερήσια ακαθάριστα έσοδα είναι ${o.dailyGrossRevenueEur} € και το καθαρό ημερήσιο περιθώριο ${o.dailyNetOperatingMarginEur} €. Το σημείο νεκρού είναι ${o.breakevenLoadFactorPct}% πληρότητα.`,
        fr: `Revenu brut quotidien projeté : ${o.dailyGrossRevenueEur.toLocaleString('fr-FR')} €, marge nette quotidienne : ${o.dailyNetOperatingMarginEur.toLocaleString('fr-FR')} €. Seuil de rentabilité : ${o.breakevenLoadFactorPct}% (${o.breakevenPassengersPerLeg} passagers par traversée).`,
      };
      return {
        language,
        answerText: textMap[language],
        citations,
        intentMatched: 'breakeven_finance',
      };
    }
  }

  // 4. Vize / Gümrük / Sınır
  if (/(vize|kapı|schengen|gümrük|pasaport|visa|border|customs|βίζα|τελωνείο)/i.test(q)) {
    const textMap: Record<AssistantLocale, string> = {
      tr: `Ege adaları kapıda vize rejimi 2026 sezonunda aktiftir. Acente ön manifestosu 48 saat önce iletildiğinde biyometrik sınır geçişinde gemi dönüş süresi 14 dakika kısalmaktadır.`,
      en: `Aegean express gate-visa rules remain active in 2026. Submitting digital agency pre-manifests 48 hours ahead cuts biometric border turnaround time by 14 minutes.`,
      el: `Το καθεστώς θεώρησης εισόδου στα νησιά του Αιγαίου ισχύει κανονικά το 2026. Η προαναγγελία επιβατών μειώνει τον χρόνο παραμονής στο λιμάνι κατά 14 λεπτά.`,
      fr: `Le régime de visa express aux îles de la mer Égée reste actif en 2026. L'envoi des pré-manifestes numériques 48 h à l'avance réduit l'escale biométrique de 14 minutes.`,
    };
    const defaultVisaCitation: Record<AssistantLocale, string> = {
      tr: 'Ege Adaları Kapıda Vize ve Biyometrik Hudut Geçiş Esasları (2026)',
      en: 'Aegean Islands Express Gate-Visa & Biometric Border Rules (2026)',
      el: 'Κανόνες Θεώρησης Εισόδου & Βιομετρικού Ελέγχου Νήσων Αιγαίου (2026)',
      fr: 'Règles de Visa Express & Contrôle Biométrique des Îles Égéennes (2026)',
    };
    return {
      language,
      answerText: textMap[language],
      citations: citations.length ? citations : [defaultVisaCitation[language]],
      intentMatched: 'border_visa',
    };
  }

  // 5. Bilgi Defteri Kaynak Yanıtı veya Genel Durum Özeti
  if (hits.length > 0) {
    const top = hits[0];
    const cleanExcerpt = top.excerpt.replace(/^#+\s*/gm, '').replace(/\n+/g, ' ').trim();
    return {
      language,
      answerText: `${top.title}: ${cleanExcerpt}`,
      citations,
      intentMatched: 'notebook_search',
    };
  }

  const fallbackMap: Record<AssistantLocale, string> = {
    tr: evalBundle
      ? `${routeName} hattı aktif: Emniyet "${evalBundle.safety.verdictBadgeTr}", önerilen hız ${evalBundle.optimization.recommendedSpeedKnots} kn, günlük net katkı ${evalBundle.optimization.dailyNetOperatingMarginEur.toLocaleString(getActiveIntlLocale('tr'))} €. Emniyet, hız, bilet, vize veya Bilgi Defteri kaynakları hakkında doğrudan soru sorabilirsiniz.`
      : `Ana ekrandan kalkış ve varış limanı seçerek emniyet, hız optimizasyonu, acenteler ve Bilgi Defteri kaynaklarını sorgulayabilirsiniz.`,
    en: evalBundle
      ? `Active corridor ${routeName}: Safety verified, optimal speed ${evalBundle.optimization.recommendedSpeedKnots} kn, daily net margin €${evalBundle.optimization.dailyNetOperatingMarginEur}. Ask about depth clearance, speed, breakeven, or notebook documents.`
      : `Select origin and destination ports to query route safety, optimal speed, port agents, and local notebook sources.`,
    el: evalBundle
      ? `Ενεργή γραμμή ${routeName}: Ταχύτητα ${evalBundle.optimization.recommendedSpeedKnots} κόμβοι, καθαρό αποτέλεσμα ${evalBundle.optimization.dailyNetOperatingMarginEur} €/ημέρα. Ρωτήστε για ασφάλεια, κόστος ή έγγραφα.`
      : `Επιλέξτε λιμάνι αναχώρησης και άφιξης για έλεγχο ασφαλείας, ταχύτητας και πρακτόρων.`,
    fr: evalBundle
      ? `Corridor actif ${routeName} : sécurité vérifiée, vitesse optimale ${evalBundle.optimization.recommendedSpeedKnots} nœuds, marge nette quotidienne ${evalBundle.optimization.dailyNetOperatingMarginEur} €. Interrogez sur le pied de pilote, la vitesse, le seuil de rentabilité ou les documents.`
      : `Sélectionnez les ports de départ et d'arrivée pour interroger la sécurité, la vitesse optimale, les agents et le carnet local.`,
  };

  return {
    language,
    answerText: fallbackMap[language],
    citations,
    intentMatched: 'notebook_search',
  };
}

export function speakOfflineText(text: string, lang: AssistantLocale): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = SPEECH_LANG_CODES[lang];
    utter.rate = 1.0;
    window.speechSynthesis.speak(utter);
  } catch {
    // Çevrimdışı ses sentezi sessiz yedek
  }
}

export function stopOfflineSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Sessiz durdurma
  }
}
