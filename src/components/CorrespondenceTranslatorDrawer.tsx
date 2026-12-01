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
          background: '#030A0E',
          border: '1px solid rgba(180, 153, 111, 0.28)',
          borderRadius: '11px',
          padding: '12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#E5CE9F', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Languages size={15} color="#B4996F" />
            <span>EN / EL / FR Yazışma Çözümleyici</span>
          </span>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              background: 'rgba(12, 83, 155, 0.25)',
              border: '1px solid rgba(229, 206, 159, 0.4)',
              borderRadius: '6px',
              padding: '4px 8px',
              color: '#E5CE9F',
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
                background: '#07131C',
                border: '1px solid rgba(180, 153, 111, 0.22)',
                borderRadius: '7px',
                padding: '7px 10px',
                color: '#CFCFCF',
                fontSize: '11px',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Mail size={12} color="#B4996F" />
                <span>{sample.labelTr}</span>
              </span>
              <span style={{ color: '#E5CE9F', fontWeight: 600 }}>Çözümle →</span>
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
            background: '#07131C',
            border: '1px solid rgba(12, 83, 155, 0.45)',
            borderRadius: '8px',
            padding: '8px 10px',
            color: '#CFCFCF',
            fontSize: '11.5px',
            resize: 'vertical',
          }}
        />

        <button
          type="button"
          data-testid="correspondence-analyze-btn"
          onClick={() => runAnalysis(rawEmail)}
          style={{
            background: '#0C539B',
            color: '#E5CE9F',
            border: 'none',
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
              background: '#030A0E',
              border: '1px solid rgba(12, 83, 155, 0.5)',
              borderRadius: '10px',
              padding: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#E5CE9F' }}>
                1. Türkçe Yönetici Özeti
              </span>
              <span style={{ fontSize: '10px', color: '#B4996F', fontWeight: 600 }}>
                {latestResult.detectedLanguageLabelTr} • {latestResult.senderRoleTr}
              </span>
            </div>
            <p style={{ fontSize: '11.5px', color: '#CFCFCF', margin: 0, lineHeight: 1.55 }}>
              {latestResult.turkishExecutiveSummary}
            </p>
          </div>

          {/* 2. Kritik Hukuki & Operasyonel Aksiyon Maddeleri */}
          <div
            style={{
              background: '#030A0E',
              border: '1px solid rgba(180, 153, 111, 0.28)',
              borderRadius: '10px',
              padding: '12px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#E5CE9F', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangle size={14} color="#B9331C" />
              <span>2. Kritik Hukuki ve Operasyonel Aksiyonlar ({latestResult.actionItems.length})</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              {latestResult.actionItems.map((act) => (
                <div
                  key={act.id}
                  style={{
                    background: '#07131C',
                    borderLeft: `3px solid ${act.priority === 'Kritik' ? '#B9331C' : act.priority === 'Yüksek' ? '#B4996F' : '#0C539B'}`,
                    borderRadius: '7px',
                    padding: '8px 10px',
                    fontSize: '11px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#E5CE9F', fontWeight: 700 }}>
                    <span>{act.category} • {act.priority}</span>
                    <span style={{ color: '#B4996F' }}>{act.deadlineTr}</span>
                  </div>
                  <div style={{ color: '#CFCFCF', marginTop: '3px', lineHeight: 1.45 }}>{act.actionTr}</div>
                  <div style={{ color: '#ACACAC', fontSize: '10px', marginTop: '3px' }}>
                    Sorumlu: {act.ownerRoleTr}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Aynı Dilde Diplomatik Yanıt Taslağı */}
          <div
            style={{
              background: '#030A0E',
              border: '1px solid rgba(180, 153, 111, 0.34)',
              borderRadius: '10px',
              padding: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#E5CE9F' }}>
                3. Diplomatik Yanıt Taslağı ({latestResult.diplomaticReplyLang.toUpperCase()})
              </span>
              <button
                type="button"
                onClick={handleCopyReply}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: '#0C539B',
                  color: '#E5CE9F',
                  border: 'none',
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
            <div style={{ fontSize: '11px', color: '#B4996F', marginBottom: '6px', fontWeight: 600 }}>
              Konu: {latestResult.diplomaticReplySubject}
            </div>
            <pre
              style={{
                margin: 0,
                whiteSpace: 'pre-wrap',
                fontFamily: "'Inter', sans-serif",
                fontSize: '11px',
                lineHeight: 1.5,
                color: '#CFCFCF',
                background: '#07131C',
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
