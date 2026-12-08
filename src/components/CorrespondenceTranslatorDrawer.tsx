import React, { useState } from 'react';
import { Languages, Copy, Check, FileUp, AlertTriangle, Mail, FolderOpen } from 'lucide-react';
import {
  SAMPLE_MARITIME_EMAILS,
  translateCorrespondenceAsync,
  type CorrespondenceEngineUsed,
  type TranslatedCorrespondenceResult,
} from '../operations/correspondenceTranslator';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { useI18n, type CaelusLocale } from '../i18n';

interface CorrespondenceTranslatorDrawerProps {
  vessel: VerifiedImoVessel | null;
  route: ComputedSeaRoute;
  latestResult: TranslatedCorrespondenceResult | null;
  onResultReady: (res: TranslatedCorrespondenceResult) => void;
}

const CORR_UI: Record<
  CaelusLocale,
  {
    headerTitle: string;
    selectFileBtn: string;
    loadSampleBtn: string;
    hideSampleBtn: string;
    analyzeSampleLabel: string;
    textareaPlaceholder: string;
    analyzeBtn: string;
    analyzingBtn: string;
    summaryTitle: string;
    deadlinesLabel: string;
    amountsLabel: string;
    actionsTitle: string;
    ownerPrefix: string;
    replyTitle: string;
    copiedBtn: string;
    copyBtn: string;
    subjectPrefix: string;
    engineLabels: Record<CorrespondenceEngineUsed, string>;
  }
> = {
  tr: {
    headerTitle: 'EN / EL / FR Yazışma Çözümleyici',
    selectFileBtn: '.EML / .TXT Seç',
    loadSampleBtn: 'Örnek Yükle',
    hideSampleBtn: 'Örnekleri Gizle',
    analyzeSampleLabel: 'Çözümle →',
    textareaPlaceholder:
      'İngilizce, Yunanca veya Fransızca liman/acente/klas e-postasını yapıştırın veya .EML/.TXT dosyası seçin...',
    analyzeBtn: 'Türkçe Özet + Aksiyon + Diplomatik Yanıt Üret',
    analyzingBtn: 'Yazışma analiz ediliyor...',
    summaryTitle: '1. Türkçe Yönetici Özeti',
    deadlinesLabel: 'Son Tarihler:',
    amountsLabel: 'Tutarlar:',
    actionsTitle: '2. Kritik Hukuki ve Operasyonel Aksiyonlar',
    ownerPrefix: 'Sorumlu:',
    replyTitle: '3. Diplomatik Yanıt Taslağı',
    copiedBtn: 'Kopyalandı',
    copyBtn: 'Yanıtı Kopyala',
    subjectPrefix: 'Konu:',
    engineLabels: {
      carbon_daemon: 'Yerel İstasyon Çevirmeni',
      local_slm_ollama: 'Yerel Dil Çevirmeni (Ollama)',
      local_slm_llamacpp: 'Yerel Dil Çevirmeni (llama.cpp)',
      cloudflare_edge: 'Uç Nokta Çevirmeni',
      deterministic_glossary: 'Çevrimdışı Denizcilik Sözlüğü',
    },
  },
  en: {
    headerTitle: 'EN / EL / FR Correspondence Analyzer',
    selectFileBtn: 'Select .EML / .TXT',
    loadSampleBtn: 'Load Sample',
    hideSampleBtn: 'Hide Samples',
    analyzeSampleLabel: 'Analyze →',
    textareaPlaceholder:
      'Paste an English, Greek, or French port/agency/class email or upload an .EML/.TXT file...',
    analyzeBtn: 'Generate Executive Summary + Actions + Diplomatic Reply',
    analyzingBtn: 'Analyzing correspondence...',
    summaryTitle: '1. Executive Summary',
    deadlinesLabel: 'Deadlines:',
    amountsLabel: 'Amounts:',
    actionsTitle: '2. Critical Legal & Operational Actions',
    ownerPrefix: 'Owner:',
    replyTitle: '3. Diplomatic Reply Draft',
    copiedBtn: 'Copied',
    copyBtn: 'Copy Reply',
    subjectPrefix: 'Subject:',
    engineLabels: {
      carbon_daemon: 'Local Station Translator',
      local_slm_ollama: 'Local Translator (Ollama)',
      local_slm_llamacpp: 'Local Translator (llama.cpp)',
      cloudflare_edge: 'Edge Translator',
      deterministic_glossary: 'Offline Maritime Glossary',
    },
  },
  el: {
    headerTitle: 'Αναλυτής Αλληλογραφίας EN / EL / FR',
    selectFileBtn: 'Επιλογή .EML / .TXT',
    loadSampleBtn: 'Φόρτωση Δείγματος',
    hideSampleBtn: 'Απόκρυψη Δειγμάτων',
    analyzeSampleLabel: 'Ανάλυση →',
    textareaPlaceholder:
      'Επικολλήστε μήνυμα λιμένα, πράκτορα ή νηογνώμονα (EN/EL/FR) ή επιλέξτε αρχείο .EML/.TXT...',
    analyzeBtn: 'Παραγωγή Σύνοψης + Ενεργειών + Διπλωματικής Απάντησης',
    analyzingBtn: 'Ανάλυση αλληλογραφίας...',
    summaryTitle: '1. Διοικητική Σύνοψη',
    deadlinesLabel: 'Προθεσμίες:',
    amountsLabel: 'Ποσά:',
    actionsTitle: '2. Κρίσιμες Νομικές & Επιχειρησιακές Ενέργειες',
    ownerPrefix: 'Υπεύθυνος:',
    replyTitle: '3. Προσχέδιο Διπλωματικής Απάντησης',
    copiedBtn: 'Αντιγράφηκε',
    copyBtn: 'Αντιγραφή Απάντησης',
    subjectPrefix: 'Θέμα:',
    engineLabels: {
      carbon_daemon: 'Τοπικός Μεταφραστής Σταθμού',
      local_slm_ollama: 'Τοπικός Μεταφραστής (Ollama)',
      local_slm_llamacpp: 'Τοπικός Μεταφραστής (llama.cpp)',
      cloudflare_edge: 'Μεταφραστής Edge',
      deterministic_glossary: 'Ναυτιλιακό Γλωσσάρι Εκτός Σύνδεσης',
    },
  },
  fr: {
    headerTitle: 'Analyseur de Correspondance EN / EL / FR',
    selectFileBtn: 'Choisir .EML / .TXT',
    loadSampleBtn: 'Charger Exemple',
    hideSampleBtn: 'Masquer Exemples',
    analyzeSampleLabel: 'Analyser →',
    textareaPlaceholder:
      'Collez un courriel portuaire, agent ou classe (EN/EL/FR) ou importez un fichier .EML/.TXT...',
    analyzeBtn: 'Générer Synthèse + Actions + Réponse Diplomatique',
    analyzingBtn: 'Analyse en cours...',
    summaryTitle: '1. Synthèse Exécutive',
    deadlinesLabel: 'Échéances :',
    amountsLabel: 'Montants :',
    actionsTitle: '2. Actions Juridiques & Opérationnelles Critiques',
    ownerPrefix: 'Responsable :',
    replyTitle: '3. Projet de Réponse Diplomatique',
    copiedBtn: 'Copié',
    copyBtn: 'Copier la réponse',
    subjectPrefix: 'Objet :',
    engineLabels: {
      carbon_daemon: 'Traducteur Station Locale',
      local_slm_ollama: 'Traducteur Local (Ollama)',
      local_slm_llamacpp: 'Traducteur Local (llama.cpp)',
      cloudflare_edge: 'Traducteur Edge',
      deterministic_glossary: 'Glossaire Maritime Hors Ligne',
    },
  },
};

export const CorrespondenceTranslatorDrawer: React.FC<CorrespondenceTranslatorDrawerProps> = ({
  vessel,
  route,
  latestResult,
  onResultReady,
}) => {
  const { locale } = useI18n();
  const ui = CORR_UI[locale] ?? CORR_UI.en;
  const [rawEmail, setRawEmail] = useState('');
  const [copied, setCopied] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [showSamples, setShowSamples] = useState(false);

  const vesselLabel = vessel ? `${vessel.name} (IMO ${vessel.imo})` : undefined;
  const corridorLabel = `${route.origin.name} (${route.origin.unlocode}) – ${route.destination.name} (${route.destination.unlocode})`;

  const runAnalysis = async (
    text: string,
    filename = locale === 'tr' ? 'yapıştırılan-yazışma.eml' : 'pasted-correspondence.eml'
  ) => {
    if (!text.trim()) return;
    setAnalyzing(true);
    try {
      const res = await translateCorrespondenceAsync({
        rawText: text,
        filename,
        activeVesselLabel: vesselLabel,
        activeVesselImo: vessel?.imo,
        activeVesselDraftM: vessel?.draftMeters,
        activeVesselPax: vessel?.paxCapacity,
        activeCorridorLabel: corridorLabel,
        destinationUnlocode: route.destination.unlocode,
      });
      onResultReady(res);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleUploadEmailFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = typeof file.text === 'function' ? await file.text() : '';
    setRawEmail(text);
    await runAnalysis(text, file.name);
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

  const activeEngineLabel = latestResult?.engineUsed
    ? ui.engineLabels[latestResult.engineUsed]
    : ui.engineLabels.deterministic_glossary;

  return (
    <div
      data-testid="correspondence-translator-drawer"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
    >
      {/* Üst Dosya Yükleme & İsteğe Bağlı "Örnek Yükle" Düğmesi */}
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
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              fontSize: '12px',
              fontWeight: 700,
              color: '#F1F5F9',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Languages size={15} color="#38BDF8" />
            <span>{ui.headerTitle}</span>
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              data-testid="correspondence-load-sample-toggle"
              onClick={() => setShowSamples((v) => !v)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid var(--caelus-border-strong)',
                borderRadius: '6px',
                padding: '4px 8px',
                color: '#CBD5E1',
                fontSize: '10.5px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <FolderOpen size={12} color="#38BDF8" />
              <span>{showSamples ? ui.hideSampleBtn : ui.loadSampleBtn}</span>
            </button>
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
              <span>{ui.selectFileBtn}</span>
              <input
                type="file"
                accept=".eml,.msg,.txt"
                onChange={(e) => void handleUploadEmailFile(e)}
                style={{ display: 'none' }}
              />
            </label>
          </div>
        </div>

        {/* Sabit örnek e-postalar yalnızca kullanıcı "Örnek Yükle" düğmesine basınca görünür */}
        {showSamples && (
          <div
            data-testid="correspondence-sample-list"
            style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}
          >
            {SAMPLE_MARITIME_EMAILS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                data-testid={`correspondence-sample-${sample.lang}`}
                onClick={() => {
                  setRawEmail(sample.rawContent);
                  void runAnalysis(sample.rawContent, sample.filename);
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
                <span style={{ color: '#38BDF8', fontWeight: 600 }}>{ui.analyzeSampleLabel}</span>
              </button>
            ))}
          </div>
        )}

        <textarea
          rows={4}
          data-testid="correspondence-textarea"
          value={rawEmail}
          onChange={(e) => setRawEmail(e.target.value)}
          placeholder={ui.textareaPlaceholder}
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
          disabled={analyzing || !rawEmail.trim()}
          onClick={() => void runAnalysis(rawEmail)}
          style={{
            background: 'var(--caelus-accent-btn-gradient)',
            color: '#F8FAFC',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            borderRadius: '8px',
            padding: '8px 12px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: analyzing || !rawEmail.trim() ? 'not-allowed' : 'pointer',
            opacity: analyzing || !rawEmail.trim() ? 0.65 : 1,
          }}
        >
          {analyzing ? ui.analyzingBtn : ui.analyzeBtn}
        </button>
      </div>

      {/* Analiz Sonucu */}
      {latestResult && (
        <div
          data-testid="correspondence-result-card"
          style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
        >
          {/* 1. Türkçe Yönetici Özeti */}
          <div
            style={{
              background: 'rgba(15, 25, 45, 0.72)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '10px',
              padding: '12px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '6px',
                flexWrap: 'wrap',
                marginBottom: '6px',
              }}
            >
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
                {ui.summaryTitle}
              </span>
              <span style={{ fontSize: '10px', color: '#38BDF8', fontWeight: 600 }}>
                {`${latestResult.detectedLanguageLabelTr} • ${latestResult.senderRoleTr} • ${activeEngineLabel}`}
              </span>
            </div>
            <p style={{ fontSize: '11.5px', color: '#CBD5E1', margin: 0, lineHeight: 1.55 }}>
              {latestResult.turkishExecutiveSummary}
            </p>
            {(latestResult.extractedDeadlines.length > 0 ||
              latestResult.extractedAmounts.length > 0) && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '6px',
                  marginTop: '8px',
                  fontSize: '10px',
                }}
              >
                {latestResult.extractedDeadlines.length > 0 && (
                  <span
                    style={{
                      background: 'rgba(56, 189, 248, 0.14)',
                      border: '1px solid rgba(56, 189, 248, 0.35)',
                      color: '#7DD3FC',
                      borderRadius: '5px',
                      padding: '2px 7px',
                    }}
                  >
                    {`${ui.deadlinesLabel} ${latestResult.extractedDeadlines.join(', ')}`}
                  </span>
                )}
                {latestResult.extractedAmounts.length > 0 && (
                  <span
                    style={{
                      background: 'rgba(16, 185, 129, 0.14)',
                      border: '1px solid rgba(52, 211, 153, 0.35)',
                      color: '#6EE7B7',
                      borderRadius: '5px',
                      padding: '2px 7px',
                    }}
                  >
                    {`${ui.amountsLabel} ${latestResult.extractedAmounts.join(', ')}`}
                  </span>
                )}
              </div>
            )}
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
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: '#F1F5F9',
                marginBottom: '8px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <AlertTriangle size={14} color="#F87171" />
              <span>{`${ui.actionsTitle} (${latestResult.actionItems.length})`}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              {latestResult.actionItems.map((act) => (
                <div
                  key={act.id}
                  style={{
                    background: 'rgba(11, 20, 38, 0.84)',
                    borderLeft: `3px solid ${act.priority === 'Kritik' || act.priority === 'Critical' ? '#F87171' : '#38BDF8'}`,
                    borderRadius: '7px',
                    padding: '8px 10px',
                    fontSize: '11px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      color: '#F1F5F9',
                      fontWeight: 700,
                    }}
                  >
                    <span>{`${act.category} • ${act.priority}`}</span>
                    <span style={{ color: '#38BDF8' }}>{act.deadlineTr}</span>
                  </div>
                  <div style={{ color: '#CBD5E1', marginTop: '3px', lineHeight: 1.45 }}>
                    {act.actionTr}
                  </div>
                  <div style={{ color: '#94A3B8', fontSize: '10px', marginTop: '3px' }}>
                    {`${ui.ownerPrefix} ${act.ownerRoleTr}`}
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
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '8px',
              }}
            >
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#F1F5F9' }}>
                {`${ui.replyTitle} (${latestResult.diplomaticReplyLang.toUpperCase()})`}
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
                <span>{copied ? ui.copiedBtn : ui.copyBtn}</span>
              </button>
            </div>
            <div
              style={{
                fontSize: '11px',
                color: '#38BDF8',
                marginBottom: '6px',
                fontWeight: 600,
              }}
            >
              {`${ui.subjectPrefix} ${latestResult.diplomaticReplySubject}`}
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
