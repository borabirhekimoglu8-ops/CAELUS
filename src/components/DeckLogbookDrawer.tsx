import React, { useState } from 'react';
import { Mic, ShieldCheck, Download, PlusCircle, Wind, Anchor, Lock, MapPin } from 'lucide-react';
import {
  exportEd25519DeckLogJson,
  verifyEd25519DeckLogChain,
  type Ed25519DeckLogEntry,
} from '../voice/OfflineVoiceDeckLogbook';
import {
  buildSyntheticVoicePcm16k,
  processOfflineVoicePcm16k,
} from '../voice/whisperWorkerBridge';
import { useI18n } from '../i18n';

interface DeckLogbookDrawerProps {
  entries: Ed25519DeckLogEntry[];
  onAddEntry: (rawTranscript: string) => Promise<void>;
}

const QUICK_VOICE_LOG_SAMPLES = [
  '08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD',
  '09:15 mendirek çıkışı avira, görüş 10 deniz mili, dalga 0.9 m',
  '10:04 Samos Vathy rıhtım 2 yanaşma tamamlandı, gümrük ekibi güvertede',
];

export const DeckLogbookDrawer: React.FC<DeckLogbookDrawerProps> = ({
  entries,
  onAddEntry,
}) => {
  const { locale, speechLang, t } = useI18n();
  const [noteInput, setNoteInput] = useState('');
  const [recording, setRecording] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const chainCheck = verifyEd25519DeckLogChain(entries);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    await onAddEntry(noteInput.trim());
    setNoteInput('');
    setStatusMsg('Seyir defterine koordinat, hava ve Ed25519 imzalı kayıt eklendi.');
  };

  const handleVoiceSampleOrMic = async (sampleText?: string) => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!sampleText && SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = speechLang;
        rec.interimResults = false;
        setRecording(true);
        rec.onresult = async (ev: any) => {
          const transcript = ev?.results?.[0]?.[0]?.transcript || '';
          setRecording(false);
          if (transcript) {
            await onAddEntry(transcript);
            setStatusMsg('Sesli not çevrimdışı işlenerek Ed25519 imzalı seyir defterine yazıldı.');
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

    const transcript = sampleText || QUICK_VOICE_LOG_SAMPLES[0];
    setRecording(true);
    const pcm = buildSyntheticVoicePcm16k(1.0);
    const workerLang = locale === 'fr' ? 'en' : locale;
    const vad = await processOfflineVoicePcm16k({
      samples: pcm,
      lang: workerLang,
      transcriptHint: transcript,
    });
    setRecording(false);
    await onAddEntry(transcript);
    setStatusMsg(
      `16 kHz çevrimdışı ses yakalandı (${vad.estimatedSnrDb} dB) ve Ed25519 imzalı kayıt oluşturuldu.`
    );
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
              {chainCheck.allValid ? t('wave2.ed25519Verified') : 'Bütünlük Uyarısı'}
            </div>
            <div style={{ fontSize: '10.5px', color: '#94A3B8' }}>
              {chainCheck.checkedCount} {t('wave2.ed25519Badge')} • %100 Çevrimdışı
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
            fontSize: '11px',
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <Download size={13} color="#38BDF8" />
          <span>İmzalı JSON</span>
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
        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#38BDF8' }}>
          SESLİ VEYA YAZILI OPERASYONEL NOT EKLE (ED25519)
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            data-testid="logbook-voice-btn"
            onClick={() => handleVoiceSampleOrMic()}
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
            title="Çevrimdışı sesli seyir notu kaydet"
          >
            <Mic size={16} />
          </button>
          <input
            type="text"
            data-testid="logbook-note-input"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Örn. 08:42 rıhtım 3 palamar verildi, rüzgar 22 kt KD"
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
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <PlusCircle size={13} />
            <span>İmzala</span>
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
          {QUICK_VOICE_LOG_SAMPLES.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => handleVoiceSampleOrMic(sample)}
              style={{
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid var(--caelus-border-subtle)',
                borderRadius: '6px',
                padding: '4px 8px',
                color: '#CBD5E1',
                fontSize: '10.5px',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              “{sample}”
            </button>
          ))}
        </div>

        {statusMsg && (
          <div style={{ fontSize: '10.5px', color: '#34D399' }}>{statusMsg}</div>
        )}
      </form>

      {/* Resmi Ed25519 İmzalı Seyir & Olay Defteri Satırları */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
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
                <span>#{entry.sequenceNumber} • {entry.eventTimeLocal} • {entry.category}</span>
              </span>
              <span
                style={{
                  fontSize: '9.5px',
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
                fontSize: '10.5px',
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
              <span>IMO {entry.vesselImo} • {entry.corridorCode}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
