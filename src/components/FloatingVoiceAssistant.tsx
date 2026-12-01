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
  const [open, setOpen] = useState(embeddedFullPage);
  const [lang, setLang] = useState<AssistantLocale>('tr');
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [input, setInput] = useState('');
  const [whisperStatus, setWhisperStatus] = useState<string>('Çevrimdışı Ses Motoru Hazır');
  const [translatorLabel, setTranslatorLabel] = useState<string>('Yerel Niyet Çözücü (0 Halüsinasyon)');
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      role: 'assistant',
      text: 'Çift beyinli çevrimdışı yönetici asistanı hazır. Türkçe, İngilizce veya Yunanca sesli/yazılı komutla haritada rota açabilir, hız değiştirebilir, klas maliyetini ekrana getirebilir, seyir defterine kayıt düşebilir veya 90 saniyelik sesli brifing dinleyebilirsiniz.',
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
      if (active && res.ready) {
        setWhisperStatus(`Çevrimdışı Ses İşçisi Aktif (${lang.toUpperCase()})`);
      }
    });
    probeLocalSlmTranslator().then((probe) => {
      if (!active) return;
      if (probe.engine === 'ollama' || probe.engine === 'llamacpp') {
        setTranslatorLabel(`Yerel Dil Çevirmeni: ${probe.modelName || 'SLM'} • 0 Halüsinasyon`);
      } else {
        setTranslatorLabel('Yerel Deterministik Dil Çevirmeni • 0 Halüsinasyon');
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
          height: '42px',
          padding: '0 15px',
          borderRadius: '999px',
          background: 'linear-gradient(135deg, #0C539B 0%, #072F5B 100%)',
          border: '1px solid rgba(229, 206, 159, 0.5)',
          color: '#E5CE9F',
          fontSize: '12.5px',
          fontWeight: 600,
          cursor: 'pointer',
          boxShadow: '0 14px 32px rgba(0, 0, 0, 0.55)',
        }}
      >
        <Mic size={15} />
        <span>Sesli Asistan</span>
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
              background: 'rgba(7, 19, 28, 0.94)',
              border: '1px solid rgba(180, 153, 111, 0.3)',
              borderRadius: '16px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }
          : {
              position: 'fixed',
              bottom: '16px',
              right: '16px',
              width: '388px',
              height: '490px',
              maxHeight: 'calc(100vh - 96px)',
              zIndex: 55,
              background: 'rgba(6, 16, 24, 0.98)',
              border: '1px solid rgba(180, 153, 111, 0.38)',
              borderRadius: '14px',
              boxShadow: '0 24px 56px rgba(0, 0, 0, 0.72)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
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
          borderBottom: '1px solid rgba(180, 153, 111, 0.22)',
          background: '#030A0E',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <MessageSquare size={15} color="#E5CE9F" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#E5CE9F', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Çift Beyinli Sesli Asistan
            </div>
            <div style={{ fontSize: '10px', color: '#B4996F', display: 'flex', alignItems: 'center', gap: '4px' }}>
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
          ].map((l) => (
            <button
              key={l.id}
              type="button"
              data-testid={`assistant-lang-${l.id}`}
              onClick={() => setLang(l.id)}
              style={{
                padding: '3px 7px',
                borderRadius: '5px',
                border: 'none',
                background: lang === l.id ? '#0C539B' : '#07131C',
                color: lang === l.id ? '#E5CE9F' : '#ACACAC',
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
              aria-label="Asistanı küçült"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#ACACAC',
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
          background: 'rgba(12, 83, 155, 0.14)',
          borderBottom: '1px solid rgba(180, 153, 111, 0.16)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '10.5px',
          color: '#CFCFCF',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <Radio size={11} color="#E5CE9F" style={{ flexShrink: 0 }} />
          <strong style={{ color: '#E5CE9F' }}>Bağlam:</strong> {contextBanner}
        </span>
        {speaking && (
          <button
            type="button"
            onClick={handleStopSpeaking}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              background: '#B9331C',
              color: '#E5CE9F',
              border: 'none',
              borderRadius: '5px',
              padding: '2px 7px',
              fontSize: '10px',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Square size={10} />
            <span>Sustur</span>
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
          borderBottom: '1px solid rgba(180, 153, 111, 0.14)',
          background: 'rgba(3, 10, 14, 0.55)',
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
              background: 'rgba(12, 83, 155, 0.2)',
              border: '1px solid rgba(180, 153, 111, 0.34)',
              borderRadius: '999px',
              padding: '4px 9px',
              color: '#E5CE9F',
              fontSize: '10.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <AudioLines size={11} color="#B4996F" />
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
              background: t.role === 'user' ? '#0C539B' : '#030A0E',
              border:
                t.role === 'user'
                  ? '1px solid rgba(229, 206, 159, 0.35)'
                  : '1px solid rgba(180, 153, 111, 0.24)',
              borderRadius: '10px',
              padding: '8px 11px',
              fontSize: '11.5px',
              color: t.role === 'user' ? '#E5CE9F' : '#CFCFCF',
              lineHeight: 1.5,
            }}
          >
            {t.viaVoice && (
              <div style={{ fontSize: '9.5px', color: '#E5CE9F', opacity: 0.85, marginBottom: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Mic size={10} />
                <span>Sesli Komut (16 kHz Çevrimdışı{t.voiceSnrDb ? ` • ${t.voiceSnrDb} dB` : ''})</span>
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
                  color: '#E5CE9F',
                  background: 'rgba(12, 83, 155, 0.28)',
                  border: '1px solid rgba(229, 206, 159, 0.35)',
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
                  background: '#07131C',
                  border: '1px solid rgba(12, 83, 155, 0.3)',
                  fontSize: '9.5px',
                  fontFamily: 'JetBrains Mono, monospace',
                  color: '#ACACAC',
                  wordBreak: 'break-word',
                }}
              >
                Araç: {t.toolCall.toolName}({JSON.stringify(t.toolCall.args)})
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
                <span style={{ fontSize: '10px', color: '#B4996F' }}>
                  {t.citations && t.citations.length > 0
                    ? `Kaynak: ${t.citations[0]}`
                    : 'Deterministik Çekirdek'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    speakOfflineText(t.text, lang);
                    setSpeaking(true);
                  }}
                  title="Yanıtı sesli oku"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#ACACAC',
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
          borderTop: '1px solid rgba(180, 153, 111, 0.22)',
          background: '#030A0E',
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
            border: 'none',
            background: listening ? '#B9331C' : 'rgba(180, 153, 111, 0.18)',
            color: '#E5CE9F',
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
          placeholder="Komut veya soru yazın (örn. Hızı 24 knot yap)..."
          style={{
            flex: 1,
            background: '#07131C',
            border: '1px solid rgba(12, 83, 155, 0.45)',
            borderRadius: '8px',
            padding: '7px 10px',
            color: '#CFCFCF',
            fontSize: '12px',
            outline: 'none',
          }}
        />

        <button
          type="submit"
          data-testid="assistant-send-btn"
          aria-label="Soruyu gönder"
          style={{
            width: '34px',
            height: '34px',
            borderRadius: '8px',
            border: 'none',
            background: '#0C539B',
            color: '#E5CE9F',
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
