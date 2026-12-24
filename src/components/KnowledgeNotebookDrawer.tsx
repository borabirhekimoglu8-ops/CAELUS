import React, { useEffect, useState } from 'react';
import {
  FileUp,
  Scissors,
  Volume2,
  Square,
  Search,
  CheckSquare,
  Square as UncheckedIcon,
  Database,
} from 'lucide-react';
import { addCorporateDecisionRecord } from '../corporate/gbrainPgliteStore';
import type { KnowledgeSourceDocument } from '../notebook/knowledgeNotebook';
import { buildClipperMarkdownNote, convertDocumentToMarkdown, generateDeterministicStudioBriefing } from '../notebook/notebookTools';
import {
  searchCheckedNotebookDocsOrama,
  type NotebookSearchHit,
  type QuadCoreEvaluationBundle,
} from '../core/deterministicQuadEngine';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import {
  speakOfflineText,
  stopOfflineSpeech,
  type AssistantLocale,
} from '../voice/whisperOfflineAssistant';
import { useI18n, pickLocaleText } from '../i18n';

interface KnowledgeNotebookDrawerProps {
  sources: KnowledgeSourceDocument[];
  onToggleSource: (id: string) => void;
  onAddSource: (doc: KnowledgeSourceDocument) => void;
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  evalBundle: QuadCoreEvaluationBundle;
}

export const KnowledgeNotebookDrawer: React.FC<KnowledgeNotebookDrawerProps> = ({
  sources,
  onToggleSource,
  onAddSource,
  route,
  vessel,
  evalBundle,
}) => {
  const { locale, t } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<NotebookSearchHit[]>([]);
  const [showClipper, setShowClipper] = useState(false);
  const [clipTitle, setClipTitle] = useState('');
  const [clipSource, setClipSource] = useState('');
  const [clipBody, setClipBody] = useState('');
  const [audioLang, setAudioLang] = useState<AssistantLocale>(
    locale === 'tr' || locale === 'el' ? locale : 'en'
  );
  const [speaking, setSpeaking] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [memorySavedNote, setMemorySavedNote] = useState('');

  const handleSaveToGBrain = async () => {
    try {
      const corridorCode = `${route.origin.unlocode}-${route.destination.unlocode}`;
      const annualMargin = Math.round(evalBundle.optimization.dailyNetOperatingMarginEur * 215);
      await addCorporateDecisionRecord({
        decisionTitle: pickLocaleText(
          {
            tr: `${route.origin.name} → ${route.destination.name} Fizibilite Özeti (${vessel?.name || 'Hat Gemisi'})`,
            en: `${route.origin.name} → ${route.destination.name} Feasibility Summary (${vessel?.name || 'Line Vessel'})`,
          },
          locale
        ),
        corridorCode,
        citationSource:
          checkedSources[0]?.title ||
          pickLocaleText({ tr: 'Bilgi Defteri Stüdyo Özeti', en: 'Knowledge Notebook Studio Summary' }, locale),
        expectedAnnualEbitdaEur: annualMargin,
      });
      setMemorySavedNote(
        pickLocaleText(
          {
            tr: 'Karar özeti Kurumsal Karar Hafızasına kalıcı olarak işlendi.',
            en: 'Decision summary permanently recorded in Corporate Decision Memory.',
          },
          locale
        )
      );
    } catch {
      setMemorySavedNote(
        pickLocaleText(
          {
            tr: 'Kurumsal Karar Hafızası güncellemesi yerel bellekte tutuldu.',
            en: 'Corporate Decision Memory update kept in local cache.',
          },
          locale
        )
      );
    }
  };

  const checkedSources = sources.filter((s) => s.checked);
  const studio = generateDeterministicStudioBriefing(checkedSources, route, vessel, evalBundle);

  useEffect(() => {
    let active = true;
    if (!searchQuery.trim()) {
      setSearchHits([]);
      return;
    }
    searchCheckedNotebookDocsOrama(
      checkedSources.map((s) => ({
        id: s.id,
        title: s.title,
        category: s.category,
        sourceOrigin: s.sourceOrigin,
        content: s.markdownContent,
      })),
      searchQuery,
      4
    ).then((hits) => {
      if (active) setSearchHits(hits);
    });
    return () => {
      active = false;
    };
  }, [searchQuery, sources]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadStatus(
      pickLocaleText({ tr: `${file.name} dönüştürülüyor...`, en: `Converting ${file.name}...` }, locale)
    );
    try {
      const md = await convertDocumentToMarkdown(file);
      onAddSource({
        id: `doc-${Date.now()}`,
        title: file.name,
        category: pickLocaleText({ tr: 'Kullanıcı Belgesi', en: 'User Document' }, locale),
        sourceOrigin: pickLocaleText({ tr: 'Yerel Belge Dönüştürücü', en: 'Local Document Converter' }, locale),
        capturedAt: new Date().toISOString().slice(0, 10),
        checked: true,
        trustScore: 90,
        markdownContent: md,
      });
      setUploadStatus(
        pickLocaleText(
          { tr: `${file.name} Bilgi Defterine eklendi.`, en: `${file.name} added to Knowledge Notebook.` },
          locale
        )
      );
    } catch {
      setUploadStatus(
        pickLocaleText({ tr: 'Belge okunurken hata oluştu.', en: 'Error reading document.' }, locale)
      );
    }
  };

  const handleSaveClip = () => {
    if (!clipTitle.trim() || !clipBody.trim()) return;
    const doc = buildClipperMarkdownNote({
      title: clipTitle,
      sourceUrl:
        clipSource ||
        pickLocaleText({ tr: 'Liman / Mevzuat Duyurusu', en: 'Port / Regulatory Notice' }, locale),
      category: pickLocaleText({ tr: 'Liman Duyurusu', en: 'Port Notice' }, locale),
      rawBody: clipBody,
      trustScore: 88,
    });
    onAddSource(doc);
    setClipTitle('');
    setClipSource('');
    setClipBody('');
    setShowClipper(false);
  };

  const handlePlayAudioSummary = () => {
    const script =
      audioLang === 'en'
        ? studio.spokenAudioScriptEn
        : audioLang === 'el'
          ? studio.spokenAudioScriptEl
          : studio.spokenAudioScriptTr;
    speakOfflineText(script, audioLang);
    setSpeaking(true);
  };

  const handleStopAudio = () => {
    stopOfflineSpeech();
    setSpeaking(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Üst Eylem Çubuğu: Belge Dönüştürme & Duyuru Yakalama */}
      <div style={{ display: 'flex', gap: '8px' }}>
        <label
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            background: 'var(--caelus-accent-btn-gradient)',
            color: '#F8FAFC',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            borderRadius: '8px',
            padding: '8px 10px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <FileUp size={14} />
          <span>{t('ui.addDocumentBtn')}</span>
          <input
            type="file"
            accept=".pdf,.docx,.xlsx,.xls,.csv,.html,.md,.txt"
            onChange={handleFileUpload}
            style={{ display: 'none' }}
          />
        </label>

        <button
          type="button"
          onClick={() => setShowClipper((v) => !v)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            background: 'rgba(15, 25, 45, 0.84)',
            color: '#F1F5F9',
            border: '1px solid var(--caelus-border-strong)',
            borderRadius: '8px',
            padding: '8px 11px',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Scissors size={14} color="#38BDF8" />
          <span>{t('ui.captureNoticeBtn')}</span>
        </button>
      </div>

      {uploadStatus && (
        <div style={{ fontSize: '12px', color: '#38BDF8' }}>{uploadStatus}</div>
      )}

      {/* Duyuru Yakalayıcı Paneli */}
      {showClipper && (
        <div
          style={{
            background: 'rgba(15, 25, 45, 0.72)',
            border: '1px solid var(--caelus-border-subtle)',
            borderRadius: '10px',
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <input
            type="text"
            value={clipTitle}
            onChange={(e) => setClipTitle(e.target.value)}
            placeholder={t('ui.noticeTitlePlaceholder')}
            style={{
              background: 'rgba(7, 13, 25, 0.88)',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '7px',
              padding: '7px 10px',
              color: '#F1F5F9',
              fontSize: '12px',
            }}
          />
          <input
            type="text"
            value={clipSource}
            onChange={(e) => setClipSource(e.target.value)}
            placeholder={t('ui.institutionUrlPlaceholder')}
            style={{
              background: 'rgba(7, 13, 25, 0.88)',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '7px',
              padding: '7px 10px',
              color: '#F1F5F9',
              fontSize: '12px',
            }}
          />
          <textarea
            rows={3}
            value={clipBody}
            onChange={(e) => setClipBody(e.target.value)}
            placeholder={t('ui.pasteNoticePlaceholder')}
            style={{
              background: 'rgba(7, 13, 25, 0.88)',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '7px',
              padding: '7px 10px',
              color: '#F1F5F9',
              fontSize: '12px',
              resize: 'vertical',
            }}
          />
          <button
            type="button"
            onClick={handleSaveClip}
            style={{
              background: 'var(--caelus-accent-btn-gradient)',
              color: '#F8FAFC',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              borderRadius: '7px',
              padding: '7px 12px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t('ui.saveToNotebookBtn')}
          </button>
        </div>
      )}

      {/* Hibrit Arama Çubuğu */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          background: 'rgba(7, 13, 25, 0.88)',
          border: '1px solid var(--caelus-border-strong)',
          borderRadius: '8px',
          padding: '7px 10px',
        }}
      >
        <Search size={14} color="#94A3B8" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t('ui.searchCheckedSourcesPh')}
          style={{
            flex: 1,
            background: 'transparent',
            border: 'none',
            outline: 'none',
            color: '#F1F5F9',
            fontSize: '12px',
          }}
        />
      </div>

      {searchHits.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {searchHits.map((hit) => (
            <div
              key={hit.id}
              style={{
                background: 'rgba(56, 189, 248, 0.12)',
                border: '1px solid rgba(56, 189, 248, 0.30)',
                borderRadius: '8px',
                padding: '8px 10px',
                fontSize: '12px',
              }}
            >
              <div style={{ color: '#F1F5F9', fontWeight: 700 }}>{hit.title}</div>
              <div style={{ color: '#CBD5E1', marginTop: '3px', lineHeight: 1.45 }}>{hit.excerpt}</div>
            </div>
          ))}
        </div>
      )}

      {/* İşaretlenebilir Kaynak Listesi */}
      <div>
        <div style={{ fontSize: '12px', fontWeight: 700, color: '#38BDF8', marginBottom: '7px' }}>
          {t('ui.checkedSourcesCapsOpen')}{checkedSources.length} / {sources.length})
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {sources.map((src) => (
            <button
              key={src.id}
              type="button"
              onClick={() => onToggleSource(src.id)}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '9px',
                background: src.checked ? 'rgba(56, 189, 248, 0.12)' : 'rgba(11, 20, 38, 0.78)',
                border: src.checked
                  ? '1px solid rgba(56, 189, 248, 0.4)'
                  : '1px solid var(--caelus-border-subtle)',
                borderRadius: '8px',
                padding: '8px 10px',
                cursor: 'pointer',
                textAlign: 'left',
                color: '#F1F5F9',
              }}
            >
              {src.checked ? (
                <CheckSquare size={15} color="#38BDF8" style={{ marginTop: '2px', flexShrink: 0 }} />
              ) : (
                <UncheckedIcon size={15} color="#94A3B8" style={{ marginTop: '2px', flexShrink: 0 }} />
              )}
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: src.checked ? '#F1F5F9' : '#CBD5E1' }}>
                  {src.title}
                </div>
                <div style={{ fontSize: '12px', color: '#94A3B8', marginTop: '2px' }}>
                  {src.category} {t('ui.confidenceScoreBullet')} {src.trustScore}/100
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Stüdyo Çıktısı & 3 Dilli Çevrimdışı Sesli Özet */}
      <div
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '10px',
          padding: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#F1F5F9' }}>
            {t('ui.studioOutputAudioTitle')}
          </span>
          <div style={{ display: 'flex', gap: '4px' }}>
            {(['tr', 'en', 'el'] as const).map((lng) => (
              <button
                key={lng}
                type="button"
                onClick={() => setAudioLang(lng)}
                style={{
                  padding: '2px 7px',
                  fontSize: '12px',
                  borderRadius: '5px',
                  border: audioLang === lng ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--caelus-border-subtle)',
                  background: audioLang === lng ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
                  color: audioLang === lng ? '#F8FAFC' : '#CBD5E1',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                {lng === 'tr' ? 'TR' : lng === 'en' ? 'EN' : 'EL'}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
          <button
            type="button"
            onClick={handlePlayAudioSummary}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              background: 'var(--caelus-accent-btn-gradient)',
              color: '#F8FAFC',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              borderRadius: '7px',
              padding: '7px 10px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Volume2 size={14} />
            <span>{t('ui.listenAudioSummaryBtn')}</span>
          </button>
          {speaking && (
            <button
              type="button"
              onClick={handleStopAudio}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                background: 'rgba(239, 68, 68, 0.22)',
                color: '#FCA5A5',
                border: '1px solid rgba(248, 113, 113, 0.5)',
                borderRadius: '7px',
                padding: '7px 10px',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              <Square size={12} />
              <span>{t('ui.stopBtn')}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="notebook-save-gbrain-btn"
            onClick={handleSaveToGBrain}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              background: 'rgba(11, 20, 38, 0.84)',
              color: '#F1F5F9',
              border: '1px solid var(--caelus-border-strong)',
              borderRadius: '7px',
              padding: '7px 10px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Database size={12} color="#38BDF8" />
            <span>{t('ui.commitDecisionMemoryBtn')}</span>
          </button>
        </div>

        {memorySavedNote && (
          <div style={{ fontSize: '12px', color: '#34D399', marginBottom: '8px' }}>
            {memorySavedNote}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px' }}>
          {studio.riskMatrixRows.map((row, idx) => (
            <div key={idx} style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid var(--caelus-border-subtle)', padding: '7px 9px', borderRadius: '7px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#F1F5F9', fontWeight: 600 }}>
                <span>{row.area}</span>
                <span style={{ color: '#38BDF8' }}>{row.status}</span>
              </div>
              <div style={{ color: '#94A3B8', marginTop: '2px' }}>{row.action}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
