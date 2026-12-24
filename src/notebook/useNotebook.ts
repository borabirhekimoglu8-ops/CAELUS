/** Sources, search, notices and the spoken summary of the notebook, for the old drawer and its page. */
import { useEffect, useState, type ChangeEvent } from 'react';
import { addCorporateDecisionRecord } from '../corporate/gbrainPgliteStore';
import { searchCheckedNotebookDocsOrama, type NotebookSearchHit, type QuadCoreEvaluationBundle } from '../core/deterministicQuadEngine';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { pickLocaleText, useI18n } from '../i18n';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { speakOfflineText, stopOfflineSpeech, type AssistantLocale } from '../voice/whisperOfflineAssistant';
import type { KnowledgeSourceDocument } from './knowledgeNotebook';
import { buildClipperMarkdownNote, convertDocumentToMarkdown, generateDeterministicStudioBriefing } from './notebookTools';

export interface NotebookSources {
  readonly sources: KnowledgeSourceDocument[];
  readonly onToggleSource: (id: string) => void;
  readonly onAddSource: (doc: KnowledgeSourceDocument) => void;
}

export function useNotebook({ sources, onAddSource, route, vessel, evalBundle }: Omit<NotebookSources, 'onToggleSource'> & {
  readonly route: ComputedSeaRoute | null;
  readonly vessel: VerifiedImoVessel | null;
  readonly evalBundle: QuadCoreEvaluationBundle | null;
}) {
  const { locale } = useI18n();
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
    if (!route || !evalBundle) return;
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
tr: 'Karar kaydedilemedi, bir şey yazılmadı. Yeniden deneyin.',
            en: 'The decision could not be saved and nothing was written. Try again.',
          },
          locale
        )
      );
    }
  };

  const checkedSources = sources.filter((s) => s.checked);
  const studio = route && evalBundle ? generateDeterministicStudioBriefing(checkedSources, route, vessel, evalBundle) : null;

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

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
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
    if (!studio) return;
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

  return {
    searchQuery, setSearchQuery, searchHits,
    showClipper, setShowClipper, clipTitle, setClipTitle, clipSource, setClipSource, clipBody, setClipBody,
    audioLang, setAudioLang, speaking, uploadStatus, memorySavedNote,
    checkedSources, studio,
    handleSaveToGBrain, handleFileUpload, handleSaveClip, handlePlayAudioSummary, handleStopAudio,
  };
}
