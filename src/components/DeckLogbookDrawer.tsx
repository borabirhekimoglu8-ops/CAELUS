import React, { useState } from 'react';
import { Mic, ShieldCheck, Download, PlusCircle, Wind, Anchor, Lock, MapPin } from 'lucide-react';
import {
  exportEd25519DeckLogJson,
  verifyEd25519DeckLogChain,
  type Ed25519DeckLogEntry,
} from '../voice/OfflineVoiceDeckLogbook';
import {
  captureLiveMicrophonePcm16k,
  getActiveVoiceEngineDisplayLabel,
  processOfflineVoicePcm16k,
  resolveCurrentVoicePipelineStatus,
} from '../voice/whisperWorkerBridge';
import { useCarbonDaemonStore } from '../modules/carbonDaemonStore';
import { useI18n, type CaelusLocale } from '../i18n';

interface DeckLogbookDrawerProps {
  entries: Ed25519DeckLogEntry[];
  onAddEntry: (rawTranscript: string) => Promise<void>;
}

const DECK_LOG_UI: Record<
  CaelusLocale,
  {
    integrityWarning: string;
    offlineBadge: string;
    signedJsonBtn: string;
    addSectionTitle: string;
    micTitle: string;
    inputPlaceholder: string;
    signBtn: string;
    addedStatus: string;
    voiceAddedStatus: string;
    voiceUnavailableStatus: string;
    enginePrefix: string;
    templatesToggle: string;
    quickSamples: string[];
    emptyState: string;
  }
> = {
  tr: {
    integrityWarning: 'Bütünlük Uyarısı',
    offlineBadge: 'Bağlantısız çalışır',
    signedJsonBtn: 'İmzalı JSON',
    addSectionTitle: 'SESLİ VEYA YAZILI OPERASYONEL NOT EKLE (ED25519)',
    micTitle: 'Çevrimdışı sesli seyir notu kaydet',
    inputPlaceholder: 'Örn. 08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD',
    signBtn: 'İmzala',
    addedStatus: 'Seyir defterine koordinat, hava ve Ed25519 imzalı kayıt eklendi.',
    voiceAddedStatus: 'Sesli not işlenerek Ed25519 imzalı seyir defterine yazıldı.',
    voiceUnavailableStatus:
      'Mikrofon veya konuşma tanıma bu tarayıcıda kapalı; notu metin alanına yazıp İmzala düğmesine basın.',
    enginePrefix: 'Ses Motoru:',
    templatesToggle: 'Standart Seyir Şablonları',
    quickSamples: [
      '08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD',
      '09:15 mendirek çıkışı avira, görüş 10 deniz mili, dalga 0.9 m',
      '10:04 Samos Vathy rıhtım 2 yanaşma tamamlandı, gümrük ekibi güvertede',
    ],
    emptyState: 'Henüz kayıt yok. İlk notu yukarıdan yazın veya mikrofonla dikte edin.',
  },
  en: {
    integrityWarning: 'Integrity Warning',
    offlineBadge: 'Works without a connection',
    signedJsonBtn: 'Signed JSON',
    addSectionTitle: 'ADD VOICE OR TEXT OPERATIONAL LOG ENTRY (ED25519)',
    micTitle: 'Record offline voice deck log note',
    inputPlaceholder: 'e.g. 08:42 berth 3 all fast, wind 22 kt NE',
    signBtn: 'Sign',
    addedStatus: 'Entry added with coordinates, weather, and Ed25519 signature.',
    voiceAddedStatus: 'Voice dictation processed and signed into the deck logbook.',
    voiceUnavailableStatus:
      'Microphone or speech recognition is unavailable here; enter the log note manually and click Sign.',
    enginePrefix: 'Voice Engine:',
    templatesToggle: 'Standard Deck Templates',
    quickSamples: [
      '08:42 berth 3 all fast, wind 22 kt NE',
      '09:15 breakwater departure cast off, visibility 10 NM, wave 0.9 m',
      '10:04 Samos Vathy berth 2 mooring completed, customs boarding',
    ],
    emptyState: 'No entries yet. Type the first note above or dictate it with the microphone.',
  },
  el: {
    integrityWarning: 'Προειδοποίηση Ακεραιότητας',
    offlineBadge: 'Λειτουργεί χωρίς σύνδεση',
    signedJsonBtn: 'Υπογεγραμμένο JSON',
    addSectionTitle: 'ΠΡΟΣΘΗΚΗ ΦΩΝΗΤΙΚΗΣ Ή ΓΡΑΠΤΗΣ ΚΑΤΑΧΩΡΗΣΗΣ (ED25519)',
    micTitle: 'Εγγραφή φωνητικής σημείωσης ημερολογίου',
    inputPlaceholder: 'π.χ. 08:42 προβλήτα 3 πρόσδεση, άνεμος 22 kt ΒΑ',
    signBtn: 'Υπογραφή',
    addedStatus: 'Η καταχώρηση προστέθηκε με συντεταγμένες, καιρό και υπογραφή Ed25519.',
    voiceAddedStatus: 'Η φωνητική σημείωση καταχωρήθηκε με υπογραφή Ed25519.',
    voiceUnavailableStatus:
      'Η αναγνώριση ομιλίας δεν είναι διαθέσιμη· πληκτρολογήστε τη σημείωση και πατήστε Υπογραφή.',
    enginePrefix: 'Μηχανή Φωνής:',
    templatesToggle: 'Πρότυπα Ημερολογίου',
    quickSamples: [
      '08:42 berth 3 all fast, wind 22 kt NE',
      '09:15 departure breakwater, visibility 10 NM, wave 0.9 m',
    ],
    emptyState: 'Δεν υπάρχουν ακόμη καταχωρήσεις. Γράψτε την πρώτη σημείωση παραπάνω ή υπαγορεύστε την με το μικρόφωνο.',
  },
  fr: {
    integrityWarning: 'Alerte d’intégrité',
    offlineBadge: 'Fonctionne sans connexion',
    signedJsonBtn: 'JSON signé',
    addSectionTitle: 'AJOUTER UNE ENTRÉE VOCALE OU TEXTE (ED25519)',
    micTitle: 'Dicter une note au journal de passerelle',
    inputPlaceholder: 'ex. 08:42 quai 3 amarré, vent 22 nd NE',
    signBtn: 'Signer',
    addedStatus: 'Entrée ajoutée avec coordonnées, météo et signature Ed25519.',
    voiceAddedStatus: 'Dictée vocale traitée et signée au journal de passerelle.',
    voiceUnavailableStatus:
      'Microphone ou reconnaissance vocale indisponible ; saisissez la note et cliquez sur Signer.',
    enginePrefix: 'Moteur vocal :',
    templatesToggle: 'Modèles de journal',
    quickSamples: [
      '08:42 berth 3 all fast, wind 22 kt NE',
      '09:15 departure breakwater, visibility 10 NM, wave 0.9 m',
    ],
    emptyState: 'Aucune entrée pour l’instant. Saisissez la première note ci-dessus ou dictez-la au micro.',
  },
};

export const DeckLogbookDrawer: React.FC<DeckLogbookDrawerProps> = ({
  entries,
  onAddEntry,
}) => {
  const { locale, speechLang, t } = useI18n();
  useCarbonDaemonStore();
  const ui = DECK_LOG_UI[locale] ?? DECK_LOG_UI.tr;
  const [noteInput, setNoteInput] = useState('');
  const [recording, setRecording] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [showTemplates, setShowTemplates] = useState(false);

  const voiceStatus = resolveCurrentVoicePipelineStatus();
  const engineLabel = getActiveVoiceEngineDisplayLabel(voiceStatus.activeEngine, locale);
  const chainCheck = verifyEd25519DeckLogChain(entries);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    await onAddEntry(noteInput.trim());
    setNoteInput('');
    setStatusMsg(ui.addedStatus);
  };

  const handleVoiceMic = async () => {
    if (recording) {
      setRecording(false);
      return;
    }

    if (voiceStatus.daemonConnected || voiceStatus.browserWasmLoaded) {
      setRecording(true);
      const pcm = await captureLiveMicrophonePcm16k(2200);
      setRecording(false);
      if (pcm && pcm.length > 0) {
        const res = await processOfflineVoicePcm16k({ samples: pcm, lang: locale });
        if (res.transcript && res.transcript.trim()) {
          await onAddEntry(res.transcript.trim());
          setStatusMsg(`${ui.voiceAddedStatus} (${res.estimatedSnrDb ?? 0} dB)`);
          return;
        }
      }
    }

    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (typeof SpeechRec === 'function') {
      try {
        const rec = new (SpeechRec as new () => {
          lang: string;
          interimResults: boolean;
          onresult: (ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void;
          onerror: () => void;
          onend: () => void;
          start: () => void;
        })();
        rec.lang = speechLang;
        rec.interimResults = false;
        setRecording(true);
        rec.onresult = async (ev) => {
          const transcript = ev?.results?.[0]?.[0]?.transcript || '';
          setRecording(false);
          if (transcript.trim()) {
            await onAddEntry(transcript.trim());
            setStatusMsg(ui.voiceAddedStatus);
          }
        };
        rec.onerror = () => setRecording(false);
        rec.onend = () => setRecording(false);
        rec.start();
        return;
      } catch {
        setRecording(false);
      }
    }

    setStatusMsg(ui.voiceUnavailableStatus);
  };

  const handleExportSignedJson = () => {
    const json = exportEd25519DeckLogJson(entries);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CAELUS_Ed25519_Seyir_Defteri_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div data-testid="deck-logbook-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Zincir Bütünlük & Ed25519 İmzalı JSON Başlığı */}
      <div
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: `1px solid ${chainCheck.allValid ? 'rgba(56, 189, 248, 0.25)' : 'rgba(248, 113, 113, 0.55)'}`,
          borderRadius: '11px',
          padding: '12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <ShieldCheck size={17} color={chainCheck.allValid ? '#34D399' : '#F87171'} />
          <div>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#F1F5F9' }}>
              {chainCheck.allValid ? t('wave2.ed25519Verified') : ui.integrityWarning}
            </div>
            <div style={{ fontSize: '12px', color: '#94A3B8' }}>
              {`${chainCheck.checkedCount} ${t('wave2.ed25519Badge')} • ${ui.offlineBadge}`}
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="export-signed-logbook-btn"
          onClick={handleExportSignedJson}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            background: 'rgba(11, 20, 38, 0.84)',
            border: '1px solid var(--caelus-border-strong)',
            color: '#F1F5F9',
            borderRadius: '7px',
            padding: '6px 10px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <Download size={13} color="#38BDF8" />
          <span>{ui.signedJsonBtn}</span>
        </button>
      </div>

      {/* Sesli / Yazılı Operasyonel Not Girişi */}
      <form
        onSubmit={handleSubmit}
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '11px',
          padding: '12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#38BDF8' }}>
            {ui.addSectionTitle}
          </span>
          <span style={{ fontSize: '12px', color: '#94A3B8' }}>
            {`${ui.enginePrefix} ${engineLabel}`}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            data-testid="logbook-voice-btn"
            onClick={() => void handleVoiceMic()}
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '8px',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              background: recording ? 'rgba(239, 68, 68, 0.85)' : 'var(--caelus-accent-btn-gradient)',
              color: '#F8FAFC',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
            title={ui.micTitle}
          >
            <Mic size={16} />
          </button>
          <input
            type="text"
            data-testid="logbook-note-input"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder={ui.inputPlaceholder}
            style={{
              flex: 1,
              background: 'rgba(7, 13, 25, 0.88)',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '8px',
              padding: '8px 10px',
              color: '#F1F5F9',
              fontSize: '12px',
              outline: 'none',
            }}
          />
          <button
            type="submit"
            data-testid="logbook-submit-btn"
            style={{
              padding: '0 11px',
              borderRadius: '8px',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              background: 'var(--caelus-accent-btn-gradient)',
              color: '#F8FAFC',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <PlusCircle size={13} />
            <span>{ui.signBtn}</span>
          </button>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowTemplates((v) => !v)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#7DD3FC',
              fontSize: '12px',
              cursor: 'pointer',
              padding: 0,
              textDecoration: 'underline',
            }}
          >
            {ui.templatesToggle}
          </button>
          {showTemplates && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '6px' }}>
              {ui.quickSamples.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setNoteInput(sample)}
                  style={{
                    background: 'rgba(11, 20, 38, 0.84)',
                    border: '1px solid var(--caelus-border-subtle)',
                    borderRadius: '6px',
                    padding: '4px 8px',
                    color: '#CBD5E1',
                    fontSize: '12px',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  {sample}
                </button>
              ))}
            </div>
          )}
        </div>

        {statusMsg && (
          <div style={{ fontSize: '12px', color: '#34D399' }}>{statusMsg}</div>
        )}
      </form>

      {/* Resmi Ed25519 İmzalı Seyir & Olay Defteri Satırları */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {entries.length === 0 && (
          <div
            data-testid="deck-logbook-empty-state"
            style={{ fontSize: '12px', color: '#94A3B8', padding: '10px 2px', lineHeight: 1.5 }}
          >
            {ui.emptyState}
          </div>
        )}
        {entries.map((entry) => (
          <div
            key={entry.id}
            data-testid="deck-logbook-entry"
            style={{
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid var(--caelus-border-subtle)',
              borderLeft: '3px solid #38BDF8',
              borderRadius: '9px',
              padding: '10px 12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Anchor size={12} color="#38BDF8" />
                <span>{`#${entry.sequenceNumber} • ${entry.eventTimeLocal} • ${entry.category}`}</span>
              </span>
              <span
                style={{
                  fontSize: '12px',
                  fontFamily: 'JetBrains Mono, monospace',
                  color: '#38BDF8',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
              >
                <Lock size={10} />
                {entry.shortSignature}
              </span>
            </div>

            <div style={{ fontSize: '12px', color: '#E2E8F0', marginTop: '6px', lineHeight: 1.48 }}>
              {entry.officialLogRowTr}
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '8px',
                marginTop: '7px',
                fontSize: '12px',
                color: '#94A3B8',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: '#CBD5E1' }}>
                <MapPin size={10} color="#38BDF8" /> {entry.coordinates.formattedDms}
              </span>
              {entry.windSummary && (
                <span style={{ color: '#CBD5E1', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <Wind size={11} color="#38BDF8" /> {entry.windSummary}
                </span>
              )}
              <span>{`IMO ${entry.vesselImo} • ${entry.corridorCode}`}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
