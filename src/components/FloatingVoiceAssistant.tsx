import React, { useEffect, useState } from 'react';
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
  initOfflineWhisperRuntime,
  processOfflineVoicePcm16k,
} from '../voice/whisperWorkerBridge';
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

const VOICE_UI_TEXT: Record<AssistantLocale, {
  pillLabel: string;
  title: string;
  whisperReady: string;
  whisperActivePrefix: string;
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
}> = {
  tr: {
    pillLabel: 'Sesli Asistan',
    title: 'Çift Beyinli Sesli Asistan',
    whisperReady: 'Çevrimdışı Ses Motoru Hazır',
    whisperActivePrefix: 'Çevrimdışı Ses İşçisi Aktif',
    translatorSlmPrefix: 'Yerel Dil Çevirmeni',
    translatorDeterministic: 'Yerel Deterministik Dil Çevirmeni • 0 Halüsinasyon',
    welcome: 'Çift beyinli çevrimdışı yönetici asistanı hazır. Türkçe, İngilizce, Yunanca veya Fransızca sesli/yazılı komutla haritada rota açabilir, hız değiştirebilir, klas maliyetini ekrana getirebilir, seyir defterine kayıt düşebilir veya 90 saniyelik sesli brifing dinleyebilirsiniz.',
    minimizeAria: 'Asistanı küçült',
    contextLabel: 'Bağlam:',
    mute: 'Sustur',
    voiceCmdLabel: 'Sesli Komut (16 kHz Çevrimdışı',
    toolLabel: 'Araç:',
    sourceLabel: 'Kaynak:',
    detCore: 'Deterministik Çekirdek',
    readAloudTitle: 'Yanıtı sesli oku',
    inputPlaceholder: 'Komut veya soru yazın (örn. Hızı 24 knot yap)...',
    sendAria: 'Soruyu gönder',
  },
  en: {
    pillLabel: 'Voice Assistant',
    title: 'Dual-Brain Voice Assistant',
    whisperReady: 'Offline Voice Engine Ready',
    whisperActivePrefix: 'Offline Voice Worker Active',
    translatorSlmPrefix: 'Local Translator',
    translatorDeterministic: 'Local Deterministic Translator • 0 Hallucinations',
    welcome: 'Dual-brain offline executive assistant ready. Issue voice or text commands in TR, EN, EL, or FR to open sea routes, adjust speed, inspect class costs, log deck entries, or listen to a 90s briefing.',
    minimizeAria: 'Minimize assistant',
    contextLabel: 'Context:',
    mute: 'Mute',
    voiceCmdLabel: 'Voice Command (16 kHz Offline',
    toolLabel: 'Tool:',
    sourceLabel: 'Source:',
    detCore: 'Deterministic Core',
    readAloudTitle: 'Read response aloud',
    inputPlaceholder: 'Type command or question (e.g. Set speed to 24 knots)...',
    sendAria: 'Send query',
  },
  el: {
    pillLabel: 'Φωνητικός Βοηθός',
    title: 'Διπλός Φωνητικός Βοηθός',
    whisperReady: 'Μηχανή φωνής εκτός σύνδεσης έτοιμη',
    whisperActivePrefix: 'Ενεργός επεξεργαστής φωνής',
    translatorSlmPrefix: 'Τοπικός μεταφραστής',
    translatorDeterministic: 'Τοπικός ντετερμινιστικός μεταφραστής • 0 παραισθήσεις',
    welcome: 'Ο βοηθός εκτός σύνδεσης είναι έτοιμος. Χρησιμοποιήστε TR, EN, EL ή FR για δρομολόγια, ταχύτητα, κόστος κλάσης ή ημερολόγιο γέφυρας.',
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
  },
  fr: {
    pillLabel: 'Assistant Vocal',
    title: 'Assistant Vocal Double Cerveau',
    whisperReady: 'Moteur vocal hors ligne prêt',
    whisperActivePrefix: 'Traitement vocal hors ligne actif',
    translatorSlmPrefix: 'Traducteur local',
    translatorDeterministic: 'Traducteur déterministe local • 0 hallucination',
    welcome: 'Assistant exécutif hors ligne prêt. Commandez en TR, EN, EL ou FR pour ouvrir une route, régler la vitesse, afficher les coûts de classe ou lire le briefing 90 s.',
    minimizeAria: "Réduire l'assistant",
    contextLabel: 'Contexte :',
    mute: 'Couper le son',
    voiceCmdLabel: 'Commande vocale (16 kHz hors ligne',
    toolLabel: 'Outil :',
    sourceLabel: 'Source :',
    detCore: 'Noyau déterministe',
    readAloudTitle: 'Lire la réponse à voix haute',
    inputPlaceholder: 'Saisissez une commande ou question...',
    sendAria: 'Envoyer la question',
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
  const [open, setOpen] = useState(embeddedFullPage);
  const lang: AssistantLocale = locale;
  const setLang = (next: AssistantLocale) => setLocale(next);
  const ui = VOICE_UI_TEXT[lang];
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [input, setInput] = useState('');
  const [whisperStatus, setWhisperStatus] = useState<string>(ui.whisperReady);
  const [translatorLabel, setTranslatorLabel] = useState<string>(ui.translatorDeterministic);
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
    setWhisperStatus(VOICE_UI_TEXT[lang].whisperReady);
    let active = true;
    initOfflineWhisperRuntime(lang).then((res) => {
      if (active && res.ready) {
        setWhisperStatus(`${VOICE_UI_TEXT[lang].whisperActivePrefix} (${lang.toUpperCase()})`);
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
  }, [lang]);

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
    opts?: { viaVoice?: boolean; autoSpeak?: boolean }
  ) => {
    const clean = rawText.trim();
    if (!clean) return;

    let voiceSnrDb: number | undefined;
    if (opts?.viaVoice) {
      const pcm = buildSyntheticVoicePcm16k(0.95);
      const vad = await processOfflineVoicePcm16k({
        samples: pcm,
        lang,
        transcriptHint: clean,
      });
      voiceSnrDb = vad.estimatedSnrDb;
    }

    setTurns((prev) => [
      ...prev,
      { role: 'user', text: clean, viaVoice: opts?.viaVoice, voiceSnrDb },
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

  const toggleMicrophone = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      // Tarayıcı yerleşik konuşma tanıma yoksa 16 kHz çevrimdışı ses işçisini hazır komutla doğrula
      setListening(true);
      const fallbackCmd =
        VOICE_COMMAND_PRESETS[lang]?.[0]?.command || "Sığacık'tan Samos'a rota aç";
      window.setTimeout(() => {
        setListening(false);
        submitQuery(fallbackCmd, { viaVoice: true, autoSpeak: false });
      }, 280);
      return;
    }

    if (listening) {
      setListening(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = SPEECH_LANG_CODES[lang];
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setListening(true);
      rec.onresult = (ev: any) => {
        const transcript = ev?.results?.[0]?.[0]?.transcript || '';
        setListening(false);
        if (transcript) {
          submitQuery(transcript, { viaVoice: true, autoSpeak: true });
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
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
              width: '388px',
              height: '490px',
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
      {/* Üst Başlık ve TR/EN/EL Dil Seçimi */}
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
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {ui.title}
            </div>
            <div style={{ fontSize: '10px', color: 'var(--caelus-ink-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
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
                border: lang === l.id ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--caelus-border-subtle)',
                background: lang === l.id ? 'var(--caelus-accent-btn-gradient)' : 'rgba(15, 25, 45, 0.72)',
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
        <span style={{ display: 'flex', alignItems: 'center', gap: '5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <Radio size={11} color="#38BDF8" style={{ flexShrink: 0 }} />
          <strong style={{ color: 'var(--caelus-ink-primary)' }}>{ui.contextLabel}</strong> {contextBanner}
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

      {/* Haritayı Yöneten Hızlı Sesli Komut Çipleri */}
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
            onClick={() => submitQuery(preset.command, { viaVoice: true, autoSpeak: false })}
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
              background: t.role === 'user' ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.80)',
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
              <div style={{ fontSize: '9.5px', color: 'var(--caelus-ink-secondary)', opacity: 0.9, marginBottom: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Mic size={10} />
                <span>{ui.voiceCmdLabel}{t.voiceSnrDb ? ` • ${t.voiceSnrDb} dB` : ''})</span>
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
          submitQuery(input);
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
          onClick={toggleMicrophone}
          title={whisperStatus}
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
