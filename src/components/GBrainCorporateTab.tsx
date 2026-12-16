import React, { useEffect, useMemo, useState } from 'react';
import { Database, FileCheck2, PlusCircle, RefreshCw, Search } from 'lucide-react';
import { rankSemanticDocumentsOffline } from '../ai/localBrowserFallback';
import {
  addCompanyDocumentRecord,
  addCorporateDecisionRecord,
  getCorporatePqcCrdtDiagnostics,
  listCorporateMemorySnapshot,
  syncCorporateCrdtWithDaemon,
  type CorporateDecisionRecord,
  type CorporateDocumentRecord,
  type CorporatePqcCrdtDiagnostics,
} from '../corporate/gbrainPgliteStore';
import type { DaemonCrdtSyncResult } from '../domain/sync/crdt-vessel-office';
import { useI18n, type CaelusLocale } from '../i18n';

const GBRAIN_UI: Record<CaelusLocale, {
  decisionCountLabel: string;
  recordsUnit: string;
  dbActiveSub: string;
  annualProfitLabel: string;
  annualContributionSub: string;
  validDocsLabel: string;
  docsUnit: string;
  docsSub: string;
  decisionTitleLabel: string;
  decisionTitlePlaceholder: string;
  corridorCodeLabel: string;
  citationLabel: string;
  citationPlaceholder: string;
  annualTargetLabel: string;
  commitBtn: string;
  memoryHeading: string;
  loadingText: string;
  corridorWord: string;
  sourceWord: string;
  dateWord: string;
  vaultHeading: string;
  validityWord: string;
  addDocTitle: string;
  docNameLabel: string;
  docNamePlaceholder: string;
  docTypeLabel: string;
  vesselImoLabel: string;
  validUntilLabel: string;
  addDocBtn: string;
  pqcSealLabel: string;
  chainValidLabel: string;
  chainInvalidLabel: string;
  syncNodeLabel: string;
  causalRecordWord: string;
  chainHeadLabel: string;
  vaultSearchPlaceholder: string;
  vaultSearchResultsLabel: string;
  vaultSearchEmpty: string;
  crdtSyncBtn: string;
  crdtSyncingBtn: string;
  crdtDaemonSynced: string;
  crdtLocalSynced: string;
  crdtDeviceSynced: string;
  crdtDeviceCloudSynced: string;
  docTypeOptions: Record<'CLASS_CERT' | 'P_AND_I_BLUE_CARD' | 'BERTH_PERMIT' | 'ISM_SMC', string>;
}> = {
  tr: {
    decisionCountLabel: 'Kaynaklı Yönetim Kararı Sayısı',
    recordsUnit: 'Kayıt',
    dbActiveSub: 'Yerel Kurumsal Karar Veritabanı Aktif',
    annualProfitLabel: 'Onaylı Kararların Yıllık Kâr Hedefi',
    annualContributionSub: 'Yıllık Planlanan İşletme Katkısı',
    validDocsLabel: 'Geçerli Gemi ve Liman Belgeleri',
    docsUnit: 'Resmi Belge',
    docsSub: 'Klas, Sigorta Mavi Kart ve Rıhtım İzinleri',
    decisionTitleLabel: 'KARAR BAŞLIĞI',
    decisionTitlePlaceholder: 'Örn. Kuşadası – Samos İkinci Sefer Onayı',
    corridorCodeLabel: 'HAT KODU',
    citationLabel: 'DAYANAK BELGE / KAYNAK',
    citationPlaceholder: 'Örn. Yönetim Kurulu Raporu #2026-09',
    annualTargetLabel: 'YILLIK HEDEF (€)',
    commitBtn: 'Hafızaya İşle',
    memoryHeading: 'Kaynaklı Kurumsal Karar Hafızası',
    loadingText: 'Kurumsal hafıza yükleniyor...',
    corridorWord: 'Hat',
    sourceWord: 'Kaynak',
    dateWord: 'Tarih',
    vaultHeading: 'Filo Sertifika ve Sözleşme Kasası',
    validityWord: 'Geçerlilik',
    addDocTitle: 'Belge / Sertifika Ekle',
    docNameLabel: 'BELGE BAŞLIĞI',
    docNamePlaceholder: 'Örn. P&I Mavi Kart Yenilemesi',
    docTypeLabel: 'BELGE TÜRÜ',
    vesselImoLabel: 'GEMİ IMO',
    validUntilLabel: 'GEÇERLİLİK TARİHİ',
    addDocBtn: 'Belgeyi Kasaya Ekle',
    pqcSealLabel: 'Kuantum-Dayanıklı Mühür',
    chainValidLabel: 'Zincir Doğrulandı',
    chainInvalidLabel: 'Zincir Hatası',
    syncNodeLabel: 'Gemi–Ofis Senkron Düğümü',
    causalRecordWord: 'nedensel kayıt',
    chainHeadLabel: 'Baş özet',
    vaultSearchPlaceholder: 'Kasa ve kararlarda 4 dilli semantik arama (TR/EN/EL/FR, örn. gümrük, blue card, klas)...',
    vaultSearchResultsLabel: 'Hibrit Semantik Eşleşme',
    vaultSearchEmpty: 'Arama sorgusuyla eşleşen kasa kaydı bulunamadı.',
    crdtSyncBtn: 'δ-CRDT Senkronize Et',
    crdtSyncingBtn: 'Senkronize ediliyor...',
    crdtDaemonSynced: 'CARBON İstasyon δ-CRDT Eşitlendi',
    crdtLocalSynced: 'Yerel Çevrimdışı δ-CRDT Doğrulandı',
    crdtDeviceSynced: 'Cihazda şifreli kaydedildi',
    crdtDeviceCloudSynced: 'Cihazda kaydedildi, diğer cihazlarınla eşitlendi',
    docTypeOptions: {
      CLASS_CERT: 'Klas Sertifikası (CLASS_CERT)',
      P_AND_I_BLUE_CARD: 'P&I Mavi Kart (P_AND_I_BLUE_CARD)',
      BERTH_PERMIT: 'Rıhtım İzni (BERTH_PERMIT)',
      ISM_SMC: 'ISM Emniyet Belgesi (ISM_SMC)',
    },
  },
  en: {
    decisionCountLabel: 'Grounded Executive Decisions',
    recordsUnit: 'Records',
    dbActiveSub: 'Local Corporate Decision Store Active',
    annualProfitLabel: 'Approved Annual EBITDA Target',
    annualContributionSub: 'Annual Planned Operating Contribution',
    validDocsLabel: 'Valid Vessel & Port Documents',
    docsUnit: 'Official Docs',
    docsSub: 'Class Certificates, P&I Blue Card & Berth Permits',
    decisionTitleLabel: 'DECISION TITLE',
    decisionTitlePlaceholder: 'e.g. Kusadasi – Samos Second Rotation Approval',
    corridorCodeLabel: 'CORRIDOR CODE',
    citationLabel: 'CITATION / SOURCE DOCUMENT',
    citationPlaceholder: 'e.g. Board Brief #2026-09',
    annualTargetLabel: 'ANNUAL TARGET (€)',
    commitBtn: 'Save to Memory',
    memoryHeading: 'Grounded Corporate Decision Memory',
    loadingText: 'Loading corporate memory...',
    corridorWord: 'Corridor',
    sourceWord: 'Source',
    dateWord: 'Date',
    vaultHeading: 'Fleet Certificate & Contract Vault',
    validityWord: 'Valid until',
    addDocTitle: 'Add Certificate / Document',
    docNameLabel: 'DOCUMENT TITLE',
    docNamePlaceholder: 'e.g. P&I Blue Card Renewal',
    docTypeLabel: 'DOC TYPE',
    vesselImoLabel: 'VESSEL IMO',
    validUntilLabel: 'VALID UNTIL',
    addDocBtn: 'Add to Vault',
    pqcSealLabel: 'Quantum-Resistant Seal',
    chainValidLabel: 'Chain Verified',
    chainInvalidLabel: 'Chain Fault',
    syncNodeLabel: 'Vessel–Office Sync Node',
    causalRecordWord: 'causal records',
    chainHeadLabel: 'Chain head',
    vaultSearchPlaceholder: '4-language semantic vault search (TR/EN/EL/FR, e.g. customs, blue card, survey)...',
    vaultSearchResultsLabel: 'Hybrid Semantic Matches',
    vaultSearchEmpty: 'No vault records matched this query.',
    crdtSyncBtn: 'Sync δ-CRDT',
    crdtSyncingBtn: 'Syncing...',
    crdtDaemonSynced: 'CARBON Station δ-CRDT Converged',
    crdtLocalSynced: 'Local Offline δ-CRDT Verified',
    crdtDeviceSynced: 'Saved encrypted on this device',
    crdtDeviceCloudSynced: 'Saved on this device and synced with your other devices',
    docTypeOptions: {
      CLASS_CERT: 'Class Certificate (CLASS_CERT)',
      P_AND_I_BLUE_CARD: 'P&I Blue Card (P_AND_I_BLUE_CARD)',
      BERTH_PERMIT: 'Berth Permit (BERTH_PERMIT)',
      ISM_SMC: 'ISM Safety Cert (ISM_SMC)',
    },
  },
  el: {
    decisionCountLabel: 'Τεκμηριωμένες Διοικητικές Αποφάσεις',
    recordsUnit: 'Εγγραφές',
    dbActiveSub: 'Τοπική Εταιρική Βάση Αποφάσεων Ενεργή',
    annualProfitLabel: 'Ετήσιος Στόχος EBITDA',
    annualContributionSub: 'Προγραμματισμένη Ετήσια Συνεισφορά',
    validDocsLabel: 'Έγκυρα Έγγραφα Πλοίων & Λιμένων',
    docsUnit: 'Επίσημα Έγγραφα',
    docsSub: 'Πιστοποιητικά Κλάσης, Ασφάλιση & Άδειες Προβλήτας',
    decisionTitleLabel: 'ΤΙΤΛΟΣ ΑΠΟΦΑΣΗΣ',
    decisionTitlePlaceholder: 'π.χ. Έγκριση 2ου Δρομολογίου Κουσάντασι–Σάμος',
    corridorCodeLabel: 'ΚΩΔΙΚΟΣ ΓΡΑΜΜΗΣ',
    citationLabel: 'ΠΗΓΗ / ΕΓΓΡΑΦΟ ΤΕΚΜΗΡΙΩΣΗΣ',
    citationPlaceholder: 'π.χ. Έκθεση Δ.Σ. #2026-09',
    annualTargetLabel: 'ΕΤΗΣΙΟΣ ΣΤΟΧΟΣ (€)',
    commitBtn: 'Αποθήκευση',
    memoryHeading: 'Τεκμηριωμένη Εταιρική Μνήμη Αποφάσεων',
    loadingText: 'Φόρτωση εταιρικής μνήμης...',
    corridorWord: 'Γραμμή',
    sourceWord: 'Πηγή',
    dateWord: 'Ημ/νία',
    vaultHeading: 'Θυρίδα Πιστοποιητικών & Συμβάσεων Στόλου',
    validityWord: 'Ισχύς έως',
    addDocTitle: 'Προσθήκη Εγγράφου / Πιστοποιητικού',
    docNameLabel: 'ΤΙΤΛΟΣ ΕΓΓΡΑΦΟΥ',
    docNamePlaceholder: 'π.χ. Ανανέωση P&I Blue Card',
    docTypeLabel: 'ΤΥΠΟΣ ΕΓΓΡΑΦΟΥ',
    vesselImoLabel: 'IMO ΠΛΟΙΟΥ',
    validUntilLabel: 'ΗΜΕΡΟΜΗΝΙΑ ΛΗΞΗΣ',
    addDocBtn: 'Προσθήκη στη Θυρίδα',
    pqcSealLabel: 'Κβαντικά Ασφαλής Σφραγίδα',
    chainValidLabel: 'Αλυσίδα Επαληθευμένη',
    chainInvalidLabel: 'Σφάλμα Αλυσίδας',
    syncNodeLabel: 'Κόμβος Συγχρονισμού Πλοίου–Γραφείου',
    causalRecordWord: 'αιτιώδεις εγγραφές',
    chainHeadLabel: 'Κεφαλή αλυσίδας',
    vaultSearchPlaceholder: 'Σημασιολογική αναζήτηση θυρίδας (TR/EN/EL/FR)...',
    vaultSearchResultsLabel: 'Υβριδικά Αποτελέσματα',
    vaultSearchEmpty: 'Δεν βρέθηκαν εγγραφές για το ερώτημα.',
    crdtSyncBtn: 'Συγχρονισμός δ-CRDT',
    crdtSyncingBtn: 'Συγχρονισμός...',
    crdtDaemonSynced: 'Σταθμός CARBON δ-CRDT Συγχρονίστηκε',
    crdtLocalSynced: 'Τοπικό δ-CRDT Επαληθεύτηκε',
    crdtDeviceSynced: 'Αποθηκεύτηκε κρυπτογραφημένα σε αυτή τη συσκευή',
    crdtDeviceCloudSynced: 'Αποθηκεύτηκε στη συσκευή και συγχρονίστηκε με τις άλλες συσκευές σας',
    docTypeOptions: {
      CLASS_CERT: 'Πιστοποιητικό Κλάσης (CLASS_CERT)',
      P_AND_I_BLUE_CARD: 'Κάρτα P&I Blue Card (P_AND_I_BLUE_CARD)',
      BERTH_PERMIT: 'Άδεια Προβλήτας (BERTH_PERMIT)',
      ISM_SMC: 'Πιστοποιητικό ISM (ISM_SMC)',
    },
  },
  fr: {
    decisionCountLabel: 'Décisions exécutives sourcées',
    recordsUnit: 'Entrées',
    dbActiveSub: 'Base décisionnelle locale active',
    annualProfitLabel: 'Objectif EBITDA annuel approuvé',
    annualContributionSub: 'Contribution opérationnelle annuelle planifiée',
    validDocsLabel: 'Certificats navires & ports valides',
    docsUnit: 'Documents officiels',
    docsSub: 'Classe, Carte Bleue P&I & Autorisations de quai',
    decisionTitleLabel: 'INTITULÉ DE DÉCISION',
    decisionTitlePlaceholder: 'ex. Validation 2e rotation Kuşadası–Samos',
    corridorCodeLabel: 'CODE CORRIDOR',
    citationLabel: 'SOURCE / PIÈCE JUSTIFICATIVE',
    citationPlaceholder: 'ex. Rapport Conseil #2026-09',
    annualTargetLabel: 'CIBLE ANNUELLE (€)',
    commitBtn: 'Enregistrer',
    memoryHeading: 'Mémoire décisionnelle sourcée',
    loadingText: 'Chargement de la mémoire d’entreprise...',
    corridorWord: 'Corridor',
    sourceWord: 'Source',
    dateWord: 'Date',
    vaultHeading: 'Coffre des certificats & contrats flotte',
    validityWord: 'Validité',
    addDocTitle: 'Ajouter un document / certificat',
    docNameLabel: 'INTITULÉ DU DOCUMENT',
    docNamePlaceholder: 'ex. Renouvellement P&I Blue Card',
    docTypeLabel: 'TYPE',
    vesselImoLabel: 'IMO NAVIRE',
    validUntilLabel: 'VALABLE JUSQU’AU',
    addDocBtn: 'Ajouter au coffre',
    pqcSealLabel: 'Sceau post-quantique',
    chainValidLabel: 'Chaîne vérifiée',
    chainInvalidLabel: 'Erreur de chaîne',
    syncNodeLabel: 'Nœud de synchro Navire–Bureau',
    causalRecordWord: 'entrées causales',
    chainHeadLabel: 'Tête de chaîne',
    vaultSearchPlaceholder: 'Recherche sémantique multilingue (TR/EN/EL/FR, ex. douane, classe, assurance)...',
    vaultSearchResultsLabel: 'Correspondances Sémantiques',
    vaultSearchEmpty: 'Aucun document trouvé pour cette requête.',
    crdtSyncBtn: 'Synchroniser δ-CRDT',
    crdtSyncingBtn: 'Synchronisation...',
    crdtDaemonSynced: 'Station CARBON δ-CRDT Convergée',
    crdtLocalSynced: 'δ-CRDT Hors Ligne Vérifié',
    crdtDeviceSynced: 'Enregistré chiffré sur cet appareil',
    crdtDeviceCloudSynced: 'Enregistré sur cet appareil et synchronisé avec vos autres appareils',
    docTypeOptions: {
      CLASS_CERT: 'Certificat de classe (CLASS_CERT)',
      P_AND_I_BLUE_CARD: 'Carte Bleue P&I (P_AND_I_BLUE_CARD)',
      BERTH_PERMIT: 'Autorisation de quai (BERTH_PERMIT)',
      ISM_SMC: 'Certificat ISM (ISM_SMC)',
    },
  },
};

type GBrainUi = (typeof GBRAIN_UI)[CaelusLocale];

/** Eşitleme sonucunu hangi yoldan geldiğine göre adlandırır (daemon, masaüstü cihaz, yerel özet). */
export function crdtSyncLabel(result: DaemonCrdtSyncResult & { cloud?: string }, ui: GBrainUi): string {
  if (result.mode === 'carbon_daemon') return ui.crdtDaemonSynced;
  if (result.mode === 'desktop_device') {
    return result.cloud === 'synced' ? ui.crdtDeviceCloudSynced : ui.crdtDeviceSynced;
  }
  return ui.crdtLocalSynced;
}

export const GBrainCorporateTab: React.FC = () => {
  const { locale } = useI18n();
  const ui = GBRAIN_UI[locale] ?? GBRAIN_UI.tr;

  const [decisions, setDecisions] = useState<CorporateDecisionRecord[]>([]);
  const [documents, setDocuments] = useState<CorporateDocumentRecord[]>([]);
  const [totalEbitda, setTotalEbitda] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [pqcDiag, setPqcDiag] = useState<CorporatePqcCrdtDiagnostics | null>(null);

  const [title, setTitle] = useState('');
  const [corridor, setCorridor] = useState('NLRTM-SGSIN');
  const [citation, setCitation] = useState('');
  const [ebitdaInput, setEbitdaInput] = useState('420000');

  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState('CLASS_CERT');
  const [docImo, setDocImo] = useState('9444247');
  const [docValidUntil, setDocValidUntil] = useState('2027-12-31');
  const [vaultQuery, setVaultQuery] = useState('');
  const [crdtSyncing, setCrdtSyncing] = useState(false);
  const [lastCrdtSync, setLastCrdtSync] = useState<DaemonCrdtSyncResult | null>(null);

  const handleSyncCrdt = async () => {
    setCrdtSyncing(true);
    try {
      const res = await syncCorporateCrdtWithDaemon();
      setLastCrdtSync(res);
      const diag = await getCorporatePqcCrdtDiagnostics();
      setPqcDiag(diag);
    } finally {
      setCrdtSyncing(false);
    }
  };

  const semanticVaultHits = useMemo(() => {
    const q = vaultQuery.trim();
    if (!q) return [];
    const corpus = [
      ...decisions.map((d) => ({
        id: `dec-${d.id}`,
        title: d.decision_title,
        category: d.corridor_code,
        sourceOrigin: d.citation_source,
        content: `${d.decision_title} ${d.corridor_code} ${d.citation_source} ${d.created_at}`,
      })),
      ...documents.map((doc) => ({
        id: `doc-${doc.id}`,
        title: doc.doc_title,
        category: doc.doc_type,
        sourceOrigin: `IMO ${doc.vessel_imo}`,
        content: `${doc.doc_title} ${doc.doc_type} IMO ${doc.vessel_imo} ${doc.valid_until}`,
      })),
    ];
    return rankSemanticDocumentsOffline(corpus, q, 6);
  }, [vaultQuery, decisions, documents]);

  useEffect(() => {
    let active = true;
    Promise.all([listCorporateMemorySnapshot(), getCorporatePqcCrdtDiagnostics()])
      .then(([snap, diag]) => {
        if (!active) return;
        setDecisions(snap.decisions);
        setDocuments(snap.documents);
        setTotalEbitda(snap.totalPlannedEbitdaEur);
        setPqcDiag(diag);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAddDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !citation.trim()) return;
    const rows = await addCorporateDecisionRecord({
      decisionTitle: title,
      corridorCode: corridor,
      citationSource: citation,
      expectedAnnualEbitdaEur: Number(ebitdaInput) || 0,
    });
    setDecisions(rows);
    setTotalEbitda(rows.reduce((acc, r) => acc + r.expected_annual_ebitda_eur, 0));
    getCorporatePqcCrdtDiagnostics().then(setPqcDiag).catch(() => {});
    setTitle('');
    setCitation('');
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim()) return;
    const nextDocs = await addCompanyDocumentRecord({
      docTitle: docTitle.trim(),
      docType: docType.trim() || 'CLASS_CERT',
      vesselImo: docImo.replace(/\D/g, '') || '0000000',
      validUntil: docValidUntil.trim() || '2027-12-31',
    });
    setDocuments(nextDocs);
    setDocTitle('');
  };

  return (
    <div
      data-testid="gbrain-corporate-tab"
      style={{ display: 'flex', flexDirection: 'column', gap: '20px', paddingBottom: '28px' }}
    >
      {/* Üst Kurumsal İstatistik Kartları */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px' }}>
        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '12px',
            padding: '16px 18px',
          }}
        >
          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>{ui.decisionCountLabel}</div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginTop: '6px' }}>
            {decisions.length} {ui.recordsUnit}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--caelus-accent-cyan)', marginTop: '3px' }}>
            {ui.dbActiveSub}
          </div>
        </div>

        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '12px',
            padding: '16px 18px',
          }}
        >
          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>{ui.annualProfitLabel}</div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginTop: '6px' }}>
            {totalEbitda.toLocaleString(locale === 'tr' ? 'tr-TR' : 'en-US')} €
          </div>
          <div style={{ fontSize: '12px', color: 'var(--caelus-accent-cyan)', marginTop: '3px' }}>
            {ui.annualContributionSub}
          </div>
        </div>

        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '12px',
            padding: '16px 18px',
          }}
        >
          <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>{ui.validDocsLabel}</div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginTop: '6px' }}>
            {documents.length} {ui.docsUnit}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--caelus-accent-cyan)', marginTop: '3px' }}>
            {ui.docsSub}
          </div>
        </div>
      </div>

      {pqcDiag ? (
        <div
          data-testid="gbrain-pqc-crdt-status"
          className="caelus-frosted-panel"
          style={{
            borderRadius: '10px',
            padding: '10px 14px',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: '8px',
            fontSize: '12px',
            color: 'var(--caelus-ink-secondary)',
          }}
        >
          <span>
            {`${ui.pqcSealLabel} (${pqcDiag.alg}): `}
            <strong style={{ color: 'var(--caelus-ink-primary)' }}>
              {`${pqcDiag.verification.valid ? ui.chainValidLabel : ui.chainInvalidLabel} (${pqcDiag.sealedCount})`}
            </strong>
          </span>
          <span>
            {`${ui.syncNodeLabel} (${pqcDiag.crdtNodeId}): `}
            <strong style={{ color: 'var(--caelus-accent-cyan)' }}>
              {`${pqcDiag.crdtLogCount} ${ui.causalRecordWord} · ${ui.chainHeadLabel} ${pqcDiag.chainHead.slice(0, 12)}…`}
            </strong>
          </span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {lastCrdtSync && (
              <span data-testid="gbrain-crdt-sync-status" style={{ fontSize: '12px', color: '#34D399', fontWeight: 600 }}>
                {`${crdtSyncLabel(lastCrdtSync, ui)} (${lastCrdtSync.updatedEntries})${lastCrdtSync.crdtRootBlake3 ? ` • ${lastCrdtSync.crdtRootBlake3.slice(0, 10)}` : ''}`}
              </span>
            )}
            <button
              type="button"
              data-testid="gbrain-crdt-sync-btn"
              disabled={crdtSyncing}
              onClick={() => void handleSyncCrdt()}
              className="caelus-btn-ghost"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 9px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={11} className={crdtSyncing ? 'caelus-spin' : undefined} />
              <span>{crdtSyncing ? ui.crdtSyncingBtn : ui.crdtSyncBtn}</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* 4 Dilli Hibrit Semantik Kasa & Belge Arama Çubuğu */}
      <div
        data-testid="gbrain-semantic-search-bar"
        className="caelus-frosted-panel"
        style={{
          borderRadius: '12px',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Search size={15} color="var(--caelus-accent-cyan)" />
          <input
            type="search"
            data-testid="gbrain-semantic-search-input"
            className="caelus-input"
            value={vaultQuery}
            onChange={(e) => setVaultQuery(e.target.value)}
            placeholder={ui.vaultSearchPlaceholder}
            style={{
              flex: 1,
              borderRadius: '8px',
              padding: '7px 11px',
              fontSize: '12px',
            }}
          />
        </div>
        {vaultQuery.trim().length > 0 && (
          <div data-testid="gbrain-semantic-search-results" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--caelus-accent-cyan)' }}>
              {`${ui.vaultSearchResultsLabel} (${semanticVaultHits.length})`}
            </div>
            {semanticVaultHits.length === 0 ? (
              <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>{ui.vaultSearchEmpty}</div>
            ) : (
              semanticVaultHits.map((hit) => (
                <div
                  key={hit.doc.id}
                  style={{
                    background: 'rgba(11, 20, 38, 0.78)',
                    border: '1px solid var(--caelus-border-subtle)',
                    borderRadius: '8px',
                    padding: '8px 10px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--caelus-ink-primary)' }}>
                      {hit.doc.title}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)' }}>
                      {`${hit.doc.category || ''} • ${hit.doc.sourceOrigin || ''}`}
                    </div>
                  </div>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--caelus-accent-cyan)', whiteSpace: 'nowrap' }}>
                    {`BM25+Sem ${hit.score.toFixed(2)}`}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Yeni Kaynaklı Kurumsal Karar Ekleme */}
      <form
        onSubmit={handleAddDecision}
        className="caelus-frosted-panel"
        style={{
          borderRadius: '14px',
          padding: '18px 20px',
          display: 'grid',
          gridTemplateColumns: '1.6fr 0.8fr 1.4fr 0.9fr auto',
          gap: '10px',
          alignItems: 'end',
        }}
      >
        <div>
          <label htmlFor="gbrain-decision-title" style={{ display: 'block', fontSize: '12px', color: 'var(--caelus-ink-secondary)', marginBottom: '5px' }}>
            {ui.decisionTitleLabel}
          </label>
          <input
            id="gbrain-decision-title"
            type="text"
            className="caelus-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={ui.decisionTitlePlaceholder}
            style={{
              width: '100%',
              borderRadius: '8px',
              padding: '9px 11px',
              fontSize: '12.5px',
            }}
          />
        </div>
        <div>
          <label htmlFor="gbrain-corridor-code" style={{ display: 'block', fontSize: '12px', color: 'var(--caelus-ink-secondary)', marginBottom: '5px' }}>
            {ui.corridorCodeLabel}
          </label>
          <input
            id="gbrain-corridor-code"
            type="text"
            className="caelus-input"
            value={corridor}
            onChange={(e) => setCorridor(e.target.value)}
            style={{
              width: '100%',
              borderRadius: '8px',
              padding: '9px 11px',
              fontSize: '12.5px',
            }}
          />
        </div>
        <div>
          <label htmlFor="gbrain-citation-src" style={{ display: 'block', fontSize: '12px', color: 'var(--caelus-ink-secondary)', marginBottom: '5px' }}>
            {ui.citationLabel}
          </label>
          <input
            id="gbrain-citation-src"
            type="text"
            className="caelus-input"
            value={citation}
            onChange={(e) => setCitation(e.target.value)}
            placeholder={ui.citationPlaceholder}
            style={{
              width: '100%',
              borderRadius: '8px',
              padding: '9px 11px',
              fontSize: '12.5px',
            }}
          />
        </div>
        <div>
          <label htmlFor="gbrain-annual-target" style={{ display: 'block', fontSize: '12px', color: 'var(--caelus-ink-secondary)', marginBottom: '5px' }}>
            {ui.annualTargetLabel}
          </label>
          <input
            id="gbrain-annual-target"
            type="number"
            className="caelus-input"
            value={ebitdaInput}
            onChange={(e) => setEbitdaInput(e.target.value)}
            style={{
              width: '100%',
              borderRadius: '8px',
              padding: '9px 11px',
              fontSize: '12.5px',
            }}
          />
        </div>
        <button
          type="submit"
          className="caelus-btn-primary"
          style={{
            height: '38px',
            padding: '0 16px',
            borderRadius: '8px',
            fontSize: '12.5px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            cursor: 'pointer',
          }}
        >
          <PlusCircle size={15} />
          <span>{ui.commitBtn}</span>
        </button>
      </form>

      {/* İki Sütunlu Tablo: Karar Hafızası & Şirket Belgeleri */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: '16px' }}>
        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '14px',
            padding: '18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <Database size={16} color="var(--caelus-accent-cyan)" />
            <span style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
              {ui.memoryHeading}
            </span>
          </div>
          {loading ? (
            <div style={{ color: 'var(--caelus-ink-muted)', fontSize: '12.5px' }}>{ui.loadingText}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {decisions.map((d) => (
                <div
                  key={d.id}
                  style={{
                    background: 'rgba(11, 20, 38, 0.78)',
                    border: '1px solid var(--caelus-border-subtle)',
                    borderRadius: '9px',
                    padding: '11px 14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                      {d.decision_title}
                    </span>
                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--caelus-accent-cyan)' }}>
                      +{d.expected_annual_ebitda_eur.toLocaleString(locale === 'tr' ? 'tr-TR' : 'en-US')} €
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)', marginTop: '4px' }}>
                    {ui.corridorWord}: {d.corridor_code} • {ui.sourceWord}: {d.citation_source} • {ui.dateWord}: {d.created_at}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '14px',
            padding: '18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileCheck2 size={16} color="var(--caelus-accent-cyan)" />
            <span style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
              {ui.vaultHeading}
            </span>
          </div>

          <form
            onSubmit={handleAddDocument}
            style={{
              background: 'rgba(11, 20, 38, 0.64)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '9px',
              padding: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--caelus-accent-cyan)' }}>
              {ui.addDocTitle}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '8px' }}>
              <div>
                <label htmlFor="gbrain-doc-title" style={{ display: 'block', fontSize: '12px', color: 'var(--caelus-ink-secondary)', marginBottom: '3px' }}>
                  {ui.docNameLabel}
                </label>
                <input
                  id="gbrain-doc-title"
                  data-testid="gbrain-doc-title-input"
                  type="text"
                  className="caelus-input"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder={ui.docNamePlaceholder}
                  style={{ width: '100%', borderRadius: '6px', padding: '6px 9px', fontSize: '12px' }}
                />
              </div>
              <div>
                <label htmlFor="gbrain-doc-type" style={{ display: 'block', fontSize: '12px', color: 'var(--caelus-ink-secondary)', marginBottom: '3px' }}>
                  {ui.docTypeLabel}
                </label>
                <select
                  id="gbrain-doc-type"
                  className="caelus-input"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                  style={{ width: '100%', borderRadius: '6px', padding: '6px 9px', fontSize: '12px' }}
                >
                  <option value="CLASS_CERT">{ui.docTypeOptions.CLASS_CERT}</option>
                  <option value="P_AND_I_BLUE_CARD">{ui.docTypeOptions.P_AND_I_BLUE_CARD}</option>
                  <option value="BERTH_PERMIT">{ui.docTypeOptions.BERTH_PERMIT}</option>
                  <option value="ISM_SMC">{ui.docTypeOptions.ISM_SMC}</option>
                </select>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '8px', alignItems: 'end' }}>
              <div>
                <label htmlFor="gbrain-doc-imo" style={{ display: 'block', fontSize: '12px', color: 'var(--caelus-ink-secondary)', marginBottom: '3px' }}>
                  {ui.vesselImoLabel}
                </label>
                <input
                  id="gbrain-doc-imo"
                  type="text"
                  className="caelus-input"
                  value={docImo}
                  onChange={(e) => setDocImo(e.target.value)}
                  style={{ width: '100%', borderRadius: '6px', padding: '6px 9px', fontSize: '12px' }}
                />
              </div>
              <div>
                <label htmlFor="gbrain-doc-valid" style={{ display: 'block', fontSize: '12px', color: 'var(--caelus-ink-secondary)', marginBottom: '3px' }}>
                  {ui.validUntilLabel}
                </label>
                <input
                  id="gbrain-doc-valid"
                  type="date"
                  className="caelus-input"
                  value={docValidUntil}
                  onChange={(e) => setDocValidUntil(e.target.value)}
                  style={{ width: '100%', borderRadius: '6px', padding: '6px 9px', fontSize: '12px' }}
                />
              </div>
              <button
                type="submit"
                data-testid="gbrain-add-doc-btn"
                className="caelus-btn-primary"
                disabled={!docTitle.trim()}
                style={{
                  height: '32px',
                  padding: '0 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {ui.addDocBtn}
              </button>
            </div>
          </form>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {documents.map((doc) => (
              <div
                key={doc.id}
                style={{
                  background: 'rgba(11, 20, 38, 0.78)',
                  border: '1px solid var(--caelus-border-subtle)',
                  borderRadius: '9px',
                  padding: '11px 14px',
                }}
              >
                <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--caelus-ink-primary)' }}>
                  {doc.doc_title}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--caelus-ink-muted)', marginTop: '4px' }}>
                  {`${doc.doc_type} • IMO ${doc.vessel_imo} • ${ui.validityWord}: ${doc.valid_until}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
