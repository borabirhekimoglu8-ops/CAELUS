export interface LocalEmbeddingResult {
  vector: Float32Array;
  modelId: string;
  backend: "deterministic-cpu";
  durationMs: number;
}

export interface SemanticSearchableDoc {
  id: string;
  title: string;
  category?: string;
  sourceOrigin?: string;
  content: string;
}

export interface SemanticRankedHit<T extends SemanticSearchableDoc = SemanticSearchableDoc> {
  doc: T;
  score: number;
  bm25Score: number;
  ngramCosine: number;
  synonymBoost: number;
  matchedConcepts: string[];
  excerpt: string;
}

const EMBED_DIM = 384;
let cachedWorkspaceCount = 0;

/**
 * 4 Dilli (TR / EN / EL / FR) Denizcilik Kavram Eşanlamlılar Sözlüğü.
 * Çapraz dil semantik eşleştirme için her kavram grubunu tekil bir kanonik kavrama bağlar.
 */
export const MARITIME_SYNONYM_LEXICON: ReadonlyArray<{
  concept: string;
  terms: readonly string[];
}> = [
  {
    concept: "MARITIME_DEPTH_UKC",
    terms: [
      "ukc", "karina", "derinlik", "sucekimi", "draft", "draught", "squat", "cokme",
      "sig", "siglik", "shallow", "depth", "clearance", "underkeel", "batimetri", "bathymetry",
      "βαθος", "βυθισμα", "τροπιδα", "profondeur", "tirant", "pilote", "surenfoncement",
    ],
  },
  {
    concept: "MARITIME_BERTH_MOORING",
    terms: [
      "rihtim", "iskele", "palamar", "yanasma", "halat", "mendirek", "berth", "quay",
      "mooring", "pier", "jetties", "jetty", "turnaround", "dock", "allfast", "bollard",
      "θεσης", "θεση", "προβλητα", "πρυμνοδετηση", "ελλιμενισμ", "quai", "amarrage", "poste", "escale",
    ],
  },
  {
    concept: "MARITIME_CUSTOMS_BORDER_VISA",
    terms: [
      "gumruk", "vize", "kapida", "schengen", "sinir", "hudut", "pasaport", "manifesto",
      "emanifest", "biyometrik", "customs", "visa", "border", "passport", "manifest",
      "biometric", "clearance", "immigration", "βιζα", "τελωνειο", "διαβατηριο", "καταλογ",
      "επιβατων", "douane", "frontiere", "passeport", "manifeste", "biometrique",
    ],
  },
  {
    concept: "MARITIME_FUEL_CARBON_ETS",
    terms: [
      "yakit", "bunker", "ikmal", "mgo", "dizel", "kukurt", "karbon", "emisyon", "ets",
      "cii", "bdn", "fuel", "diesel", "sulfur", "sulphur", "carbon", "emissions", "decarbon",
      "καυσιμ", "ανθρακ", "εκπομπ", "θειο", "carburant", "soufre", "carbone", "emissions", "soute",
    ],
  },
  {
    concept: "MARITIME_CLASS_SURVEY_MAINT",
    terms: [
      "klas", "sorvey", "havuz", "havuzlama", "bakim", "onarim", "solas", "hsc", "sujeti",
      "waterjet", "kamewa", "mtu", "dnv", "lloyd", "rina", "veritas", "loydu", "sertifika",
      "class", "survey", "drydock", "maintenance", "overhaul", "certificate", "inspection",
      "κλαση", "επιθεωρηση", "δεξαμενισμ", "συντηρηση", "πιστοποιητικ", "classe", "visite",
      "carenage", "revision", "certificat", "controle",
    ],
  },
  {
    concept: "MARITIME_INSURANCE_PI_HULL",
    terms: [
      "sigorta", "mavikart", "bluecard", "pi", "p&i", "tekne", "makine", "sorumluluk",
      "hasar", "atina", "kulup", "insurance", "liability", "hull", "machinery", "indemnity",
      "athens", "club", "cover", "ασφαλιση", "ευθυνη", "ασφαλιστικ", "assurance", "responsabilite",
      "coque", "cartebleue",
    ],
  },
  {
    concept: "MARITIME_LAYTIME_DEMURRAGE",
    terms: [
      "laytime", "demurrage", "surastarya", "despatch", "dispec", "navlun", "carter",
      "charter", "charterparty", "nor", "sof", "shex", "shinc", "wibon", "wccon", "hire",
      "freight", "olaylar", "επισταλια", "ναυλωση", "surestaries", "staries", "affretement", "fret",
    ],
  },
  {
    concept: "MARITIME_WEATHER_SEA_STATE",
    terms: [
      "hava", "ruzgar", "firtina", "dalga", "meltem", "poyraz", "lodos", "yildiz", "karayel",
      "beaufort", "gorus", "sis", "weather", "wind", "wave", "storm", "squall", "swell",
      "gale", "visibility", "fog", "ανεμος", "κυμα", "καιρος", "θυελλα", "μελτεμι", "meteo",
      "vent", "vague", "houle", "tempete", "visibilite",
    ],
  },
  {
    concept: "MARITIME_SANCTIONS_AIS_SECURITY",
    terms: [
      "yaptirim", "golge", "ais", "spoofing", "sahte", "ofac", "uyum", "denetim", "nmea",
      "sanctions", "darkfleet", "shadow", "compliance", "audit", "tamper", "gnss", "gps",
      "κυρωσεις", "συμμορφωση", "ελεγχος", "sanctions", "conformite", "fantome", "usurpation",
    ],
  },
  {
    concept: "MARITIME_FINANCE_REVENUE_COST",
    terms: [
      "bilet", "fiyat", "tarife", "basabas", "kar", "gelir", "maliyet", "harc", "ucret",
      "ebitda", "nakit", "marj", "doluluk", "fare", "ticket", "tariff", "breakeven", "profit",
      "revenue", "cost", "fee", "dues", "margin", "budget", "loadfactor", "εισιτηριο", "τιμη",
      "κερδος", "εσοδα", "κοστος", "τελος", "billet", "tarif", "rentabilite", "marge", "revenu",
      "frais", "redevance",
    ],
  },
  {
    concept: "MARITIME_VESSEL_FLEET",
    terms: [
      "gemi", "filo", "katamaran", "feribot", "ropax", "tekne", "imo", "loa", "hizli",
      "vessel", "ship", "fleet", "catamaran", "ferry", "boat", "craft", "passenger", "pax",
      "πλοιο", "ταχυπλοο", "σκαφος", "στολος", "navire", "flotte", "passagers", "bateau",
    ],
  },
  {
    concept: "MARITIME_ROUTE_CORRIDOR_STRAIT",
    terms: [
      "rota", "hat", "koridor", "sefer", "liman", "bogaz", "gecis", "kanal", "mesafe", "hiz",
      "route", "corridor", "passage", "voyage", "port", "strait", "chokepoint", "channel",
      "distance", "speed", "knot", "γραμμη", "δρομολογιο", "λιμανι", "λιμενας", "στενο",
      "ταχυτητα", "itineraire", "liaison", "traversee", "detroit", "vitesse", "noeuds",
    ],
  },
  {
    concept: "MARITIME_SAFETY_EMERGENCY",
    terms: [
      "emniyet", "guvenlik", "talim", "tahliye", "mes", "yangin", "cansali", "colreg", "cpa",
      "safety", "drill", "evacuation", "liferaft", "fire", "collision", "emergency", "ism",
      "ασφαλεια", "εκκενωση", "πυρκαγια", "securite", "evacuation", "sauvetage", "incendie",
    ],
  },
  {
    concept: "MARITIME_VAULT_CONTRACT_SYNC",
    terms: [
      "kasa", "belge", "sozlesme", "imza", "kanit", "senkron", "karar", "hafiza", "acente",
      "vault", "document", "contract", "agreement", "signature", "proof", "sync", "decision",
      "agency", "agent", "εγγραφο", "συμβαση", "υπογραφη", "αποφαση", "πρακτορας", "coffre",
      "contrat", "preuve", "decision", "agence",
    ],
  },
];

const TERM_TO_CONCEPTS = new Map<string, string[]>();
for (const group of MARITIME_SYNONYM_LEXICON) {
  for (const rawTerm of group.terms) {
    const norm = normalizeFold(rawTerm);
    const list = TERM_TO_CONCEPTS.get(norm) ?? [];
    if (!list.includes(group.concept)) {
      list.push(group.concept);
    }
    TERM_TO_CONCEPTS.set(norm, list);
  }
}

export function normalizeFold(text: string): string {
  return text
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/İ/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ς/g, "σ");
}

export function tokenizeMaritimeText(text: string): string[] {
  return normalizeFold(text)
    .replace(/[^\p{L}\p{N}\s-]+/gu, " ")
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

/**
 * Verilen token dizisini 4 dilli (TR/EN/EL/FR) denizcilik eşanlamlı kavramlarına genişletir.
 */
export function expandMaritimeSynonyms(tokens: string[]): {
  canonicalConcepts: string[];
  expandedTerms: string[];
} {
  const concepts = new Set<string>();
  const expanded = new Set<string>(tokens);

  for (const token of tokens) {
    const direct = TERM_TO_CONCEPTS.get(token);
    if (direct) {
      for (const c of direct) concepts.add(c);
    } else if (token.length >= 4) {
      // Kök/ek uyumu (örn. "limanlar" -> "liman", "ελλιμενισμου" -> "ελλιμενισμ")
      for (const [lexTerm, cList] of TERM_TO_CONCEPTS.entries()) {
        if (lexTerm.length >= 4 && (token.startsWith(lexTerm) || lexTerm.startsWith(token))) {
          for (const c of cList) concepts.add(c);
        }
      }
    }
  }

  for (const group of MARITIME_SYNONYM_LEXICON) {
    if (concepts.has(group.concept)) {
      for (const t of group.terms) {
        expanded.add(normalizeFold(t));
      }
    }
  }

  return {
    canonicalConcepts: Array.from(concepts),
    expandedTerms: Array.from(expanded),
  };
}

function hashFeatureIntoVec(vec: Float32Array, feature: string, weight: number): void {
  let h = 2166136261;
  for (let i = 0; i < feature.length; i++) {
    h ^= feature.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = (h >>> 0) % EMBED_DIM;
  const sign = ((h >>> 31) & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

function buildHybridSemanticVectorSync(text: string): Float32Array {
  const vec = new Float32Array(EMBED_DIM);
  const folded = normalizeFold(text).trim();
  if (!folded) return vec;

  // 1) Karakter 3-gram ve 4-gram gömmeleri (eklemeli TR / EL / FR çekim dayanıklılığı)
  const padded = ` ${folded} `;
  for (let i = 0; i <= padded.length - 3; i++) {
    hashFeatureIntoVec(vec, `g3:${padded.slice(i, i + 3)}`, 0.7);
  }
  for (let i = 0; i <= padded.length - 4; i++) {
    hashFeatureIntoVec(vec, `g4:${padded.slice(i, i + 4)}`, 0.9);
  }

  // 2) Sözcük tokenları + 4 dilli denizcilik kavram eşanlamlıları
  const tokens = tokenizeMaritimeText(folded);
  for (const tok of tokens) {
    hashFeatureIntoVec(vec, `w:${tok}`, 2.1);
  }
  const { canonicalConcepts } = expandMaritimeSynonyms(tokens);
  for (const concept of canonicalConcepts) {
    hashFeatureIntoVec(vec, `c:${concept}`, 3.4);
  }

  let normSq = 0;
  for (let i = 0; i < EMBED_DIM; i++) {
    normSq += vec[i] * vec[i];
  }
  const invNorm = normSq > 0 ? 1 / Math.sqrt(normSq) : 0;
  if (invNorm > 0) {
    for (let i = 0; i < EMBED_DIM; i++) {
      vec[i] *= invNorm;
    }
  }
  return vec;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return b.startsWith(a) || a.startsWith(b);
  if (b.includes(a) || a.includes(b)) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

/**
 * Hibrit Çevrimdışı Semantik Arama ve Sıralama Motoru:
 *   BM25 (alan ağırlıklı + 1-edit bulanık eşleşme)
 *   + Karakter 3/4-gram kosinüs benzerliği
 *   + 4 Dilli (TR / EN / EL / FR) Denizcilik Kavram Eşanlamlıları
 */
export function rankSemanticDocumentsOffline<T extends SemanticSearchableDoc>(
  docs: T[],
  query: string,
  limit = 6
): Array<SemanticRankedHit<T>> {
  const qTokens = tokenizeMaritimeText(query);
  if (docs.length === 0 || qTokens.length === 0) {
    return [];
  }

  const queryExpansion = expandMaritimeSynonyms(qTokens);
  const queryVec = buildHybridSemanticVectorSync(query);

  const prepared = docs.map((doc) => {
    const titleTokens = tokenizeMaritimeText(doc.title);
    const catTokens = tokenizeMaritimeText(doc.category || "");
    const bodyTokens = tokenizeMaritimeText(doc.content);
    const allTokens = [...titleTokens, ...catTokens, ...bodyTokens];
    const docConcepts = new Set(expandMaritimeSynonyms(allTokens).canonicalConcepts);
    const docVec = buildHybridSemanticVectorSync(
      `${doc.title} ${doc.category || ""} ${doc.content.slice(0, 1400)}`
    );
    return {
      doc,
      titleTokens,
      catTokens,
      bodyTokens,
      docConcepts,
      docVec,
      totalLen: Math.max(1, titleTokens.length * 2 + catTokens.length + bodyTokens.length),
    };
  });

  const avgLen = prepared.reduce((acc, d) => acc + d.totalLen, 0) / Math.max(1, prepared.length);
  const k1 = 1.2;
  const b = 0.75;

  const hits: Array<SemanticRankedHit<T>> = [];

  for (const item of prepared) {
    let bm25Score = 0;

    for (const qt of qTokens) {
      let tfWeighted = 0;
      for (const tt of item.titleTokens) {
        if (tt === qt) tfWeighted += 3.2;
        else if (withinOneEdit(qt, tt)) tfWeighted += 1.8;
      }
      for (const ct of item.catTokens) {
        if (ct === qt) tfWeighted += 2.0;
        else if (withinOneEdit(qt, ct)) tfWeighted += 1.1;
      }
      for (const bt of item.bodyTokens) {
        if (bt === qt) tfWeighted += 1.0;
        else if (withinOneEdit(qt, bt)) tfWeighted += 0.55;
      }

      if (tfWeighted > 0) {
        const df = prepared.filter(
          (d) =>
            d.titleTokens.some((t) => withinOneEdit(qt, t)) ||
            d.catTokens.some((t) => withinOneEdit(qt, t)) ||
            d.bodyTokens.some((t) => withinOneEdit(qt, t))
        ).length;
        const idf = Math.log(1 + (prepared.length - df + 0.5) / (df + 0.5));
        const termBm25 =
          idf *
          ((tfWeighted * (k1 + 1)) /
            (tfWeighted + k1 * (1 - b + b * (item.totalLen / avgLen))));
        bm25Score += Math.max(0.15, termBm25);
      }
    }

    const matchedConcepts = queryExpansion.canonicalConcepts.filter((c) => item.docConcepts.has(c));
    const synonymBoost =
      queryExpansion.canonicalConcepts.length > 0
        ? (matchedConcepts.length / queryExpansion.canonicalConcepts.length) * 1.45
        : 0;

    const rawCosine = Math.max(0, cosineSimilarity(queryVec, item.docVec));
    const ngramCosine = Number(rawCosine.toFixed(4));

    // Yalnızca gerçek anlam veya metin eşleşmesi olan belgeleri döndür
    const hasMeaningfulSignal = bm25Score > 0 || matchedConcepts.length > 0 || ngramCosine >= 0.24;
    if (!hasMeaningfulSignal) continue;

    const totalScore = bm25Score + synonymBoost + ngramCosine * 1.35;
    const snippet =
      item.doc.content.length > 210 ? `${item.doc.content.slice(0, 210)}...` : item.doc.content;

    hits.push({
      doc: item.doc,
      score: Number(totalScore.toFixed(3)),
      bm25Score: Number(bm25Score.toFixed(3)),
      ngramCosine,
      synonymBoost: Number(synonymBoost.toFixed(3)),
      matchedConcepts,
      excerpt: snippet,
    });
  }

  hits.sort((a, bHit) => bHit.score - a.score);
  return hits.slice(0, limit);
}

/**
 * Zero-dependency deterministic local 384D hybrid maritime semantic vectorizer
 * (BM25 + char 3/4-gram + 4-language TR/EN/EL/FR maritime concept synonyms).
 */
export async function embedLocalOffline(
  text: string,
  localModelId = "caelus-hybrid-maritime-semantic-384"
): Promise<LocalEmbeddingResult> {
  const start = typeof performance !== "undefined" ? performance.now() : 0;
  const vec = buildHybridSemanticVectorSync(text);
  cachedWorkspaceCount += 1;
  const end = typeof performance !== "undefined" ? performance.now() : start;
  return {
    vector: vec,
    modelId: localModelId,
    backend: "deterministic-cpu",
    durationMs: Math.max(0, Math.round(end - start)),
  };
}

export function evictLocalAiImmediately(): void {
  cachedWorkspaceCount = 0;
}

export function getLocalVectorizerInvocationCount(): number {
  return cachedWorkspaceCount;
}
