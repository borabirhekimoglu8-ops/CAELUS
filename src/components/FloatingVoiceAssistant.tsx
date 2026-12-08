import React, { useEffect, useRef, useState } from 'react';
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
  speakOfflineText,
  stopOfflineSpeech,
  SPEECH_LANG_CODES,
  type AssistantLocale,
} from '../voice/whisperOfflineAssistant';
import {
  buildContextSummaryTr,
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
import { useI18n } from '../i18n';

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  citations?: string[];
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
    { label: 'Ouvrir Sığacık → Samos', command: 'Open route from Sigacik to Samos' },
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
    pillLabel: 'Sesli Asistan',
    title: 'Çift Beyinli Sesli Asistan',
    enginePrefix: 'Aktif Motor:',
    translatorSlmPrefix: 'Yerel Dil Çevirmeni',
    translatorDeterministic: 'Yerel Deterministik Dil Çevirmeni • 0 Halüsinasyon',
    welcome:
      'Çift beyinli çevrimdışı yönetici asistanı hazır. Türkçe, İngilizce, Yunanca veya Fransızca sesli/yazılı komutla haritada rota açabilir, hız değiştirebilir, klas maliyetini ekrana getirebilir, seyir defterine kayıt düşebilir veya 90 saniyelik sesli brifing dinleyebilirsiniz.',
    minimizeAria: 'Asistanı küçült',
    contextLabel: 'Bağlam:',
    mute: 'Sustur',
    voiceCmdLabel: 'Sesli Komut (16 kHz',
    toolLabel: 'Araç:',
    sourceLabel: 'Kaynak:',
    detCore: 'Deterministik Çekirdek',
    readAloudTitle: 'Yanıtı sesli oku',
    inputPlaceholder: 'Komut veya soru yazın (örn. Hızı 24 knot yap)...',
    sendAria: 'Soruyu gönder',
    loadModelBtn: 'Yerel Ses Modeli Yükle',
    removeModelBtn: 'Modeli Kaldır',
    modelInstalledPrefix: 'Yüklü Model:',
    modelInvalidNotice: 'Geçersiz ses motoru ikili dosyası. Lütfen geçerli bir ikili ses modülü seçin.',
    micUnavailableNotice:
      'Tarayıcı mikrofonu veya konuşma tanıma bu ortamda kapalı; komutu doğrudan metin kutusuna yazabilir veya yerel istasyonu bağlayabilirsiniz.',
    micListeningNotice: '16 kHz canlı ses örneği alınıyor...',
  },
  en: {
    pillLabel: 'Voice Assistant',
    title: 'Dual-Brain Voice Assistant',
    enginePrefix: 'Active Engine:',
    translatorSlmPrefix: 'Local Translator',
    translatorDeterministic: 'Local Deterministic Translator • 0 Hallucinations',
    welcome:
      'Dual-brain offline executive assistant ready. Issue voice or text commands in TR, EN, EL, or FR to open sea routes, adjust speed, inspect class costs, log deck entries, or listen to a 90s briefing.',
    minimizeAria: 'Minimize assistant',
    contextLabel: 'Context:',
    mute: 'Mute',
    voiceCmdLabel: 'Voice Command (16 kHz',
    toolLabel: 'Tool:',
    sourceLabel: 'Source:',
    detCore: 'Deterministic Core',
    readAloudTitle: 'Read response aloud',
    inputPlaceholder: 'Type command or question (e.g. Set speed to 24 knots)...',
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
    pillLabel: 'Φωνητικός Βοηθός',
    title: 'Διπλός Φωνητικός Βοηθός',
    enginePrefix: 'Ενεργή Μηχανή:',
    translatorSlmPrefix: 'Τοπικός μεταφραστής',
    translatorDeterministic: 'Τοπικός ντετερμινιστικός μεταφραστής • 0 παραισθήσεις',
    welcome:
      'Ο βοηθός εκτός σύνδεσης είναι έτοιμος. Χρησιμοποιήστε TR, EN, EL ή FR για δρομολόγια, ταχύτητα, κόστος κλάσης ή ημερολόγιο γέφυρας.',
    minimizeAria: 'Ελαχιστοποίηση βοηθού',
    contextLabel: 'Πλαίσιο:',
    mute: 'Σίγαση',
    voiceCmdLabel: 'Φωνητική εντολή (16 kHz',
    toolLabel: 'Εργαλείο:',
    sourceLabel: 'Πηγή:',
    detCore: 'Ντετερμινιστικός Πυρήνας',
    readAloudTitle: 'Ανάγνωση απάντησης',
    inputPlaceholder: 'Γράψτε εντολή ή ερώτηση...',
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
    pillLabel: 'Assistant Vocal',
    title: 'Assistant Vocal Double Cerveau',
    enginePrefix: 'Moteur actif :',
    translatorSlmPrefix: 'Traducteur local',
    translatorDeterministic: 'Traducteur déterministe local • 0 hallucination',
    welcome:
      'Assistant exécutif hors ligne prêt. Commandez en TR, EN, EL ou FR pour ouvrir une route, régler la vitesse, afficher les coûts de classe ou lire le briefing 90 s.',
    minimizeAria: "Réduire l'assistant",
    contextLabel: 'Contexte :',
    mute: 'Couper le son',
    voiceCmdLabel: 'Commande vocale (16 kHz',
    toolLabel: 'Outil :',
    sourceLabel: 'Source :',
    detCore: 'Noyau déterministe',
    readAloudTitle: 'Lire la réponse à voix haute',
    inputPlaceholder: 'Saisissez une commande ou question...',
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
}) => {
  const { locale, setLocale } = useI18n();
  const daemonState = useCarbonDaemonStore();
  const [open, setOpen] = useState(embeddedFullPage);
  const lang: AssistantLocale = locale;
  const setLang = (next: AssistantLocale) => setLocale(next);
  const ui = VOICE_UI_TEXT[lang];
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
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
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      role: 'assistant',
      text: VOICE_UI_TEXT[locale].welcome,
    },
  ]);

  useEffect(() => {
    if (externalOpenRequest > 0) {
      setOpen(true);
    }
  }, [externalOpenRequest]);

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
        setTranslatorLabel(`${VOICE_UI_TEXT[lang].translatorSlmPrefix}: ${probe.modelName || 'SLM'}`);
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

  const contextBanner = buildContextSummaryTr(resolvedContext);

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
    });

    setTurns((prev) => [
      ...prev,
      {
        role: 'assistant',
        text: reply.answerText,
        citations: reply.citations,
        toolCall: reply.toolCall,
        actionSummaryTr: reply.actionSummaryTr,
        is90sBriefing: reply.is90sBriefing,
      },
    ]);

    if (opts?.autoSpeak || reply.is90sBriefing) {
      speakOfflineText(reply.spokenText, lang);
      setSpeaking(true);
    }
  };

  const handleStopSpeaking = () => {
    stopOfflineSpeech();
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
        rec.lang = SPEECH_LANG_CODES[lang];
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
        className="no-print"
        onClick={() => setOpen(true)}
        style={{
          position: 'fixed',
          bottom: '18px',
          right: '18px',
          zIndex: 45,
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          height: '38px',
          padding: '0 14px',
          borderRadius: '6px',
          background: 'rgba(15, 25, 45, 0.84)',
          backdropFilter: 'blur(12px)',
          border: '1px solid rgba(56, 189, 248, 0.45)',
          color: '#7DD3FC',
          fontSize: '12px',
          fontWeight: 600,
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
      className={embeddedFullPage ? '' : 'no-print'}
      style={
        embeddedFullPage
          ? {
              width: '100%',
              height: 'calc(100vh - 150px)',
              background: 'var(--caelus-surface)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '6px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              color: 'var(--caelus-ink-primary)',
            }
          : {
              position: 'fixed',
              bottom: '16px',
              right: '16px',
              width: '396px',
              height: '510px',
              maxHeight: 'calc(100vh - 96px)',
              zIndex: 55,
              background: 'rgba(10, 18, 34, 0.92)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '6px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              color: 'var(--caelus-ink-primary)',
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
                fontSize: '10px',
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
                fontSize: '10.5px',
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
          fontSize: '10px',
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
                fontSize: '9.5px',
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
                fontSize: '9.5px',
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
          background: 'rgba(56, 189, 248, 0.10)',
          borderBottom: '1px solid var(--caelus-border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '10.5px',
          color: 'var(--caelus-ink-primary)',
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
          <strong style={{ color: 'var(--caelus-ink-primary)' }}>{ui.contextLabel}</strong>{' '}
          {contextBanner}
        </span>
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
              fontSize: '10px',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Square size={10} />
            <span>{ui.mute}</span>
          </button>
        )}
      </div>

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
              fontSize: '10.5px',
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
            fontSize: '10.5px',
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
          flex: 1,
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
              fontSize: '11.5px',
              color: t.role === 'user' ? '#F8FAFC' : 'var(--caelus-ink-primary)',
              lineHeight: 1.5,
            }}
          >
            {t.viaVoice && (
              <div
                style={{
                  fontSize: '9.5px',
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
                  fontSize: '10px',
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
                  fontSize: '9.5px',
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
                <span style={{ fontSize: '10px', color: 'var(--caelus-accent-cyan)' }}>
                  {t.citations && t.citations.length > 0
                    ? `${ui.sourceLabel} ${t.citations[0]}`
                    : ui.detCore}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    speakOfflineText(t.text, lang);
                    setSpeaking(true);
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
    </div>
  );
};
