/**
 * İsteğe bağlı cihaz modeli (yalnız masaüstü uygulamasında).
 *
 * Model ve onu çalıştıran program kurulum paketinde yoktur. Kullanıcı boyutu ve bellek
 * ihtiyacını gördükten sonra indirirse Rust tarafı (`apps/desktop/src-tauri/src/local_model.rs`)
 * iki dosyayı sabit adreslerden indirip SHA-256 ile doğrular. Bu modül o yerel uçları tek veri
 * erişim katmanı üzerinden (`src/platform/dataAccess.ts`) çağırır; web sürümünde hiçbir şey yapmaz.
 *
 * Cihaz modeli canlı veriye erişmez. Yanıtı her zaman "cihazda" kipindedir ve bunu açıkça söyler.
 */
import type { AnswerMode, OfflineLocale } from './offlineCore';
import {
  getActiveIntlLocale,
  pickLocaleText,
  resolveCoreReplyLocale,
  type ActiveLocaleCode,
  type ActiveUiLocaleCode,
} from '../i18n/activeLocale';
import { isExtraLocale, type ExtraLocale } from '../i18n/extraLocales';

export const LOCAL_MODEL_STATUS_PATH = '/api/v1/desktop/local-model' as const;
export const LOCAL_MODEL_DOWNLOAD_PATH = '/api/v1/desktop/local-model/download' as const;
export const LOCAL_MODEL_CANCEL_PATH = '/api/v1/desktop/local-model/cancel' as const;
export const LOCAL_MODEL_REMOVE_PATH = '/api/v1/desktop/local-model/remove' as const;
export const LOCAL_MODEL_ASK_PATH = '/api/v1/desktop/local-model/ask' as const;

export type DownloadPhase = 'idle' | 'downloading' | 'verifying' | 'done' | 'error' | 'cancelled';

export interface LocalModelStatus {
  ok: boolean;
  ready: boolean;
  model: {
    id: string;
    name: string;
    publisher: string;
    license: string;
    license_url: string;
    source_page: string;
    sha256: string;
    approx_bytes: number;
    ram_estimate_bytes: number;
    installed: boolean;
  };
  runtime: {
    name: string;
    engine: string;
    version: string;
    published_for_platform: boolean;
    bytes: number | null;
    installed: boolean;
  };
  device: {
    target: string;
    cpu_supported: boolean;
    cpu_requirement: string;
    ram_total_bytes: number | null;
    ram_available_bytes: number | null;
  };
  download: {
    state: DownloadPhase;
    part: 'runtime' | 'model' | null;
    received_bytes: number;
    total_bytes: number | null;
    error: string | null;
  };
}

export interface LocalModelAnswer {
  ok: true;
  text: string;
  model: string;
  model_license: string;
  generated_tokens: number | null;
  generate_ms: number | null;
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

const defaultFetch: Fetcher = (input, init) => fetch(input, init);

async function readJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getLocalModelStatus(fetcher: Fetcher = defaultFetch): Promise<LocalModelStatus | null> {
  try {
    const res = await fetcher(LOCAL_MODEL_STATUS_PATH);
    if (!res.ok) return null;
    const body = await readJson<LocalModelStatus>(res);
    return body && typeof body.ready === 'boolean' ? body : null;
  } catch {
    return null;
  }
}

async function post(path: string, body: unknown, fetcher: Fetcher): Promise<{ status: number; body: unknown }> {
  const res = await fetcher(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: await readJson<unknown>(res) };
}

/** İndirmeyi başlatır. Kullanıcı boyutu ve bellek ihtiyacını gördükten sonra çağrılmalı. */
export function startLocalModelDownload(fetcher: Fetcher = defaultFetch) {
  return post(LOCAL_MODEL_DOWNLOAD_PATH, { confirm: true }, fetcher);
}

export function cancelLocalModelDownload(fetcher: Fetcher = defaultFetch) {
  return post(LOCAL_MODEL_CANCEL_PATH, {}, fetcher);
}

export function removeLocalModel(fetcher: Fetcher = defaultFetch) {
  return post(LOCAL_MODEL_REMOVE_PATH, {}, fetcher);
}

/** Cihaz modeline sorar. Model hazır değilse ya da yanıt veremezse `null`. */
export async function askLocalModel(
  question: string,
  system: string,
  fetcher: Fetcher = defaultFetch
): Promise<LocalModelAnswer | null> {
  try {
    const { status, body } = await post(LOCAL_MODEL_ASK_PATH, { question, system, max_tokens: 384 }, fetcher);
    const answer = body as Partial<LocalModelAnswer> | null;
    if (status !== 200 || !answer || answer.ok !== true || typeof answer.text !== 'string') return null;
    if (answer.text.trim() === '') return null;
    return answer as LocalModelAnswer;
  } catch {
    return null;
  }
}

const EXTRA_LANGUAGE_NAMES: Record<ExtraLocale, string> = {
  es: 'Spanish',
  de: 'German',
  it: 'Italian',
  pl: 'Polish',
  nb: 'Norwegian Bokmål',
  hr: 'Croatian',
  ru: 'Russian',
  uk: 'Ukrainian',
  zh: 'Simplified Chinese',
  ar: 'Arabic',
};

const LOCAL_MODEL_NOTE_EXTRA: Record<ExtraLocale, (modelName: string) => string> = {
  es: (m) => `Sin red o se agotaron las preguntas de hoy; respondió ${m} en este dispositivo. Sin datos en directo ni verificación de fuentes.`,
  de: (m) => `Kein Netz oder das Tageskontingent ist aufgebraucht; ${m} auf diesem Gerät hat geantwortet. Keine Live-Daten oder Quellenprüfung.`,
  it: (m) => `Nessuna rete o domande di oggi esaurite; ha risposto ${m} su questo dispositivo. Nessun dato in diretta o verifica delle fonti.`,
  pl: (m) => `Brak sieci lub wyczerpano dzisiejszy limit pytań; odpowiedział model ${m} na tym urządzeniu. Brak bieżących danych i weryfikacji źródeł.`,
  nb: (m) => `Intet nettverk eller dagens spørsmål er brukt opp; ${m} på denne enheten svarte. Ingen sanntidsdata eller kildesjekk.`,
  hr: (m) => `Nema mreže ili je današnji limit pitanja iscrpljen; odgovorio je ${m} na ovom uređaju. Nema živih podataka ni provjere izvora.`,
  ru: (m) => `Нет сети или исчерпан дневной лимит вопросов; ответила модель ${m} на этом устройстве. Без живых данных и проверки источников.`,
  uk: (m) => `Немає мережі або вичерпано денний ліміт запитань; відповіла модель ${m} на цьому пристрої. Без живих даних і перевірки джерел.`,
  zh: (m) => `无网络或今日提问额度已用完；本机上的 ${m} 已作答。无实时数据或来源核查。`,
  ar: (m) => `لا يوجد اتصال أو نفدت أسئلة اليوم؛ أجاب ${m} على هذا الجهاز. لا توجد بيانات مباشرة أو تحقق من المصادر.`,
};

function resolveLocalModelLocale(locale: OfflineLocale): ActiveUiLocaleCode {
  return isExtraLocale(locale) ? locale : resolveCoreReplyLocale(locale as ActiveLocaleCode);
}

/** Cihaz modeline verilen sistem metni: kim olduğu, neyi bilmediği, ekrandaki bağlam. */
export function localModelSystemPrompt(locale: OfflineLocale, contextSnapshotTr: string): string {
  const loc = resolveLocalModelLocale(locale);
  const intro = isExtraLocale(loc)
    ? `You are CAELUS Core’s small on-device model. You have no internet and no live ship, port, weather or regulation data. Never invent a figure, date, port detail or rule; if you do not know, say so and suggest asking CAELUS Core once the network is back. Be short and clear. Answer in ${EXTRA_LANGUAGE_NAMES[loc]}.`
    : pickLocaleText(
        {
          tr: 'Sen CAELUS Çekirdek’in cihazda çalışan küçük modelisin. İnternete, canlı gemi, liman, hava ya da mevzuat verisine erişimin yok. Bilmediğin bir sayıyı, tarihi, liman bilgisini ya da kuralı uydurma; bilmiyorsan bilmediğini söyle ve ağ gelince CAELUS Çekirdek’e sormayı öner. Kısa ve açık yaz. Türkçe yanıt ver.',
          en: 'You are CAELUS Core’s small on-device model. You have no internet and no live ship, port, weather or regulation data. Never invent a figure, date, port detail or rule; if you do not know, say so and suggest asking CAELUS Core once the network is back. Be short and clear. Answer in English.',
          el: 'Είσαι το μικρό μοντέλο του CAELUS Core που τρέχει στη συσκευή. Δεν έχεις internet ούτε ζωντανά δεδομένα για πλοία, λιμάνια, καιρό ή κανονισμούς. Μην επινοείς αριθμούς, ημερομηνίες, στοιχεία λιμανιών ή κανόνες· αν δεν ξέρεις, πες το. Απάντησε σύντομα στα ελληνικά.',
          fr: 'Tu es le petit modèle de CAELUS Core qui tourne sur l’appareil. Tu n’as ni internet ni données en direct sur les navires, ports, météo ou réglementation. N’invente aucun chiffre, date, information portuaire ou règle ; si tu ne sais pas, dis-le. Réponds brièvement en français.',
        },
        loc
      );
  const context = contextSnapshotTr.trim().slice(0, 4000);
  return context ? `${intro}\n\nEkrandaki bağlam (CAELUS):\n${context}` : intro;
}

/** Yanıtın altına eklenen not: hangi model, canlı veri yok. */
export function localModelNote(modelName: string, locale: OfflineLocale): string {
  const loc = resolveLocalModelLocale(locale);
  if (isExtraLocale(loc)) {
    return LOCAL_MODEL_NOTE_EXTRA[loc](modelName);
  }
  return pickLocaleText(
    {
      tr: `Ağ yok ya da günlük soru hakkı doldu; bu yanıtı cihazdaki ${modelName} verdi. Canlı veri ve kaynak denetimi yok.`,
      en: `No network or today’s questions are used up; ${modelName} on this device answered. No live data or source check.`,
      el: `Χωρίς δίκτυο ή εξαντλήθηκαν οι σημερινές ερωτήσεις· απάντησε το ${modelName} στη συσκευή. Χωρίς ζωντανά δεδομένα ή έλεγχο πηγών.`,
      fr: `Pas de réseau ou questions du jour épuisées ; ${modelName} sur l’appareil a répondu. Sans données en direct ni vérification des sources.`,
    },
    loc
  );
}

export interface LocalModelReply {
  answerText: string;
  citations: string[];
  answerMode: AnswerMode;
}

/** Cihaz modeli hazırsa soruyu ona sorar; değilse `null` (çağıran başka yola düşer). */
export async function answerWithLocalModel(
  query: string,
  locale: OfflineLocale,
  contextSnapshotTr: string,
  fetcher: Fetcher = defaultFetch
): Promise<LocalModelReply | null> {
  const status = await getLocalModelStatus(fetcher);
  if (!status?.ready) return null;
  const answer = await askLocalModel(query, localModelSystemPrompt(locale, contextSnapshotTr), fetcher);
  if (!answer) return null;
  return {
    answerText: `${answer.text.trim()}\n\n${localModelNote(answer.model, locale)}`,
    citations: [`${answer.model} (${answer.model_license}, cihazda)`],
    answerMode: 'cihazda',
  };
}

/** Bayt → "2,8 GB" gibi okunur boyut (ondalık GB, yerel ayraç). */
export function formatBytes(bytes: number | null | undefined, locale: OfflineLocale = 'tr'): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  const loc = resolveLocalModelLocale(locale);
  const tag = isExtraLocale(loc)
    ? getActiveIntlLocale(loc)
    : loc === 'tr'
      ? 'tr-TR'
      : loc === 'el'
        ? 'el-GR'
        : loc === 'fr'
          ? 'fr-FR'
          : 'en-GB';
  if (bytes >= 1e9) return `${(bytes / 1e9).toLocaleString(tag, { maximumFractionDigits: 2 })} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toLocaleString(tag, { maximumFractionDigits: 1 })} MB`;
  return `${Math.round(bytes / 1e3).toLocaleString(tag)} KB`;
}

export interface LocalModelCardText {
  title: string;
  intro: string;
  sizeLabel: string;
  ramLabel: string;
  ramEstimateSuffix: string;
  deviceRamLabel: string;
  deviceRamUnknown: string;
  licenseLabel: string;
  cpuUnsupported: (requirement: string) => string;
  notPublished: string;
  downloadButton: string;
  cancelButton: string;
  removeButton: string;
  ready: string;
  partRuntime: string;
  partModel: string;
  verifying: string;
  failed: (error: string) => string;
  cancelled: string;
  notInInstaller: string;
}

export function localModelCardText(locale: OfflineLocale): LocalModelCardText {
  const baseLoc: ActiveLocaleCode = isExtraLocale(locale) ? 'en' : (locale as ActiveLocaleCode);
  return pickLocaleText<LocalModelCardText>(
    {
      tr: {
        title: 'Cihaz modeli (isteğe bağlı)',
        intro:
          'Ağ yokken ya da günlük soru hakkı dolunca CAELUS Çekirdek sorularını bu bilgisayarda çalışan küçük bir modelle yanıtlar. Canlı veriye erişmez.',
        sizeLabel: 'İndirme boyutu',
        ramLabel: 'Gereken bellek',
        ramEstimateSuffix: '(test ortamında ölçüldü)',
        deviceRamLabel: 'Bu cihazın belleği',
        deviceRamUnknown: 'işletim sisteminden okunamadı',
        licenseLabel: 'Lisans',
        cpuUnsupported: (r) => `Bu işlemci cihaz modelini çalıştıramaz (gereken: ${r}).`,
        notPublished:
          'Bu sürüm için cihaz modeli çalışma ortamı henüz yayımlanmadı; indirme şu an açılamıyor.',
        downloadButton: 'Cihaz modelini indir',
        cancelButton: 'İndirmeyi durdur',
        removeButton: 'Cihaz modelini sil',
        ready: 'Cihaz modeli hazır. Ağ yokken ya da günlük hak dolunca yanıtları o verir.',
        partRuntime: 'Çalışma ortamı indiriliyor',
        partModel: 'Model indiriliyor',
        verifying: 'SHA-256 doğrulanıyor',
        failed: (e) => `İndirme tamamlanamadı (${e}). Doğrulanmayan dosya kullanılmaz.`,
        cancelled: 'İndirme durduruldu.',
        notInInstaller: 'Kurulum paketinde yoktur; yalnız sen indirirsen gelir.',
      },
      en: {
        title: 'On-device model (optional)',
        intro:
          'When there is no network or today’s questions are used up, CAELUS Core answers with a small model running on this computer. It has no live data.',
        sizeLabel: 'Download size',
        ramLabel: 'Memory needed',
        ramEstimateSuffix: '(measured in testing)',
        deviceRamLabel: 'This device’s memory',
        deviceRamUnknown: 'not readable from the operating system',
        licenseLabel: 'Licence',
        cpuUnsupported: (r) => `This processor cannot run the on-device model (needs: ${r}).`,
        notPublished: 'The on-device model runtime is not published for this version yet, so it cannot be downloaded now.',
        downloadButton: 'Download on-device model',
        cancelButton: 'Stop download',
        removeButton: 'Remove on-device model',
        ready: 'The on-device model is ready. It answers when there is no network or today’s questions are used up.',
        partRuntime: 'Downloading runtime',
        partModel: 'Downloading model',
        verifying: 'Checking SHA-256',
        failed: (e) => `The download did not finish (${e}). Unverified files are never used.`,
        cancelled: 'Download stopped.',
        notInInstaller: 'Not part of the installer; it only arrives if you download it.',
      },
      el: {
        title: 'Μοντέλο στη συσκευή (προαιρετικό)',
        intro:
          'Χωρίς δίκτυο ή όταν εξαντληθούν οι σημερινές ερωτήσεις, το CAELUS Core απαντά με ένα μικρό μοντέλο σε αυτόν τον υπολογιστή. Δεν έχει ζωντανά δεδομένα.',
        sizeLabel: 'Μέγεθος λήψης',
        ramLabel: 'Απαιτούμενη μνήμη',
        ramEstimateSuffix: '(μετρήθηκε σε δοκιμή)',
        deviceRamLabel: 'Μνήμη συσκευής',
        deviceRamUnknown: 'δεν διαβάζεται από το λειτουργικό',
        licenseLabel: 'Άδεια',
        cpuUnsupported: (r) => `Ο επεξεργαστής δεν μπορεί να τρέξει το μοντέλο (απαιτείται: ${r}).`,
        notPublished: 'Το περιβάλλον εκτέλεσης δεν έχει δημοσιευτεί ακόμη για αυτή την έκδοση.',
        downloadButton: 'Λήψη μοντέλου',
        cancelButton: 'Διακοπή λήψης',
        removeButton: 'Αφαίρεση μοντέλου',
        ready: 'Το μοντέλο στη συσκευή είναι έτοιμο.',
        partRuntime: 'Λήψη περιβάλλοντος εκτέλεσης',
        partModel: 'Λήψη μοντέλου',
        verifying: 'Έλεγχος SHA-256',
        failed: (e) => `Η λήψη δεν ολοκληρώθηκε (${e}). Μη επαληθευμένα αρχεία δεν χρησιμοποιούνται.`,
        cancelled: 'Η λήψη διακόπηκε.',
        notInInstaller: 'Δεν περιλαμβάνεται στο πρόγραμμα εγκατάστασης.',
      },
      fr: {
        title: 'Modèle sur l’appareil (facultatif)',
        intro:
          'Sans réseau ou quand les questions du jour sont épuisées, CAELUS Core répond avec un petit modèle sur cet ordinateur. Il n’a pas de données en direct.',
        sizeLabel: 'Taille du téléchargement',
        ramLabel: 'Mémoire nécessaire',
        ramEstimateSuffix: '(mesuré en test)',
        deviceRamLabel: 'Mémoire de l’appareil',
        deviceRamUnknown: 'non lisible depuis le système',
        licenseLabel: 'Licence',
        cpuUnsupported: (r) => `Ce processeur ne peut pas exécuter le modèle (requis : ${r}).`,
        notPublished: 'L’environnement d’exécution n’est pas encore publié pour cette version.',
        downloadButton: 'Télécharger le modèle',
        cancelButton: 'Arrêter le téléchargement',
        removeButton: 'Supprimer le modèle',
        ready: 'Le modèle sur l’appareil est prêt.',
        partRuntime: 'Téléchargement de l’environnement',
        partModel: 'Téléchargement du modèle',
        verifying: 'Vérification SHA-256',
        failed: (e) => `Le téléchargement n’a pas abouti (${e}). Les fichiers non vérifiés ne sont jamais utilisés.`,
        cancelled: 'Téléchargement arrêté.',
        notInInstaller: 'Absent du programme d’installation ; il n’arrive que si vous le téléchargez.',
      },
    },
    baseLoc
  );
}
