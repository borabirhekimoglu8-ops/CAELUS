import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { SeaCanvas } from './caelus/SeaCanvas';

const SelfDrawingWorkspaceLazy = lazy(() =>
  import('./selfDrawing/SelfDrawingWorkspace').then((m) => ({ default: m.SelfDrawingWorkspace }))
);
import { useSpeech } from './caelus/useSpeech';
import { isKahinQuestion } from '../sea/kahinSea';
import {
  Mic,
  MicOff,
  Send,
  MessageSquare,
  X,
  Volume2,
  Square,
  Radio,
  Cpu,
  CheckCircle2,
  AudioLines,
  Upload,
  Trash2,
} from 'lucide-react';
import {
  SPEECH_LANG_CODES,
  type AssistantLocale,
} from '../voice/whisperOfflineAssistant';
import {
  buildContextSummaryByLocale,
  executeDualBrainCommand,
  probeLocalSlmTranslator,
  type AssistantActionDispatchers,
  type AssistantScreenContext,
  type DualBrainToolCall,
} from '../voice/dualBrainAssistant';
import {
  buildSyntheticVoicePcm16k,
  captureLiveMicrophonePcm16k,
  clearStoredWhisperWasmBundle,
  getActiveVoiceEngineDisplayLabel,
  getStoredWhisperWasmMetadata,
  initOfflineWhisperRuntime,
  installUserWhisperWasmBundle,
  processOfflineVoicePcm16k,
  resolveCurrentVoicePipelineStatus,
} from '../voice/whisperWorkerBridge';
import type { ActiveVoiceEngineId } from '../workers/whisperAudio.worker';
import { useCarbonDaemonStore } from '../modules/carbonDaemonStore';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { QuadCoreEvaluationBundle } from '../core/deterministicQuadEngine';
import type { KnowledgeSourceDocument } from '../notebook/knowledgeNotebook';
import { useI18n, localizeResearchCitationText } from '../i18n';
import {
  dispatchCoreAgents,
  fetchCoreAgents,
  fetchCoreBrainStatus,
  fetchCoreMetrics,
  fetchLiveResearchCitations,
  type CoreAgentInfo,
  type CoreBrainStatus,
  type CoreDispatchRunResult,
  type CoreMetricsTelemetry,
  type CoreSeaMemorySummary,
  type LiveResearchCitation,
} from '../services/liveMaritimeFeeds';
import { answerModeLabel, type AnswerMode } from '../core/offlineCore';

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  citations?: string[];
  sources?: Array<{ label: string; url: string }>;
  grounded?: boolean;
  answerMode?: AnswerMode;
  toolCall?: DualBrainToolCall;
  actionSummaryTr?: string | null;
  viaVoice?: boolean;
  voiceSnrDb?: number;
  voiceRms?: number;
  voiceZcr?: number;
  voiceEngineLabel?: string;
  is90sBriefing?: boolean;
}

interface FloatingVoiceAssistantProps {
  route: ComputedSeaRoute | null;
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle | null;
  checkedSources: KnowledgeSourceDocument[];
  embeddedFullPage?: boolean;
  screenContext?: AssistantScreenContext;
  dispatchers?: AssistantActionDispatchers;
  externalOpenRequest?: number;
  externalContextPrompt?: { nonce: number; prompt: string } | null;
  onOpenKahin?: () => void;
}

const VOICE_COMMAND_PRESETS: Record<AssistantLocale, Array<{ label: string; command: string }>> = {
  tr: [
    { label: 'Sığacık → Samos Rota Aç', command: "Sığacık'tan Samos'a rota aç" },
    { label: 'Hızı 24 kn Yap', command: 'Hızı 24 knot yap' },
    { label: 'Klas Maliyetini Göster', command: 'Klas maliyetini göster' },
    { label: '90 Sn Brifing Oku', command: '90 saniyelik yönetici brifingini oku' },
    { label: 'Seyir Defteri Notu', command: '08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD' },
  ],
  en: [
    { label: 'Open Sigacik → Samos', command: 'Open route from Sigacik to Samos' },
    { label: 'Set Speed 24 kn', command: 'Set speed to 24 knots' },
    { label: 'Show Class Cost', command: 'Show DNV class cost' },
    { label: 'Read 90s Briefing', command: 'Read 90 second executive briefing' },
    { label: 'Log Mooring Entry', command: '08:42 berth 3 mooring fast, wind 22 kt NE' },
  ],
  el: [
    { label: 'Άνοιξε Σάμος – Κουσάντασι', command: 'Άνοιξε γραμμή Κουσάντασι προς Σάμο' },
    { label: 'Ταχύτητα 24 κόμβοι', command: 'Αλλαγή ταχύτητας στους 24 κόμβους' },
    { label: 'Κόστος Κλάσης', command: 'Δείξε κόστος κλάσης' },
    { label: 'Ενημέρωση 90 δευτ.', command: 'Διάβασε επιτελική ενημέρωση 90 δευτερολέπτων' },
  ],
  fr: [
    { label: 'Ouvrir Sigacik → Samos', command: 'Open route from Sigacik to Samos' },
    { label: 'Vitesse 24 nd', command: 'Set speed to 24 knots' },
    { label: 'Coût de classe', command: 'Show DNV class cost' },
    { label: 'Briefing 90 s', command: 'Read 90 second executive briefing' },
  ],
};

const VOICE_UI_TEXT: Record<
  AssistantLocale,
  {
    pillLabel: string;
    title: string;
    enginePrefix: string;
    translatorSlmPrefix: string;
    translatorDeterministic: string;
    welcome: string;
    minimizeAria: string;
    contextLabel: string;
    mute: string;
    voiceCmdLabel: string;
    toolLabel: string;
    sourceLabel: string;
    detCore: string;
    ungrounded: string;
    readAloudTitle: string;
    inputPlaceholder: string;
    sendAria: string;
    loadModelBtn: string;
    removeModelBtn: string;
    modelInstalledPrefix: string;
    modelInvalidNotice: string;
    micUnavailableNotice: string;
    micListeningNotice: string;
  }
> = {
  tr: {
    pillLabel: 'CAELUS Çekirdek',
    title: 'CAELUS Çekirdek · Merkezi Beyin',
    enginePrefix: 'Aktif Motor:',
    translatorSlmPrefix: 'Cihazdaki model',
    translatorDeterministic: 'CAELUS Çekirdek · Deterministik Beyin • 0 Halüsinasyon',
    welcome:
      'CAELUS Çekirdek hazır. Sesli veya yazılı talimatla haritada rota açabilir, hız değiştirebilir, klas maliyeti inceleyebilir, canlı araştırma yapabilir veya 90 saniyelik brifing dinleyebilirsiniz.',
    minimizeAria: 'CAELUS Çekirdek panelini küçült',
    contextLabel: 'Bağlam:',
    mute: 'Sustur',
    voiceCmdLabel: 'Sesli Komut (16 kHz',
    toolLabel: 'Araç:',
    sourceLabel: 'Kaynak:',
    ungrounded: 'Doğrulanmış veri yok, genel bilgi',
    detCore: 'CAELUS Çekirdek',
    readAloudTitle: 'Yanıtı sesli oku',
    inputPlaceholder: 'CAELUS Çekirdek talimatı veya soru yazın (örn. Boğaz trafiği ve SPARK kontrolü)...',
    sendAria: 'Talimatı gönder',
    loadModelBtn: 'Yerel Ses Modeli Yükle',
    removeModelBtn: 'Modeli Kaldır',
    modelInstalledPrefix: 'Yüklü Model:',
    modelInvalidNotice: 'Geçersiz ses motoru ikili dosyası. Lütfen geçerli bir ikili ses modülü seçin.',
    micUnavailableNotice:
      'Tarayıcı mikrofonu veya konuşma tanıma bu ortamda kapalı; komutu doğrudan metin kutusuna yazabilir veya yerel istasyonu bağlayabilirsiniz.',
    micListeningNotice: '16 kHz canlı ses örneği alınıyor...',
  },
  en: {
    pillLabel: 'CAELUS Core',
    title: 'CAELUS Core · Central Brain',
    enginePrefix: 'Active Engine:',
    translatorSlmPrefix: 'On-device model',
    translatorDeterministic: 'CAELUS Core · Deterministic Brain • 0 Hallucinations',
    welcome:
      'CAELUS Core is ready. Ask by voice or text in TR, EN, EL or FR to open routes, change speed, check class costs, follow live AIS or research regulations.',
    minimizeAria: 'Minimize CAELUS Core panel',
    contextLabel: 'Context:',
    mute: 'Mute',
    voiceCmdLabel: 'Voice Command (16 kHz',
    toolLabel: 'Tool:',
    sourceLabel: 'Source:',
    ungrounded: 'No verified data, general knowledge',
    detCore: 'CAELUS Core',
    readAloudTitle: 'Read response aloud',
    inputPlaceholder: 'Enter CAELUS Core instruction or query (e.g. Set speed to 24 knots)...',
    sendAria: 'Send query',
    loadModelBtn: 'Load Local Voice Model',
    removeModelBtn: 'Remove Model',
    modelInstalledPrefix: 'Loaded Model:',
    modelInvalidNotice: 'Invalid local voice binary header. Please choose a valid local voice module.',
    micUnavailableNotice:
      'Browser microphone or speech recognition is unavailable here; type your command directly or connect the local station.',
    micListeningNotice: 'Capturing 16 kHz live audio...',
  },
  el: {
    pillLabel: 'Πυρήνας CAELUS',
    title: 'Πυρήνας CAELUS · Κεντρική Ενορχήστρωση',
    enginePrefix: 'Ενεργή Μηχανή:',
    translatorSlmPrefix: 'Μοντέλο στη συσκευή',
    translatorDeterministic: 'Πυρήνας CAELUS · Ντετερμινιστική Μηχανή • 0 παραισθήσεις',
    welcome:
      'Ο Πυρήνας CAELUS είναι έτοιμος. Χρησιμοποιήστε TR, EN, EL ή FR για δρομολόγια, ταχύτητα, κόστος κλάσης, ζωντανό AIS ή έρευνα κανονισμών.',
    minimizeAria: 'Ελαχιστοποίηση Πυρήνα CAELUS',
    contextLabel: 'Πλαίσιο:',
    mute: 'Σίγαση',
    voiceCmdLabel: 'Φωνητική εντολή (16 kHz',
    toolLabel: 'Εργαλείο:',
    sourceLabel: 'Πηγή:',
    ungrounded: 'Χωρίς επαληθευμένα δεδομένα',
    detCore: 'Πυρήνας CAELUS',
    readAloudTitle: 'Ανάγνωση απάντησης',
    inputPlaceholder: 'Γράψτε εντολή για τον Πυρήνα CAELUS...',
    sendAria: 'Αποστολή ερωτήματος',
    loadModelBtn: 'Φόρτωση Τοπικού Μοντέλου',
    removeModelBtn: 'Αφαίρεση Μοντέλου',
    modelInstalledPrefix: 'Μοντέλο:',
    modelInvalidNotice: 'Μη έγκυρο δυαδικό αρχείο φωνής.',
    micUnavailableNotice:
      'Η αναγνώριση ομιλίας δεν είναι διαθέσιμη σε αυτό το πρόγραμμα περιήγησης. Πληκτρολογήστε την εντολή ή συνδέστε τον τοπικό σταθμό.',
    micListeningNotice: 'Λήψη ζωντανού ήχου 16 kHz...',
  },
  fr: {
    pillLabel: 'Noyau CAELUS',
    title: 'Noyau CAELUS · Orchestrateur',
    enginePrefix: 'Moteur actif :',
    translatorSlmPrefix: "Modèle sur l'appareil",
    translatorDeterministic: 'Noyau CAELUS · Cerveau Déterministe • 0 hallucination',
    welcome:
      'Noyau CAELUS prêt. Interrogez-le en TR, EN, EL ou FR sur les routes, la vitesse, les coûts de classe, l’AIS en direct et la veille maritime.',
    minimizeAria: 'Réduire le Noyau CAELUS',
    contextLabel: 'Contexte :',
    mute: 'Couper le son',
    voiceCmdLabel: 'Commande vocale (16 kHz',
    toolLabel: 'Outil :',
    sourceLabel: 'Source :',
    ungrounded: 'Aucune donnée vérifiée',
    detCore: 'Noyau CAELUS',
    readAloudTitle: 'Lire la réponse à voix haute',
    inputPlaceholder: 'Saisissez une instruction pour le Noyau CAELUS...',
    sendAria: 'Envoyer la question',
    loadModelBtn: 'Charger modèle vocal local',
    removeModelBtn: 'Retirer modèle',
    modelInstalledPrefix: 'Modèle chargé :',
    modelInvalidNotice: 'En-tête binaire vocal invalide.',
    micUnavailableNotice:
      'Reconnaissance vocale ou micro indisponible ici ; saisissez votre commande au clavier ou connectez la station locale.',
    micListeningNotice: 'Capture audio 16 kHz en cours...',
  },
};

export const FloatingVoiceAssistant: React.FC<FloatingVoiceAssistantProps> = ({
  route,
  vessel,
  evalBundle,
  checkedSources,
  embeddedFullPage = false,
  screenContext,
  dispatchers,
  externalOpenRequest = 0,
  externalContextPrompt = null,
  onOpenKahin,
}) => {
  const { locale, speechLang, setLocale } = useI18n();
  const daemonState = useCarbonDaemonStore();
  const [open, setOpen] = useState(embeddedFullPage);
  const lang: AssistantLocale = locale;
  const setLang = (next: AssistantLocale) => setLocale(next);
  const ui = VOICE_UI_TEXT[lang];
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  /** What CAELUS says aloud, by the same sea and voice as on the home screen. */
  const [spoken, setSpoken] = useState('');
  const activeSpeechLang = speechLang || SPEECH_LANG_CODES[lang] || 'en-US';
  const voice = useSpeech(spoken, activeSpeechLang, true);
  const say = (text: string) => {
    if (text === spoken) voice.again();
    else setSpoken(text);
    setSpeaking(true);
  };
  const [input, setInput] = useState('');
  const [activeEngine, setActiveEngine] = useState<ActiveVoiceEngineId>(
    () => resolveCurrentVoicePipelineStatus().activeEngine
  );
  const [installedModelName, setInstalledModelName] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [lastPcmTelemetry, setLastPcmTelemetry] = useState<{
    rms: number;
    zcr: number;
    snrDb: number;
  } | null>(null);
  const [translatorLabel, setTranslatorLabel] = useState<string>(ui.translatorDeterministic);
  const [brainStatus, setBrainStatus] = useState<CoreBrainStatus | null>(null);
  const [coreMetrics, setCoreMetrics] = useState<CoreMetricsTelemetry | null>(null);
  const [coreAgents, setCoreAgents] = useState<CoreAgentInfo[]>([]);
  // Prompt 19: null until the agent registry answers; the panel shows only agents that really ran.
  const [coreAgentsLoaded, setCoreAgentsLoaded] = useState<boolean | null>(null);
  const [seaMemory, setSeaMemory] = useState<CoreSeaMemorySummary | null>(null);
  const [lastDispatchRun, setLastDispatchRun] = useState<CoreDispatchRunResult | null>(null);
  const [researchCitations, setResearchCitations] = useState<LiveResearchCitation[]>([]);
  // Prompt 19: the live Core reply while it is being written (tool status line, then the text word by word).
  const [liveDraft, setLiveDraft] = useState<{ status: string | null; text: string } | null>(null);
  const [showOrchestratorDrawer, setShowOrchestratorDrawer] = useState<boolean>(embeddedFullPage);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const refreshCoreOrchestrator = async () => {
    const [b, m, a] = await Promise.all([
      fetchCoreBrainStatus(),
      fetchCoreMetrics(),
      fetchCoreAgents(),
    ]);
    if (b) setBrainStatus(b);
    if (m) setCoreMetrics(m);
    if (a?.agents) setCoreAgents(a.agents);
    setCoreAgentsLoaded(Boolean(a?.agents));
    if (a?.sea_memory) setSeaMemory(a.sea_memory);
  };

  useEffect(() => {
    if (!open && !embeddedFullPage) return;
    void refreshCoreOrchestrator();
  }, [open, embeddedFullPage, daemonState.connected]);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      role: 'assistant',
      text: VOICE_UI_TEXT[locale].welcome,
    },
  ]);

  useEffect(() => {
    setTurns((prev) => {
      if (prev.length === 1 && prev[0].role === 'assistant') {
        const isKnownWelcome = Object.values(VOICE_UI_TEXT).some((v) => v.welcome === prev[0].text);
        if (isKnownWelcome) {
          return [{ role: 'assistant', text: VOICE_UI_TEXT[locale].welcome }];
        }
      }
      return prev;
    });
  }, [locale]);

  useEffect(() => {
    if (externalOpenRequest > 0) {
      setOpen(true);
    }
  }, [externalOpenRequest]);

  useEffect(() => {
    if (!externalContextPrompt || externalContextPrompt.nonce <= 0) return;
    setOpen(true);
    setInput(externalContextPrompt.prompt);
    window.setTimeout(() => inputRef.current?.focus(), 60);
  }, [externalContextPrompt]);

  useEffect(() => {
    let active = true;
    initOfflineWhisperRuntime(lang).then((res) => {
      if (!active) return;
      if (res.activeEngine) {
        setActiveEngine(res.activeEngine);
      }
      if (res.wasmModelName) {
        setInstalledModelName(res.wasmModelName);
      }
    });
    getStoredWhisperWasmMetadata().then((meta) => {
      if (active && meta) {
        setInstalledModelName(meta.modelName);
      }
    });
    probeLocalSlmTranslator().then((probe) => {
      if (!active) return;
      if (probe.engine === 'ollama' || probe.engine === 'llamacpp') {
        setTranslatorLabel(
          probe.modelName ? `${VOICE_UI_TEXT[lang].translatorSlmPrefix}: ${probe.modelName}` : VOICE_UI_TEXT[lang].translatorSlmPrefix
        );
      } else {
        setTranslatorLabel(VOICE_UI_TEXT[lang].translatorDeterministic);
      }
    });
    return () => {
      active = false;
    };
  }, [lang, daemonState.connected]);

  const activeEngineLabel = getActiveVoiceEngineDisplayLabel(activeEngine, lang);

  const resolvedContext: AssistantScreenContext = screenContext ?? {
    screen: route ? 'passage' : 'home',
    homeTab: 'assistant',
    activeDrawer: null,
    viewMode: 'map3d',
    route,
    vessel,
    evalBundle,
    commercial: null,
    maintenance: null,
    selectedClassId: vessel?.classificationSociety ?? 'TURK_LOYDU',
    maintenanceScenario: 'baseline',
    checkedSources,
    speedOverrideKnots: null,
    offlineMode: false,
    watchlistAlertCount: 0,
  };

  const contextBanner = buildContextSummaryByLocale(resolvedContext, lang);

  const submitQuery = async (
    rawText: string,
    opts?: {
      viaVoice?: boolean;
      autoSpeak?: boolean;
      pcmSamples?: Float32Array;
      webSpeechTranscript?: string;
    }
  ) => {
    const clean = rawText.trim();
    if (!clean) return;
    if (onOpenKahin && isKahinQuestion(clean)) {
      setInput('');
      onOpenKahin();
      return;
    }

    let voiceSnrDb: number | undefined;
    let voiceRms: number | undefined;
    let voiceZcr: number | undefined;
    let voiceEngineLabel: string | undefined;

    if (opts?.viaVoice) {
      const pcm = opts.pcmSamples ?? buildSyntheticVoicePcm16k(0.95);
      const vad = await processOfflineVoicePcm16k({
        samples: pcm,
        lang,
        webSpeechTranscript: opts.webSpeechTranscript,
      });
      voiceSnrDb = vad.estimatedSnrDb;
      voiceRms = vad.rmsEnergy;
      voiceZcr = vad.zeroCrossingRate;
      if (vad.activeEngine) {
        setActiveEngine(vad.activeEngine);
        voiceEngineLabel = getActiveVoiceEngineDisplayLabel(vad.activeEngine, lang);
      }
      setLastPcmTelemetry({
        rms: vad.rmsEnergy ?? 0,
        zcr: vad.zeroCrossingRate ?? 0,
        snrDb: vad.estimatedSnrDb ?? 0,
      });
    }

    setTurns((prev) => [
      ...prev,
      {
        role: 'user',
        text: clean,
        viaVoice: opts?.viaVoice,
        voiceSnrDb,
        voiceRms,
        voiceZcr,
        voiceEngineLabel,
      },
    ]);
    setInput('');

    const reply = await executeDualBrainCommand({
      query: clean,
      language: lang,
      context: resolvedContext,
      dispatchers,
      // The first turn is the static welcome line, not part of the conversation.
      history: turns.slice(1).slice(-8).map((t) => ({ role: t.role, text: t.text })),
      stream: {
        onStatus: (status) => setLiveDraft((d) => ({ status, text: d?.text ?? '' })),
        onText: (text) => setLiveDraft((d) => ({ status: d?.status ?? null, text })),
      },
    }).catch((err: unknown) => {
      setLiveDraft(null);
      throw err;
    });

    // Also dispatch multi-agent run & research citations to live CAELUS Core bus when available
    const [dispatchRes, researchRes] = await Promise.all([
      dispatchCoreAgents({ prompt: clean, maxSteps: 4 }).catch(() => null),
      fetchLiveResearchCitations(clean).catch(() => null),
    ]);
    if (dispatchRes) {
      setLastDispatchRun(dispatchRes);
      void fetchCoreMetrics().then((m) => {
        if (m) setCoreMetrics(m);
      });
    }
    if (researchRes && researchRes.citations.length > 0) {
      setResearchCitations(researchRes.citations);
    }

    setLiveDraft(null);
    setTurns((prev) => [
      ...prev,
      {
        role: 'assistant',
        text: reply.answerText,
        citations: [
          ...(reply.citations ?? []),
          ...(dispatchRes
            ? [
                `${ui.pillLabel} (${dispatchRes.steps_executed}/${dispatchRes.max_steps} ${lang === 'tr' ? 'adım' : lang === 'el' ? 'βήματα' : lang === 'fr' ? 'étapes' : 'steps'} · ${dispatchRes.total_tokens_in + dispatchRes.total_tokens_out} tok)`,
              ]
            : []),
        ],
        sources: reply.sources,
        grounded: reply.grounded,
        answerMode: reply.answerMode,
        toolCall: reply.toolCall,
        actionSummaryTr: reply.actionSummaryTr,
        is90sBriefing: reply.is90sBriefing,
      },
    ]);

    if (opts?.autoSpeak || reply.is90sBriefing) {
      say(reply.spokenText);
    }
  };

  const handleStopSpeaking = () => {
    setSpoken('');
    setSpeaking(false);
  };

  const handleInstallLocalVoiceModel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVoiceNotice(null);
    const bytes = await file.arrayBuffer();
    const res = await installUserWhisperWasmBundle({
      wasmBytes: bytes,
      modelName: file.name,
      lang,
    });
    if (res.ok && res.meta) {
      setInstalledModelName(res.meta.modelName);
      setActiveEngine(resolveCurrentVoicePipelineStatus().activeEngine);
    } else {
      setVoiceNotice(ui.modelInvalidNotice);
    }
  };

  const handleRemoveLocalVoiceModel = async () => {
    await clearStoredWhisperWasmBundle();
    setInstalledModelName(null);
    setActiveEngine(resolveCurrentVoicePipelineStatus().activeEngine);
  };

  const toggleMicrophone = async () => {
    if (listening) {
      setListening(false);
      return;
    }

    setVoiceNotice(null);
    const status = resolveCurrentVoicePipelineStatus();

    // Katman 1 (CARBON Daemon) veya Katman 2 (Yüklü Yerel Ses Modeli): 16 kHz canlı PCM yakala
    if (status.daemonConnected || status.browserWasmLoaded) {
      setListening(true);
      setVoiceNotice(ui.micListeningNotice);
      const pcm = await captureLiveMicrophonePcm16k(2200);
      setListening(false);
      if (pcm && pcm.length > 0) {
        const analysis = await processOfflineVoicePcm16k({ samples: pcm, lang });
        setLastPcmTelemetry({
          rms: analysis.rmsEnergy ?? 0,
          zcr: analysis.zeroCrossingRate ?? 0,
          snrDb: analysis.estimatedSnrDb ?? 0,
        });
        if (analysis.activeEngine) {
          setActiveEngine(analysis.activeEngine);
        }
        if (analysis.transcript && analysis.transcript.trim().length > 0) {
          setVoiceNotice(null);
          await submitQuery(analysis.transcript.trim(), {
            viaVoice: true,
            autoSpeak: true,
            pcmSamples: pcm,
          });
          return;
        }
      }
      setVoiceNotice(null);
    }

    // Katman 3a: Tarayıcı Web Speech API + 16 kHz PCM ölçümü
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (typeof SpeechRec === 'function') {
      try {
        const rec = new (SpeechRec as new () => {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          onresult: (ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void;
          onerror: () => void;
          onend: () => void;
          start: () => void;
        })();
        rec.lang = activeSpeechLang;
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        setListening(true);
        rec.onresult = (ev) => {
          const transcript = ev?.results?.[0]?.[0]?.transcript || '';
          setListening(false);
          if (transcript.trim()) {
            void submitQuery(transcript.trim(), {
              viaVoice: true,
              autoSpeak: true,
              webSpeechTranscript: transcript.trim(),
            });
          }
        };
        rec.onerror = () => setListening(false);
        rec.onend = () => setListening(false);
        rec.start();
        return;
      } catch {
        setListening(false);
      }
    }

    // Katman 3b: Dürüst komut girişi yedeği (sahte ses yankılaması yapmaz)
    setVoiceNotice(ui.micUnavailableNotice);
    inputRef.current?.focus();
  };

  if (!embeddedFullPage && !open) {
    return (
      <button
        type="button"
        data-testid="floating-assistant-trigger"
        className="caelus-floating-core-trigger no-print"
        onClick={() => setOpen(true)}
        style={{
          position: 'fixed',
          insetBlockEnd: '18px',
          insetInlineEnd: '18px',
          zIndex: 45,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          height: '38px',
          padding: '0 14px',
          borderRadius: '0px',
          background: '#000000',
          border: '1px solid #FFFFFF',
          color: '#FFFFFF',
          fontSize: '12px',
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        <Mic size={15} />
        <span>{ui.pillLabel}</span>
      </button>
    );
  }

  return (
    <div
      data-testid="voice-assistant-panel"
      className={embeddedFullPage ? '' : 'caelus-floating-core-panel no-print'}
      style={
        embeddedFullPage
          ? {
              width: '100%',
              height: 'calc(100vh - 150px)',
              background: '#000000',
              border: '1px solid #222222',
              borderRadius: '0px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              color: '#FFFFFF',
            }
          : {
              position: 'fixed',
              insetBlockEnd: '16px',
              insetInlineEnd: '16px',
              width: 'min(440px, calc(100vw - 24px))',
              height: '580px',
              maxHeight: 'calc(100vh - 96px)',
              zIndex: 55,
              background: '#000000',
              border: '1px solid #333333',
              borderRadius: '0px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              color: '#FFFFFF',
            }
      }
    >
      {/* Üst Başlık ve TR/EN/EL/FR Dil Seçimi */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 14px',
          borderBottom: '1px solid var(--caelus-border-subtle)',
          background: 'rgba(11, 20, 38, 0.84)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <MessageSquare size={15} color="#38BDF8" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: '12.5px',
                fontWeight: 700,
                color: 'var(--caelus-ink-primary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {ui.title}
            </div>
            <div
              style={{
                fontSize: '12px',
                color: 'var(--caelus-ink-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Cpu size={10} />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {translatorLabel}
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
          {[
            { id: 'tr' as const, label: 'TR' },
            { id: 'en' as const, label: 'EN' },
            { id: 'el' as const, label: 'ΕΛ' },
            { id: 'fr' as const, label: 'FR' },
          ].map((l) => (
            <button
              key={l.id}
              type="button"
              data-testid={`assistant-lang-${l.id}`}
              onClick={() => setLang(l.id)}
              style={{
                padding: '3px 7px',
                borderRadius: '5px',
                border:
                  lang === l.id
                    ? '1px solid rgba(56, 189, 248, 0.45)'
                    : '1px solid var(--caelus-border-subtle)',
                background:
                  lang === l.id ? 'var(--caelus-accent-btn-gradient)' : 'rgba(15, 25, 45, 0.72)',
                color: lang === l.id ? '#F8FAFC' : 'var(--caelus-ink-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {l.label}
            </button>
          ))}
          {!embeddedFullPage && (
            <button
              type="button"
              data-testid="assistant-close-btn"
              onClick={() => setOpen(false)}
              aria-label={ui.minimizeAria}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--caelus-ink-muted)',
                cursor: 'pointer',
                marginLeft: '3px',
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Dürüst Aktif Ses Motoru & İsteğe Bağlı Yerel Model Çubuğu */}
      <div
        data-testid="voice-active-engine-bar"
        style={{
          padding: '5px 12px',
          background: 'rgba(15, 25, 45, 0.84)',
          borderBottom: '1px solid var(--caelus-border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          fontSize: '12px',
          color: 'var(--caelus-ink-secondary)',
        }}
      >
        <span
          data-testid="voice-active-engine-badge"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          <span
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '999px',
              background:
                activeEngine === 'daemon_whisper_cpp' || activeEngine === 'browser_whisper_wasm'
                  ? '#34D399'
                  : '#38BDF8',
              flexShrink: 0,
            }}
          />
          <strong>{ui.enginePrefix}</strong> {activeEngineLabel}
          {lastPcmTelemetry
            ? ` • SNR ${lastPcmTelemetry.snrDb} dB • RMS ${lastPcmTelemetry.rms}`
            : ''}
        </span>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
          {installedModelName ? (
            <button
              type="button"
              data-testid="voice-remove-model-btn"
              onClick={handleRemoveLocalVoiceModel}
              title={`${ui.modelInstalledPrefix} ${installedModelName}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                background: 'rgba(153, 27, 27, 0.35)',
                border: '1px solid rgba(248, 113, 113, 0.45)',
                color: '#FECACA',
                borderRadius: '5px',
                padding: '2px 6px',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              <Trash2 size={10} />
              <span>{ui.removeModelBtn}</span>
            </button>
          ) : (
            <label
              data-testid="voice-load-model-label"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                background: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                color: '#7DD3FC',
                borderRadius: '5px',
                padding: '2px 6px',
                fontSize: '12px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Upload size={10} />
              <span>{ui.loadModelBtn}</span>
              <input
                type="file"
                accept=".wasm"
                data-testid="voice-load-model-input"
                onChange={handleInstallLocalVoiceModel}
                style={{ display: 'none' }}
              />
            </label>
          )}
        </div>
      </div>

      {/* Canlı Ekran Bağlam Farkındalığı Şeridi */}
      <div
        data-testid="assistant-context-bar"
        style={{
          padding: '6px 12px',
          background: '#05080F',
          borderBottom: '1px solid #222222',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '12px',
          color: '#FFFFFF',
        }}
      >
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          <Radio size={11} color="#38BDF8" style={{ flexShrink: 0 }} />
          <strong style={{ color: '#FFFFFF' }}>{ui.contextLabel}</strong>{' '}
          {contextBanner}
        </span>
        <button
          type="button"
          data-testid="caelus-core-toggle-agents-btn"
          onClick={() => setShowOrchestratorDrawer((v) => !v)}
          style={{
            background: showOrchestratorDrawer ? '#FFFFFF' : '#00205B',
            color: showOrchestratorDrawer ? '#000000' : '#FFFFFF',
            border: '1px solid #38BDF8',
            padding: '2px 7px',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          {`${lang === 'tr' ? 'AJAN' : lang === 'el' ? 'ΠΡΑΚΤΟΡΕΣ' : 'AGENTS'} (${coreAgents.filter((ag) => ag.last_run_utc).length})`}
        </button>
        {speaking && (
          <button
            type="button"
            onClick={handleStopSpeaking}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              background: '#991B1B',
              color: '#F8FAFC',
              border: 'none',
              borderRadius: '5px',
              padding: '2px 7px',
              fontSize: '12px',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Square size={10} />
            <span>{ui.mute}</span>
          </button>
        )}
      </div>

      {/* CAELUS Çekirdek Live Brain, Cost Metrics, agents that ran & Dispatch Timeline */}
      {showOrchestratorDrawer && (
        <div
          data-testid="caelus-core-orchestrator-panel"
          className="caelus-telemetry-num"
          style={{
            padding: '8px 12px',
            background: '#05080F',
            borderBottom: '1px solid #222222',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            fontSize: '12px',
            maxHeight: embeddedFullPage ? '230px' : '165px',
            overflowY: 'auto',
          }}
        >
          <div data-testid="caelus-core-brain-status" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', color: '#7DD3FC' }}>
            <span>{`FAST: ${brainStatus?.tiers?.fast_local?.model ?? 'caelus-local-slm'} (${brainStatus?.tiers?.fast_local?.latency_ms ?? 1}ms)`}</span>
            <span>{`REASON: ${brainStatus?.tiers?.reasoning?.model ?? 'caelus-neuro-symbolic'} (${brainStatus?.tiers?.reasoning?.latency_ms ?? 2}ms)`}</span>
          </div>

          <div data-testid="caelus-core-metrics-bar" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', color: '#CBD5E1' }}>
            <span>{`TOK: ${coreMetrics?.total_tokens_in ?? 0}/${coreMetrics?.total_tokens_out ?? 0}`}</span>
            <span>{`SHA-256 CACHE: ${coreMetrics?.sha256_cache_hits ?? 0} (${coreMetrics?.sha256_cache_hit_rate_pct ?? 0}%)`}</span>
            <span>{`MAX_STEPS: ${coreMetrics?.max_steps_cap ?? 6}`}</span>
          </div>

          {seaMemory && (
            <div
              data-testid="caelus-sea-memory-summary"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '8px',
                color: '#A5F3FC',
                borderTop: '1px solid #1E293B',
                paddingTop: '4px',
              }}
            >
              <span>
                {lang === 'tr'
                  ? `DENİZ HAFIZASI: ${seaMemory.fresh_facts} taze / ${seaMemory.stale_facts} bayat`
                  : lang === 'el'
                    ? `ΜΝΗΜΗ ΘΑΛΑΣΣΑΣ: ${seaMemory.fresh_facts} πρόσφατα / ${seaMemory.stale_facts} παλαιά`
                    : lang === 'fr'
                      ? `MÉMOIRE MER: ${seaMemory.fresh_facts} frais / ${seaMemory.stale_facts} expirés`
                      : `SEA MEMORY: ${seaMemory.fresh_facts} fresh / ${seaMemory.stale_facts} stale`}
              </span>
              <span>
                {lang === 'tr'
                  ? `NÖRON: ${seaMemory.neurons_used_today}/${seaMemory.daily_neuron_limit}`
                  : `NEURONS: ${seaMemory.neurons_used_today}/${seaMemory.daily_neuron_limit}`}
              </span>
              <span>
                {lang === 'tr'
                  ? `ÇAKIŞMA: ${seaMemory.open_conflicts} · UYARI: ${seaMemory.open_alerts} · KESİK KAYNAK: ${seaMemory.sources_down}`
                  : lang === 'el'
                    ? `ΣΥΓΚΡΟΥΣΕΙΣ: ${seaMemory.open_conflicts} · ΕΙΔΟΠ.: ${seaMemory.open_alerts} · ΕΚΤΟΣ ΠΗΓΕΣ: ${seaMemory.sources_down}`
                    : lang === 'fr'
                      ? `CONFLITS: ${seaMemory.open_conflicts} · ALERTES: ${seaMemory.open_alerts} · SOURCES H.S.: ${seaMemory.sources_down}`
                      : `CONFLICTS: ${seaMemory.open_conflicts} · ALERTS: ${seaMemory.open_alerts} · SOURCES DOWN: ${seaMemory.sources_down}`}
              </span>
            </div>
          )}

          {(() => {
            const renderAgentChip = (ag: CoreAgentInfo) => {
              const localTitle =
                lang === 'tr'
                  ? ag.title_tr
                  : lang === 'el'
                    ? ag.title_el
                    : lang === 'fr'
                      ? ag.title_fr
                      : ag.title_en;
              const isOk = ag.status === 'OK' || ag.status === 'VERIFIED';
              const isWarn = ag.status === 'DEGRADED' || ag.status === 'BUDGET_STOPPED';
              const isErr = ag.status === 'ERROR';
              const borderCol = isErr ? '#EF4444' : isWarn ? '#F59E0B' : isOk ? '#10B981' : '#333333';
              const textCol = isErr ? '#FCA5A5' : isWarn ? '#FCD34D' : isOk ? '#34D399' : '#E2E8F0';
              const lastRunStr = ag.last_run_utc ? ag.last_run_utc.slice(11, 16) + 'Z' : '—';
              const srcSummary =
                typeof ag.sources_up === 'number' && typeof ag.sources_down === 'number'
                  ? ` · SRC ${ag.sources_up}/${ag.sources_up + ag.sources_down}`
                  : '';
              const itemsSummary =
                typeof ag.items_written_today === 'number'
                  ? ` · +${ag.items_written_today}`
                  : '';
              const neuronSummary =
                typeof ag.daily_neuron_budget === 'number' && ag.daily_neuron_budget > 0
                  ? ` · ${ag.neurons_used_today ?? 0}/${ag.daily_neuron_budget}n`
                  : '';
              return (
                <span
                  key={ag.id}
                  data-testid={`core-agent-chip-${ag.id}`}
                  title={[
                    ag.sea_agent_id ? `${ag.sea_agent_id} (${ag.id})` : ag.id,
                    ag.schedule ? `schedule: ${ag.schedule}` : null,
                    ag.last_run_utc ? `last_run: ${ag.last_run_utc}` : 'last_run: none',
                    ag.last_error ? `error: ${ag.last_error}` : null,
                  ]
                    .filter(Boolean)
                    .join(' | ')}
                  style={{
                    padding: '2px 6px',
                    background: '#000000',
                    border: `1px solid ${borderCol}`,
                    color: textCol,
                    fontSize: '12px',
                    borderRadius: '0px',
                  }}
                >
                  {`${localTitle ? `${localTitle} · ` : ''}${ag.id} · ${ag.status} · ${lastRunStr}${itemsSummary}${neuronSummary}${srcSummary}`}
                </span>
              );
            };
            const ran = coreAgents.filter((ag) => ag.last_run_utc);
            const neverRan = coreAgents.filter((ag) => !ag.last_run_utc);
            const t = (m: { tr: string; en: string; el: string; fr: string }) =>
              lang === 'tr' ? m.tr : lang === 'el' ? m.el : lang === 'fr' ? m.fr : m.en;
            return (
              <div data-testid="caelus-core-agents-matrix" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {coreAgentsLoaded === false && (
                  <span data-testid="core-agents-unreadable" style={{ color: '#94A3B8', fontSize: '12px' }}>
                    {t({
                      tr: 'Ajan durumu şu an okunamadı.',
                      en: 'Agent status could not be read right now.',
                      el: 'Η κατάσταση των πρακτόρων δεν διαβάστηκε.',
                      fr: 'L’état des agents n’a pas pu être lu.',
                    })}
                  </span>
                )}
                {coreAgentsLoaded && ran.length === 0 && (
                  <span data-testid="core-agents-none-ran" style={{ color: '#94A3B8', fontSize: '12px' }}>
                    {t({
                      tr: 'Bugüne kadar çalışmış bir ajan yok.',
                      en: 'No agent has run yet.',
                      el: 'Κανένας πράκτορας δεν έχει εκτελεστεί ακόμη.',
                      fr: 'Aucun agent n’a encore tourné.',
                    })}
                  </span>
                )}
                {ran.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>{ran.map(renderAgentChip)}</div>}
                {neverRan.length > 0 && (
                  <details data-testid="core-agents-never-run">
                    <summary style={{ cursor: 'pointer', color: '#94A3B8', fontSize: '12px' }}>
                      {`${t({ tr: 'Henüz hiç çalışmamış', en: 'Not run yet', el: 'Δεν έχουν εκτελεστεί', fr: 'Jamais lancés' })} (${neverRan.length})`}
                    </summary>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '4px' }}>{neverRan.map(renderAgentChip)}</div>
                  </details>
                )}
              </div>
            );
          })()}

          {lastDispatchRun && (
            <div data-testid="caelus-core-dispatch-timeline" style={{ display: 'flex', flexDirection: 'column', gap: '3px', borderTop: '1px solid #222222', paddingTop: '5px' }}>
              {lastDispatchRun.steps.map((st) => (
                <div key={`${lastDispatchRun.run_id}-${st.step_index}`} style={{ color: '#94A3B8', fontSize: '12px' }}>
                  {`${st.step_index}) [${st.agent_id} · ${st.model_tier}] ${st.summary} (${st.latency_ms}ms · ${st.tokens_in + st.tokens_out}t${st.cache_hit ? ' · CACHE' : ''})`}
                </div>
              ))}
            </div>
          )}

          {researchCitations.length > 0 && (
            <div data-testid="caelus-core-research-citations" style={{ display: 'flex', flexDirection: 'column', gap: '3px', borderTop: '1px solid #222222', paddingTop: '5px' }}>
              {researchCitations.slice(0, 3).map((cit) => {
                const locCit = localizeResearchCitationText(cit, lang);
                return (
                <div key={cit.id} style={{ fontSize: '12px' }}>
                  <a href={cit.url} target="_blank" rel="noopener noreferrer" style={{ color: '#7DD3FC', textDecoration: 'underline' }}>
                    {locCit.title}
                  </a>
                  <span style={{ color: '#94A3B8' }}>{` · ${cit.fetched_at.slice(0, 19)} · SHA-256:${cit.sha256.slice(0, 10)}`}</span>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {embeddedFullPage && (
        <div style={{ flex: '0 1 300px', minHeight: '110px' }}>
          <SeaCanvas state={{ waveM: null, depthM: null, draftM: null, alarm: 0 }} letter={voice.letter} thinking={listening || liveDraft !== null} />
        </div>
      )}

      {/* Haritayı Yöneten Hızlı Komut Çipleri */}
      <div
        data-testid="voice-command-chips"
        style={{
          display: 'flex',
          gap: '6px',
          padding: '7px 10px',
          overflowX: 'auto',
          borderBottom: '1px solid var(--caelus-border-subtle)',
          background: 'rgba(11, 20, 38, 0.72)',
        }}
      >
        {VOICE_COMMAND_PRESETS[lang].map((preset) => (
          <button
            key={preset.command}
            type="button"
            onClick={() => submitQuery(preset.command, { viaVoice: false, autoSpeak: false })}
            style={{
              whiteSpace: 'nowrap',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              background: 'rgba(56, 189, 248, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.30)',
              borderRadius: '999px',
              padding: '4px 9px',
              color: 'var(--caelus-ink-primary)',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <AudioLines size={11} color="#38BDF8" />
            <span>{preset.label}</span>
          </button>
        ))}
      </div>

      {voiceNotice && (
        <div
          data-testid="voice-pipeline-notice"
          style={{
            padding: '5px 12px',
            background: 'rgba(15, 25, 45, 0.9)',
            borderBottom: '1px solid var(--caelus-border-subtle)',
            fontSize: '12px',
            color: '#FCD34D',
          }}
        >
          {voiceNotice}
        </div>
      )}

      {/* Konuşma Akışı */}
      <div
        data-testid="assistant-messages"
        style={{
          flex: embeddedFullPage ? '1 0 170px' : 1,
          overflowY: 'auto',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '9px',
        }}
      >
        {turns.map((t, i) => (
          <div
            key={i}
            style={{
              alignSelf: t.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '92%',
              background:
                t.role === 'user'
                  ? 'var(--caelus-accent-btn-gradient)'
                  : 'rgba(11, 20, 38, 0.80)',
              border:
                t.role === 'user'
                  ? '1px solid rgba(56, 189, 248, 0.45)'
                  : '1px solid var(--caelus-border-subtle)',
              borderRadius: '10px',
              padding: '8px 11px',
              fontSize: '12px',
              color: t.role === 'user' ? '#F8FAFC' : 'var(--caelus-ink-primary)',
              lineHeight: 1.5,
            }}
          >
            {t.viaVoice && (
              <div
                style={{
                  fontSize: '12px',
                  color: 'var(--caelus-ink-secondary)',
                  opacity: 0.9,
                  marginBottom: '3px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Mic size={10} />
                <span>
                  {ui.voiceCmdLabel}
                  {t.voiceSnrDb ? ` • ${t.voiceSnrDb} dB` : ''}
                  {t.voiceEngineLabel ? ` • ${t.voiceEngineLabel}` : ''})
                </span>
              </div>
            )}

            {t.actionSummaryTr && (
              <div
                data-testid="assistant-action-badge"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#34D399',
                  background: 'rgba(16, 185, 129, 0.14)',
                  border: '1px solid rgba(52, 211, 153, 0.35)',
                  borderRadius: '6px',
                  padding: '2px 7px',
                  marginBottom: '5px',
                }}
              >
                <CheckCircle2 size={11} />
                <span>{t.actionSummaryTr}</span>
              </div>
            )}

            <div>{t.text}</div>

            {t.role === 'assistant' && t.toolCall && (
              <div
                style={{
                  marginTop: '5px',
                  padding: '4px 7px',
                  borderRadius: '6px',
                  background: 'rgba(7, 13, 25, 0.85)',
                  border: '1px solid var(--caelus-border-subtle)',
                  fontSize: '12px',
                  fontFamily: 'JetBrains Mono, monospace',
                  color: 'var(--caelus-ink-muted)',
                  wordBreak: 'break-word',
                }}
              >
                {ui.toolLabel} {t.toolCall.toolName}({JSON.stringify(t.toolCall.args)})
              </div>
            )}

            {t.role === 'assistant' && (
              <div
                style={{
                  marginTop: '6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                {t.sources && t.sources.length > 0 ? (
                  <span
                    data-testid="caelus-core-answer-sources"
                    style={{ fontSize: '12px', color: 'var(--caelus-accent-cyan)', display: 'flex', flexWrap: 'wrap', gap: '4px 8px' }}
                  >
                    <span>{ui.sourceLabel}</span>
                    {t.sources.slice(0, 6).map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: 'var(--caelus-accent-cyan)', textDecoration: 'underline' }}
                      >
                        {src.label.length > 42 ? `${src.label.slice(0, 41)}…` : src.label}
                      </a>
                    ))}
                  </span>
                ) : (
                  <span style={{ fontSize: '12px', color: t.grounded === false ? 'var(--caelus-ink-muted)' : 'var(--caelus-accent-cyan)' }}>
                    {t.grounded === false
                      ? ui.ungrounded
                      : t.citations && t.citations.length > 0
                        ? `${ui.sourceLabel} ${t.citations[0]}`
                        : ui.detCore}
                  </span>
                )}
                {t.answerMode ? (
                  <span
                    data-testid="caelus-core-answer-mode"
                    data-mode={t.answerMode}
                    style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}
                  >
                    {answerModeLabel(t.answerMode, lang)}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    say(t.text);
                  }}
                  title={ui.readAloudTitle}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--caelus-ink-muted)',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <Volume2 size={13} />
                </button>
              </div>
            )}
          </div>
        ))}
        {liveDraft && (
          <div
            data-testid="core-live-draft"
            aria-live="polite"
            style={{
              alignSelf: 'flex-start',
              maxWidth: '92%',
              background: 'rgba(11, 20, 38, 0.80)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '10px',
              padding: '8px 11px',
              fontSize: '12px',
              color: 'var(--caelus-ink-primary)',
              lineHeight: 1.5,
              whiteSpace: 'pre-wrap',
            }}
          >
            {liveDraft.status && !liveDraft.text && (
              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-secondary)' }}>{liveDraft.status}</div>
            )}
            {liveDraft.text}
          </div>
        )}
      </div>

      {/* Alt Ses + Metin Giriş Çubuğu */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuery(input);
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '7px',
          padding: '9px 11px',
          borderTop: '1px solid var(--caelus-border-subtle)',
          background: 'rgba(9, 17, 33, 0.88)',
        }}
      >
        <button
          type="button"
          data-testid="assistant-mic-btn"
          onClick={() => void toggleMicrophone()}
          title={activeEngineLabel}
          style={{
            width: '34px',
            height: '34px',
            borderRadius: '8px',
            border: '1px solid var(--caelus-border-strong)',
            background: listening ? '#991B1B' : 'rgba(15, 25, 45, 0.84)',
            color: '#F1F5F9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          {listening ? <MicOff size={15} /> : <Mic size={15} />}
        </button>

        <input
          ref={inputRef}
          type="text"
          data-testid="assistant-text-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={ui.inputPlaceholder}
          className="caelus-input"
          style={{
            flex: 1,
            borderRadius: '8px',
            padding: '7px 10px',
            fontSize: '12px',
            outline: 'none',
          }}
        />

        <button
          type="submit"
          data-testid="assistant-send-btn"
          aria-label={ui.sendAria}
          className="caelus-btn-primary"
          style={{
            width: '34px',
            height: '34px',
            borderRadius: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <Send size={14} />
        </button>
      </form>
      {embeddedFullPage && (
        <div style={{ padding: '14px', borderTop: '1px solid var(--caelus-border-subtle)' }}>
          <Suspense fallback={null}>
            <SelfDrawingWorkspaceLazy
              route={route}
              vessel={vessel}
              evalBundle={evalBundle}
              screenContext={screenContext}
              dispatchers={dispatchers}
            />
          </Suspense>
        </div>
      )}
    </div>
  );
};
