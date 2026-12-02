import React, { useState } from 'react';
import { Languages, Copy, Check, FileUp, AlertTriangle, Mail } from 'lucide-react';
import {
  SAMPLE_MARITIME_EMAILS,
  translateAndExtractCorrespondence,
  type TranslatedCorrespondenceResult,
} from '../operations/correspondenceTranslator';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';

interface CorrespondenceTranslatorDrawerProps {
  vessel: VerifiedImoVessel | null;
  route: ComputedSeaRoute;
  latestResult: TranslatedCorrespondenceResult | null;
  onResultReady: (res: TranslatedCorrespondenceResult) => void;
}

export const CorrespondenceTranslatorDrawer: React.FC<CorrespondenceTranslatorDrawerProps> = ({
  vessel,
  route,
  latestResult,
  onResultReady,
}) => {
  const [rawEmail, setRawEmail] = useState('');
  const [copied, setCopied] = useState(false);

  const vesselLabel = vessel ? `${vessel.name} (IMO ${vessel.imo})` : undefined;
  const corridorLabel = `${route.origin.name} (${route.origin.unlocode}) – ${route.destination.name} (${route.destination.unlocode})`;

  const runAnalysis = (text: string, filename = 'yapıştırılan-yazışma.eml') => {
    if (!text.trim()) return;
    const res = translateAndExtractCorrespondence({
      rawText: text,
      filename,
      activeVesselLabel: vesselLabel,
      activeCorridorLabel: corridorLabel,
    });
    onResultReady(res);
  };

  const handleUploadEmailFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = typeof file.text === 'function' ? await file.text() : '';
    setRawEmail(text);
    runAnalysis(text, file.name);
  };

  const handleCopyReply = async () => {
    if (!latestResult) return;
    const full = `Subject: ${latestResult.diplomaticReplySubject}\n\n${latestResult.diplomaticReplyBody}`;
    try {
      await navigator.clipboard?.writeText(full);
    } catch {
      // Kısıtlı ortamda sessiz
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div data-testid="correspondence-translator-drawer" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Üst Hızlı Örnek EN / EL / FR E-posta Seçici & Dosya Yükleme */}
      <div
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Languages size={15} color="#38BDF8" />
            <span>EN / EL / FR Yazışma Çözümleyici</span>
          </span>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              background: 'rgba(56, 189, 248, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              borderRadius: '6px',
              padding: '4px 8px',
              color: '#7DD3FC',
              fontSize: '10.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <FileUp size={12} />
            <span>.EML / .TXT Seç</span>
            <input
              type="file"
              accept=".eml,.msg,.txt"
              onChange={handleUploadEmailFile}
              style={{ display: 'none' }}
            />
          </label>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          {SAMPLE_MARITIME_EMAILS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              data-testid={`correspondence-sample-${sample.lang}`}
              onClick={() => {
                setRawEmail(sample.rawContent);
                runAnalysis(sample.rawContent, sample.filename);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid var(--caelus-border-subtle)',
                borderRadius: '7px',
                padding: '7px 10px',
                color: '#F1F5F9',
                fontSize: '11px',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Mail size={12} color="#38BDF8" />
                <span>{sample.labelTr}</span>
              </span>
              <span style={{ color: '#38BDF8', fontWeight: 600 }}>Çözümle →</span>
            </button>
          ))}
        </div>

        <textarea
          rows={4}
          data-testid="correspondence-textarea"
          value={rawEmail}
          onChange={(e) => setRawEmail(e.target.value)}
          placeholder="İngilizce, Yunanca veya Fransızca liman/acente/klas e-postasını yapıştırın veya pencereye sürükleyip bırakın..."
          style={{
            background: 'rgba(7, 13, 25, 0.88)',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '8px',
            padding: '8px 10px',
            color: '#F1F5F9',
            fontSize: '11.5px',
            resize: 'vertical',
          }}
        />

        <button
          type="button"
          data-testid="correspondence-analyze-btn"
          onClick={() => runAnalysis(rawEmail)}
          style={{
            background: 'var(--caelus-accent-btn-gradient)',
            color: '#F8FAFC',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            borderRadius: '8px',
            padding: '8px 12px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Türkçe Özet + Aksiyon + Diplomatik Yanıt Üret
        </button>
      </div>

      {/* Analiz Sonucu */}
      {latestResult && (
        <div data-testid="correspondence-result-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* 1. Türkçe Yönetici Özeti */}
          <div
            style={{
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '10px',
              padding: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
                1. Türkçe Yönetici Özeti
              </span>
              <span style={{ fontSize: '10px', color: '#38BDF8', fontWeight: 600 }}>
                {latestResult.detectedLanguageLabelTr} • {latestResult.senderRoleTr}
              </span>
            </div>
            <p style={{ fontSize: '11.5px', color: '#CBD5E1', margin: 0, lineHeight: 1.55 }}>
              {latestResult.turkishExecutiveSummary}
            </p>
          </div>

          {/* 2. Kritik Hukuki & Operasyonel Aksiyon Maddeleri */}
          <div
            style={{
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '10px',
              padding: '12px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangle size={14} color="#F87171" />
              <span>2. Kritik Hukuki ve Operasyonel Aksiyonlar ({latestResult.actionItems.length})</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              {latestResult.actionItems.map((act) => (
                <div
                  key={act.id}
                  style={{
                    background: 'rgba(11, 20, 38, 0.84)',
                    borderLeft: `3px solid ${act.priority === 'Kritik' ? '#F87171' : '#38BDF8'}`,
                    borderRadius: '7px',
                    padding: '8px 10px',
                    fontSize: '11px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#F1F5F9', fontWeight: 700 }}>
                    <span>{act.category} • {act.priority}</span>
                    <span style={{ color: '#38BDF8' }}>{act.deadlineTr}</span>
                  </div>
                  <div style={{ color: '#CBD5E1', marginTop: '3px', lineHeight: 1.45 }}>{act.actionTr}</div>
                  <div style={{ color: '#94A3B8', fontSize: '10px', marginTop: '3px' }}>
                    Sorumlu: {act.ownerRoleTr}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Aynı Dilde Diplomatik Yanıt Taslağı */}
          <div
            style={{
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '10px',
              padding: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
                3. Diplomatik Yanıt Taslağı ({latestResult.diplomaticReplyLang.toUpperCase()})
              </span>
              <button
                type="button"
                onClick={handleCopyReply}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: 'var(--caelus-accent-btn-gradient)',
                  color: '#F8FAFC',
                  border: '1px solid rgba(56, 189, 248, 0.45)',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  fontSize: '10.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? 'Kopyalandı' : 'Yanıtı Kopyala'}</span>
              </button>
            </div>
            <div style={{ fontSize: '11px', color: '#38BDF8', marginBottom: '6px', fontWeight: 600 }}>
              Konu: {latestResult.diplomaticReplySubject}
            </div>
            <pre
              style={{
                margin: 0,
                whiteSpace: 'pre-wrap',
                fontFamily: "'Inter', sans-serif",
                fontSize: '11px',
                lineHeight: 1.5,
                color: '#E2E8F0',
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid var(--caelus-border-subtle)',
                padding: '9px 10px',
                borderRadius: '7px',
              }}
            >
              {latestResult.diplomaticReplyBody}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
