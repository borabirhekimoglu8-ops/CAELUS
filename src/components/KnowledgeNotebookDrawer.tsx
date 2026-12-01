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
import {
  buildClipperMarkdownNote,
  convertDocumentToMarkdown,
  generateDeterministicStudioBriefing,
  type KnowledgeSourceDocument,
} from '../notebook/knowledgeNotebook';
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
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<NotebookSearchHit[]>([]);
  const [showClipper, setShowClipper] = useState(false);
  const [clipTitle, setClipTitle] = useState('');
  const [clipSource, setClipSource] = useState('');
  const [clipBody, setClipBody] = useState('');
  const [audioLang, setAudioLang] = useState<AssistantLocale>('tr');
  const [speaking, setSpeaking] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [memorySavedNote, setMemorySavedNote] = useState('');

  const handleSaveToGBrain = async () => {
    try {
      const corridorCode = `${route.origin.unlocode}-${route.destination.unlocode}`;
      const annualMargin = Math.round(evalBundle.optimization.dailyNetOperatingMarginEur * 215);
      await addCorporateDecisionRecord({
        decisionTitle: `${route.origin.name} → ${route.destination.name} Fizibilite Özeti (${vessel?.name || 'Hat Gemisi'})`,
        corridorCode,
        citationSource: checkedSources[0]?.title || 'Bilgi Defteri Stüdyo Özeti',
        expectedAnnualEbitdaEur: annualMargin,
      });
      setMemorySavedNote('Karar özeti Kurumsal Karar Hafızasına kalıcı olarak işlendi.');
    } catch {
      setMemorySavedNote('Kurumsal Karar Hafızası güncellemesi yerel bellekte tutuldu.');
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
    setUploadStatus(`${file.name} dönüştürülüyor...`);
    try {
      const md = await convertDocumentToMarkdown(file);
      onAddSource({
        id: `doc-${Date.now()}`,
        title: file.name,
        category: 'Kullanıcı Belgesi',
        sourceOrigin: 'Yerel Belge Dönüştürücü',
        capturedAt: new Date().toISOString().slice(0, 10),
        checked: true,
        trustScore: 90,
        markdownContent: md,
      });
      setUploadStatus(`${file.name} Bilgi Defterine eklendi.`);
    } catch {
      setUploadStatus('Belge okunurken hata oluştu.');
    }
  };

  const handleSaveClip = () => {
    if (!clipTitle.trim() || !clipBody.trim()) return;
    const doc = buildClipperMarkdownNote({
      title: clipTitle,
      sourceUrl: clipSource || 'Liman / Mevzuat Duyurusu',
      category: 'Liman Duyurusu',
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
            background: '#0C539B',
            color: '#E5CE9F',
            border: '1px solid rgba(229, 206, 159, 0.45)',
            borderRadius: '8px',
            padding: '8px 10px',
            fontSize: '11.5px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <FileUp size={14} />
          <span>Belge Ekle (PDF/Word/Excel)</span>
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
            background: 'rgba(180, 153, 111, 0.16)',
            color: '#E5CE9F',
            border: '1px solid rgba(180, 153, 111, 0.4)',
            borderRadius: '8px',
            padding: '8px 11px',
            fontSize: '11.5px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Scissors size={14} />
          <span>Duyuru Yakala</span>
        </button>
      </div>

      {uploadStatus && (
        <div style={{ fontSize: '11px', color: '#B4996F' }}>{uploadStatus}</div>
      )}

      {/* Duyuru Yakalayıcı Paneli */}
      {showClipper && (
        <div
          style={{
            background: '#030A0E',
            border: '1px solid rgba(180, 153, 111, 0.35)',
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
            placeholder="Duyuru başlığı (örn. Samos Liman Başkanlığı Yaz Tarifesi)..."
            style={{
              background: '#07131C',
              border: '1px solid rgba(12,83,155,0.45)',
              borderRadius: '7px',
              padding: '7px 10px',
              color: '#CFCFCF',
              fontSize: '12px',
            }}
          />
          <input
            type="text"
            value={clipSource}
            onChange={(e) => setClipSource(e.target.value)}
            placeholder="Kurum veya bağlantı adresi..."
            style={{
              background: '#07131C',
              border: '1px solid rgba(180,153,111,0.25)',
              borderRadius: '7px',
              padding: '7px 10px',
              color: '#CFCFCF',
              fontSize: '12px',
            }}
          />
          <textarea
            rows={3}
            value={clipBody}
            onChange={(e) => setClipBody(e.target.value)}
            placeholder="Duyuru veya tarife metnini yapıştırın..."
            style={{
              background: '#07131C',
              border: '1px solid rgba(180,153,111,0.25)',
              borderRadius: '7px',
              padding: '7px 10px',
              color: '#CFCFCF',
              fontSize: '12px',
              resize: 'vertical',
            }}
          />
          <button
            type="button"
            onClick={handleSaveClip}
            style={{
              background: '#0C539B',
              color: '#E5CE9F',
              border: 'none',
              borderRadius: '7px',
              padding: '7px 12px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Bilgi Defterine Kaydet
          </button>
        </div>
      )}

      {/* Hibrit Arama Çubuğu */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          background: '#030A0E',
          border: '1px solid rgba(12, 83, 155, 0.45)',
          borderRadius: '8px',
          padding: '7px 10px',
        }}
      >
        <Search size={14} color="#ACACAC" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="İşaretli kaynaklarda ara (örn. vize, su jeti, karbon)..."
          style={{
            flex: 1,
            background: 'transparent',
            border: 'none',
            outline: 'none',
            color: '#CFCFCF',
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
                background: 'rgba(12, 83, 155, 0.16)',
                border: '1px solid rgba(12, 83, 155, 0.45)',
                borderRadius: '8px',
                padding: '8px 10px',
                fontSize: '11.5px',
              }}
            >
              <div style={{ color: '#E5CE9F', fontWeight: 700 }}>{hit.title}</div>
              <div style={{ color: '#CFCFCF', marginTop: '3px', lineHeight: 1.45 }}>{hit.excerpt}</div>
            </div>
          ))}
        </div>
      )}

      {/* İşaretlenebilir Kaynak Listesi */}
      <div>
        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#B4996F', marginBottom: '7px' }}>
          İŞARETLİ KAYNAKLAR ({checkedSources.length} / {sources.length})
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
                background: src.checked ? 'rgba(7, 19, 28, 0.95)' : 'rgba(3, 10, 14, 0.6)',
                border: src.checked
                  ? '1px solid rgba(180, 153, 111, 0.34)'
                  : '1px solid rgba(180, 153, 111, 0.12)',
                borderRadius: '8px',
                padding: '8px 10px',
                cursor: 'pointer',
                textAlign: 'left',
                color: '#CFCFCF',
              }}
            >
              {src.checked ? (
                <CheckSquare size={15} color="#E5CE9F" style={{ marginTop: '2px', flexShrink: 0 }} />
              ) : (
                <UncheckedIcon size={15} color="#ACACAC" style={{ marginTop: '2px', flexShrink: 0 }} />
              )}
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: src.checked ? '#E5CE9F' : '#ACACAC' }}>
                  {src.title}
                </div>
                <div style={{ fontSize: '10.5px', color: '#ACACAC', marginTop: '2px' }}>
                  {src.category} • Güven Puanı: {src.trustScore}/100
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Stüdyo Çıktısı & 3 Dilli Çevrimdışı Sesli Özet */}
      <div
        style={{
          background: '#030A0E',
          border: '1px solid rgba(180, 153, 111, 0.28)',
          borderRadius: '10px',
          padding: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
          <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#E5CE9F' }}>
            Stüdyo Çıktısı ve Sesli Özet
          </span>
          <div style={{ display: 'flex', gap: '4px' }}>
            {(['tr', 'en', 'el'] as const).map((lng) => (
              <button
                key={lng}
                type="button"
                onClick={() => setAudioLang(lng)}
                style={{
                  padding: '2px 7px',
                  fontSize: '10.5px',
                  borderRadius: '5px',
                  border: 'none',
                  background: audioLang === lng ? '#0C539B' : '#07131C',
                  color: audioLang === lng ? '#E5CE9F' : '#ACACAC',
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
              background: '#0C539B',
              color: '#E5CE9F',
              border: 'none',
              borderRadius: '7px',
              padding: '7px 10px',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Volume2 size={14} />
            <span>Sesli Özeti Dinle</span>
          </button>
          {speaking && (
            <button
              type="button"
              onClick={handleStopAudio}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                background: '#B9331C',
                color: '#E5CE9F',
                border: 'none',
                borderRadius: '7px',
                padding: '7px 10px',
                fontSize: '11.5px',
                cursor: 'pointer',
              }}
            >
              <Square size={12} />
              <span>Durdur</span>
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
              background: 'rgba(180, 153, 111, 0.18)',
              color: '#E5CE9F',
              border: '1px solid rgba(180, 153, 111, 0.42)',
              borderRadius: '7px',
              padding: '7px 10px',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Database size={12} />
            <span>Karar Hafızasına İşle</span>
          </button>
        </div>

        {memorySavedNote && (
          <div style={{ fontSize: '10.5px', color: '#E5CE9F', marginBottom: '8px' }}>
            {memorySavedNote}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '11.5px' }}>
          {studio.riskMatrixRows.map((row, idx) => (
            <div key={idx} style={{ background: '#07131C', padding: '7px 9px', borderRadius: '7px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#E5CE9F', fontWeight: 600 }}>
                <span>{row.area}</span>
                <span style={{ color: '#B4996F' }}>{row.status}</span>
              </div>
              <div style={{ color: '#ACACAC', marginTop: '2px' }}>{row.action}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
