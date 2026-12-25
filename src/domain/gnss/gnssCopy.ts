/**
 * K8 — Self-Contained 14-Locale Civilian Maritime GNSS Safety Copy.
 *
 * Kept strictly inside `src/domain/gnss/gnssCopy.ts` so `src/locales/*.json`, `src/i18n/**`,
 * and `MANIFEST.sha256` remain untouched (zero merge conflict with parallel cleanup branches).
 *
 * Safety invariants enforced by `tests/domain/gnss-safety.test.ts`:
 * - Strictly civilian navigation safety framing (visual/radar cross-check advisory).
 * - Zero country, flag, actor, or emitter attribution.
 * - Zero banned phrases across all 14 locales.
 */
import { getActiveLocale, getActiveUiLocale, type ActiveUiLocaleCode } from '../../i18n/activeLocale';
import type { GnssSignalCode } from './types';

export interface GnssSafetyCopy {
  readonly sectionTitle: string;
  readonly warningBadge: string;
  readonly warningHeadline: string;
  readonly warningDetail: string;
  readonly unknownStatus: string;
  readonly normalStatus: string;
  readonly candidateStatus: string;
  readonly loadingStatus: string;
  readonly offlineCacheBadge: (lastLiveUtc: string) => string;
  readonly cellSummary: (anomalous: number, paired: number) => string;
  readonly listToggle: (count: number) => string;
  readonly windowLabel: string;
  readonly sourcesLabel: string;
  readonly navNoticeLabel: string;
  readonly signalLabels: Readonly<Record<GnssSignalCode, string>>;
}

const COPY_TR: GnssSafetyCopy = {
  sectionTitle: 'Sivil GNSS seyir emniyeti',
  warningBadge: 'DOĞRULANMIŞ ÇOKLU GEMİ SAPMASI',
  warningHeadline: 'GNSS konum sapması şüphesi — görsel/radar doğrulaması önerilir',
  warningDetail:
    'Bölgedeki birden fazla geminin AIS konum raporlarında eşzamanlı fizik dışı sapma ölçüldü. Konumu görsel kerteriz, radar paralel indeks ve derinlik konturu ile çapraz doğrulayın.',
  unknownStatus: 'GNSS anomali durumu: bilinmiyor (yetersiz AIS çifti)',
  normalStatus: 'Doğrulanmış çoklu gemi konum sapması görülmedi',
  candidateStatus: 'Aday hücre (doğrulanmadı — ardışık gözlem penceresi bekleniyor)',
  loadingStatus: 'AIS konum çiftleri değerlendiriliyor…',
  offlineCacheBadge: (utc) => `ÇEVRİMDIŞI ÖNBELLEK (Son Canlı: ${utc})`,
  cellSummary: (anomalous, paired) => `${anomalous} / ${paired} eşleşen gemide eşzamanlı sapma`,
  listToggle: (count) => `Doğrulanmış sapma hücreleri (${count})`,
  windowLabel: 'Gözlem aralığı',
  sourcesLabel: 'Kaynak',
  navNoticeLabel: 'Açık sivil seyir duyurusu',
  signalLabels: {
    S1_IMPLIED_SOG_JUMP: 'Gövde hız zarfı aşımı',
    S1_LAND_JUMP: 'Seyir halinden iç karaya sıçrama',
    S2A_POINT_STACKING: 'Liman dışı tek noktaya yığılma',
    S2B_CIRCULAR_RING: 'Sabit yarıçaplı çember sapması',
    S2C_GRID_SNAPPING: 'Düzenli derece ızgarasına oturma',
    S3_SYNC_VECTOR_DRIFT: 'Eşzamanlı çoklu gemi vektör kayması',
  },
};

const COPY_EN: GnssSafetyCopy = {
  sectionTitle: 'Civilian GNSS navigation safety',
  warningBadge: 'VERIFIED MULTI-VESSEL ANOMALY',
  warningHeadline: 'Suspected GNSS position anomaly — verify with visual/radar bearings',
  warningDetail:
    'Simultaneous non-physical position jumps measured across multiple vessels’ AIS reports in this area. Cross-check position with visual bearings, radar parallel indexing, and depth contours.',
  unknownStatus: 'GNSS anomaly status: unknown (insufficient paired AIS reports)',
  normalStatus: 'No verified multi-vessel position anomaly observed',
  candidateStatus: 'Candidate cell (unverified — awaiting consecutive observation window)',
  loadingStatus: 'Evaluating paired AIS position reports…',
  offlineCacheBadge: (utc) => `OFFLINE CACHE (Last Live: ${utc})`,
  cellSummary: (anomalous, paired) => `Simultaneous anomaly across ${anomalous} of ${paired} paired ships`,
  listToggle: (count) => `Verified anomaly cells (${count})`,
  windowLabel: 'Observation window',
  sourcesLabel: 'Source',
  navNoticeLabel: 'Open civilian navigational notice',
  signalLabels: {
    S1_IMPLIED_SOG_JUMP: 'Implied speed above hull envelope',
    S1_LAND_JUMP: 'Underway jump onto inland mask',
    S2A_POINT_STACKING: 'Offshore single-point stacking',
    S2B_CIRCULAR_RING: 'Constant-radius circular ring pattern',
    S2C_GRID_SNAPPING: 'Regular coordinate lattice quantization',
    S3_SYNC_VECTOR_DRIFT: 'Synchronized multi-vessel vector drift',
  },
};

const COPY_EL: GnssSafetyCopy = {
  sectionTitle: 'Πολιτική ασφάλεια ναυσιπλοΐας GNSS',
  warningBadge: 'ΕΠΙΒΕΒΑΙΩΜΕΝΗ ΑΠΟΚΛΙΣΗ ΠΟΛΛΩΝ ΠΛΟΙΩΝ',
  warningHeadline: 'Πιθανή απόκλιση θέσης GNSS — συνιστάται επαλήθευση με οπτικές διοπτεύσεις ή ραντάρ',
  warningDetail:
    'Μετρήθηκαν ταυτόχρονες μη φυσικές μετατοπίσεις θέσης στις αναφορές AIS πολλών πλοίων στην περιοχή. Διασταυρώστε τη θέση με οπτικές διοπτεύσεις, παράλληλη δεικτοδότηση ραντάρ και ισοβαθείς.',
  unknownStatus: 'Κατάσταση απόκλισης GNSS: άγνωστη (ανεπαρκή ζεύγη AIS)',
  normalStatus: 'Δεν παρατηρήθηκε επιβεβαιωμένη απόκλιση θέσης πολλών πλοίων',
  candidateStatus: 'Υποψήφιο κελί (μη επιβεβαιωμένο — αναμονή διαδοχικού παραθύρου)',
  loadingStatus: 'Αξιολόγηση ζευγών αναφορών AIS…',
  offlineCacheBadge: (utc) => `ΚΡΥΦΗ ΜΝΗΜΗ ΕΚΤΟΣ ΣΥΝΔΕΣΗΣ (Τελευταία ζωντανή: ${utc})`,
  cellSummary: (anomalous, paired) => `Ταυτόχρονη απόκλιση σε ${anomalous} από ${paired} πλοία`,
  listToggle: (count) => `Επιβεβαιωμένα κελιά απόκλισης (${count})`,
  windowLabel: 'Παράθυρο παρατήρησης',
  sourcesLabel: 'Πηγή',
  navNoticeLabel: 'Ανοικτή αγγελία ασφάλειας ναυσιπλοΐας',
  signalLabels: {
    S1_IMPLIED_SOG_JUMP: 'Υπονοούμενη ταχύτητα εκτός ορίων γάστρας',
    S1_LAND_JUMP: 'Άλμα θέσης εν πλω προς την ξηρά',
    S2A_POINT_STACKING: 'Συσσώρευση πλοίων σε ένα σημείο ανοικτής θαλάσσης',
    S2B_CIRCULAR_RING: 'Κυκλική τροχιά σταθερής ακτίνας',
    S2C_GRID_SNAPPING: 'Κβαντισμός σε κανονικό πλέγμα συντεταγμένων',
    S3_SYNC_VECTOR_DRIFT: 'Συγχρονισμένη διανυσματική μετατόπιση πλοίων',
  },
};

const COPY_FR: GnssSafetyCopy = {
  sectionTitle: 'Sécurité de navigation civile GNSS',
  warningBadge: 'ANOMALIE MULTI-NAVIRES VÉRIFIÉE',
  warningHeadline: 'Anomalie de position GNSS suspectée — vérification par relèvements visuels ou radar recommandée',
  warningDetail:
    'Des écarts de position non physiques simultanés ont été mesurés dans les rapports AIS de plusieurs navires de cette zone. Recoupez la position par relèvements visuels, index parallèles radar et lignes de sonde.',
  unknownStatus: 'État d’anomalie GNSS : inconnu (paires AIS insuffisantes)',
  normalStatus: 'Aucune anomalie de position multi-navires vérifiée',
  candidateStatus: 'Cellule candidate (non vérifiée — en attente de fenêtre consécutive)',
  loadingStatus: 'Évaluation des paires de positions AIS…',
  offlineCacheBadge: (utc) => `CACHE HORS LIGNE (Dernier direct : ${utc})`,
  cellSummary: (anomalous, paired) => `Écart simultané sur ${anomalous} navires appariés sur ${paired}`,
  listToggle: (count) => `Cellules d’anomalie vérifiées (${count})`,
  windowLabel: 'Fenêtre d’observation',
  sourcesLabel: 'Source',
  navNoticeLabel: 'Avis civil ouvert à la navigation',
  signalLabels: {
    S1_IMPLIED_SOG_JUMP: 'Vitesse implicite hors enveloppe de coque',
    S1_LAND_JUMP: 'Saut de position en route vers l’intérieur des terres',
    S2A_POINT_STACKING: 'Empilement sur un point unique au large',
    S2B_CIRCULAR_RING: 'Cercle de rayon constant',
    S2C_GRID_SNAPPING: 'Quantification sur grille régulière',
    S3_SYNC_VECTOR_DRIFT: 'Dérive vectorielle synchronisée de plusieurs navires',
  },
};

const EXTRA_HEADLINES: Readonly<
  Record<
    Exclude<ActiveUiLocaleCode, 'tr' | 'en' | 'el' | 'fr'>,
    Pick<
      GnssSafetyCopy,
      'sectionTitle' | 'warningBadge' | 'warningHeadline' | 'warningDetail' | 'unknownStatus' | 'normalStatus'
    >
  >
> = {
  es: {
    sectionTitle: 'Seguridad civil de navegación GNSS',
    warningBadge: 'ANOMALÍA MULTIBUQUE VERIFICADA',
    warningHeadline: 'Posible anomalía de posición GNSS — se recomienda verificar con demoras visuales o radar',
    warningDetail:
      'Se midieron saltos de posición simultáneos no físicos en los reportes AIS de varios buques. Verifique la posición con demoras visuales, índices paralelos de radar y veriles.',
    unknownStatus: 'Estado de anomalía GNSS: desconocido (pares AIS insuficientes)',
    normalStatus: 'No se observó anomalía de posición multibuque verificada',
  },
  de: {
    sectionTitle: 'Zivile GNSS-Navigationssicherheit',
    warningBadge: 'BESTÄTIGTE MEHRSCHIFF-ANOMALIE',
    warningHeadline: 'Verdacht auf GNSS-Positionsabweichung — Prüfung per Sicht- oder Radarpeilung empfohlen',
    warningDetail:
      'Gleichzeitige unphysikalische Positionssprünge in AIS-Meldungen mehrerer Schiffe gemessen. Position mit Sichtpeilungen, Radar-Parallelindex und Tiefenlinien abgleichen.',
    unknownStatus: 'GNSS-Anomaliestatus: unbekannt (zu wenige AIS-Paare)',
    normalStatus: 'Keine bestätigte Mehrschiff-Positionsabweichung beobachtet',
  },
  it: {
    sectionTitle: 'Sicurezza civile della navigazione GNSS',
    warningBadge: 'ANOMALIA MULTI-NAVE VERIFICATA',
    warningHeadline: 'Sospetta anomalia di posizione GNSS — si raccomanda verifica con rilevamenti visivi o radar',
    warningDetail:
      'Misurati salti di posizione simultanei non fisici nei rapporti AIS di più navi nell’area. Verificare il punto nave con rilevamenti visivi, indici paralleli radar e batimetriche.',
    unknownStatus: 'Stato anomalia GNSS: sconosciuto (coppie AIS insufficienti)',
    normalStatus: 'Nessuna anomalia di posizione multi-nave verificata',
  },
  pl: {
    sectionTitle: 'Cywilne bezpieczeństwo nawigacji GNSS',
    warningBadge: 'ZWERYFIKOWANA ANOMALIA WIELU STATKÓW',
    warningHeadline: 'Podejrzenie odchylenia pozycji GNSS — zalecana weryfikacja namiarami wzrokowymi lub radarowymi',
    warningDetail:
      'Zmierzono jednoczesne niefizyczne skoki pozycji w raportach AIS wielu statków. Zweryfikuj pozycję namiarami wzrokowymi, indeksami równoległymi radaru i izobatami.',
    unknownStatus: 'Status anomalii GNSS: nieznany (zbyt mało par AIS)',
    normalStatus: 'Nie zaobserwowano zweryfikowanej anomalii pozycji wielu statków',
  },
  nb: {
    sectionTitle: 'Sivil GNSS-navigasjonssikkerhet',
    warningBadge: 'BEKREFTET FLERFARTØYSAVVIK',
    warningHeadline: 'Mistanke om GNSS-posisjonsavvik — kontroller med visuelle peilinger eller radar',
    warningDetail:
      'Samtidige ikke-fysiske posisjonshopp er målt i AIS-rapporter fra flere fartøy i området. Kryssjekk posisjonen med visuelle peilinger, radar parallellindeks og dybdekonturer.',
    unknownStatus: 'GNSS-avviksstatus: ukjent (for få AIS-par)',
    normalStatus: 'Ingen bekreftede flerfartøys posisjonsavvik observert',
  },
  hr: {
    sectionTitle: 'Civilna sigurnost GNSS plovidbe',
    warningBadge: 'POTVRĐENA ANOMALIJA VIŠE BRODOVA',
    warningHeadline: 'Sumnja na odstupanje GNSS pozicije — preporučuje se provjera vizualnim ili radarskim azimutima',
    warningDetail:
      'Izmjereni su istodobni nefizikalni skokovi pozicije u AIS izvješćima više brodova. Provjerite poziciju vizualnim azimutima, paralelnim indeksima radara i izobatama.',
    unknownStatus: 'Status GNSS anomalije: nepoznato (nedovoljno AIS parova)',
    normalStatus: 'Nije zabilježeno potvrđeno odstupanje pozicije više brodova',
  },
  ru: {
    sectionTitle: 'Гражданская безопасность навигации GNSS',
    warningBadge: 'ПОДТВЕРЖДЁННАЯ АНОМАЛИЯ НЕСКОЛЬКИХ СУДОВ',
    warningHeadline: 'Подозрение на смещение позиции GNSS — рекомендуется проверка визуальными пеленгами или РЛС',
    warningDetail:
      'Зафиксированы одновременные нефизические скачки координат в отчётах AIS нескольких судов. Сверьте место судна по визуальным пеленгам, параллельным индексам РЛС и изобатам.',
    unknownStatus: 'Статус аномалии GNSS: неизвестно (недостаточно пар AIS)',
    normalStatus: 'Подтверждённых многосудовых отклонений координат не обнаружено',
  },
  uk: {
    sectionTitle: 'Цивільна безпека навігації GNSS',
    warningBadge: 'ПІДТВЕРДЖЕНА АНОМАЛІЯ КІЛЬКОХ СУДЕН',
    warningHeadline: 'Підозра на зміщення позиції GNSS — рекомендовано перевірку візуальними пеленгами або РЛС',
    warningDetail:
      'Зафіксовано одночасні нефізичні стрибки координат у звітах AIS кількох суден. Перевірте місце судна за візуальними пеленгами, паралельними індексами РЛС та ізобатами.',
    unknownStatus: 'Статус аномалії GNSS: невідомо (недостатньо пар AIS)',
    normalStatus: 'Підтверджених багатосуднових відхилень координат не виявлено',
  },
  zh: {
    sectionTitle: '民用 GNSS 航行安全',
    warningBadge: '已核实多船位置异常',
    warningHeadline: '疑似 GNSS 位置偏差 — 建议使用目视方位或雷达核实船位',
    warningDetail:
      '该海域多艘船舶 AIS 报告同时出现非物理位置跳变。请结合目视方位、雷达平行标线与等深线交叉核实船位。',
    unknownStatus: 'GNSS 异常状态：未知（配对 AIS 报告不足）',
    normalStatus: '未观测到已核实的多船位置异常',
  },
  ar: {
    sectionTitle: 'سلامة الملاحة المدنية عبر GNSS',
    warningBadge: 'انحراف موقع متعدد السفن مُتحقَّق منه',
    warningHeadline: 'اشتباه في انحراف موقع GNSS — يُوصى بالتحقق عبر الاتجاهات البصرية أو الرادار',
    warningDetail:
      'رُصدت قفزات موقع غير فيزيائية متزامنة في تقارير AIS لعدة سفن في هذه المنطقة. تحقّق من الموقع عبر الاتجاهات البصرية وخطوط الفهرسة المتوازية بالرادار وخطوط الأعماق.',
    unknownStatus: 'حالة انحراف GNSS: غير معروف (تقارير AIS المزدوجة غير كافية)',
    normalStatus: 'لم يُرصَد انحراف موقع متعدد السفن مُتحقَّق منه',
  },
};

export const GNSS_SUPPORTED_LOCALES: readonly ActiveUiLocaleCode[] = [
  'tr',
  'en',
  'el',
  'fr',
  'es',
  'de',
  'it',
  'pl',
  'nb',
  'hr',
  'ru',
  'uk',
  'zh',
  'ar',
];

export function getGnssSafetyCopy(localeOverride?: string): GnssSafetyCopy {
  const raw = (localeOverride ?? (getActiveLocale() !== 'en' ? getActiveLocale() : getActiveUiLocale()))
    .toLowerCase()
    .split('-')[0] as ActiveUiLocaleCode;
  if (raw === 'tr') return COPY_TR;
  if (raw === 'el') return COPY_EL;
  if (raw === 'fr') return COPY_FR;
  if (raw in EXTRA_HEADLINES) {
    return {
      ...COPY_EN,
      ...EXTRA_HEADLINES[raw as keyof typeof EXTRA_HEADLINES],
    };
  }
  return COPY_EN;
}

/** Formats an ISO timestamp strictly in UTC (`YYYY-MM-DD HH:MM UTC`). */
export function formatGnssUtc(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function formatGnssWindowUtc(startIso: string | null, endIso: string | null): string {
  if (!startIso && !endIso) return '—';
  if (!startIso) return formatGnssUtc(endIso);
  if (!endIso) return formatGnssUtc(startIso);
  const sMs = Date.parse(startIso);
  const eMs = Date.parse(endIso);
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs)) return `${formatGnssUtc(startIso)} – ${formatGnssUtc(endIso)}`;
  const sStr = new Date(sMs).toISOString();
  const eStr = new Date(eMs).toISOString();
  if (sStr.slice(0, 10) === eStr.slice(0, 10)) {
    return `${sStr.slice(0, 10)} ${sStr.slice(11, 16)}–${eStr.slice(11, 16)} UTC`;
  }
  return `${formatGnssUtc(startIso)} – ${formatGnssUtc(endIso)}`;
}
