/** Documents and the vault: which document ends first, what was decided and on what ground, and where the records are kept. */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { rankSemanticDocumentsOffline } from '../../ai/localBrowserFallback';
import { isValidImoCheckDigit } from '../../contracts/vessel';
import {
  addCompanyDocumentRecord, addCorporateDecisionRecord, getCorporatePqcCrdtDiagnostics, listCorporateMemorySnapshot, syncCorporateCrdtWithDaemon,
  type CorporateDecisionRecord, type CorporateDocumentRecord, type CorporatePqcCrdtDiagnostics,
} from '../../corporate/gbrainPgliteStore';
import { readFigure } from '../../domain/dayEnd/variance';
import { byExpiry } from '../../domain/vault/expiry';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';
import { VAULT_COPY, VAULT_DOC_TYPES, type VaultCopy, type VaultDocType } from './vaultCopy';

/** Below this many days a document is one to act on. */
const SOON_DAYS = 90;
const NO_DOCUMENT = { title: '', type: VAULT_DOC_TYPES[0] as VaultDocType, imo: '', until: '' };
const NO_DECISION = { title: '', route: '', ground: '', target: '' };

export function VaultPage({ place, onVerify, onBack }: {
  readonly place: SeaPlace | null;
  /** Opens the encryption test and the software inventory. */
  readonly onVerify: () => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = VAULT_COPY[locale] ?? VAULT_COPY.en;
  const [documents, setDocuments] = useState<CorporateDocumentRecord[] | null>(null);
  const [decisions, setDecisions] = useState<CorporateDecisionRecord[]>([]);
  useEffect(() => {
    let live = true;
    void listCorporateMemorySnapshot().then((all) => {
      if (!live) return;
      setDocuments(all.documents);
      setDecisions(all.decisions);
    });
    return () => { live = false; };
  }, []);

  const [now] = useState(() => new Date());
  const sorted = useMemo(() => byExpiry(documents ?? [], now), [documents, now]);
  const first = sorted[0];
  const over = sorted.filter((d) => d.left !== null && d.left < 0).length;
  const title =
    !documents || !first ? copy.question
    : over > 0 ? copy.over(over)
    : first.left === null ? copy.noDates
    : first.left < SOON_DAYS ? copy.soon(first.left)
    : copy.calm;
  const lead = !documents ? copy.loading : !first ? copy.empty : first.left === null ? copy.writeDates : copy.first(first.document.doc_title);

  return (
    <HorizonPage testId="vault-page" screen="local_vault" title={title} place={place} onBack={onBack} lead={<p>{lead}</p>}>
      <PageSection title={copy.documents} note={copy.documentsNote}>
        <NewDocument copy={copy} onAdded={setDocuments} />
        {sorted.length > 0 && (
          <ul className="hp-list" data-testid="vault-documents">
            {sorted.map(({ document: d, left }) => (
              <li key={d.id} data-urgent={(left !== null && left < SOON_DAYS) || undefined}>
                {d.doc_title}
                <small>
                  {[copy.left(left), left !== null && d.valid_until, copy.types[d.doc_type as VaultDocType] ?? d.doc_type, /^\d{7}$/.test(d.vessel_imo) && `IMO ${d.vessel_imo}`].filter(Boolean).join(' · ')}
                </small>
              </li>
            ))}
          </ul>
        )}
      </PageSection>
      <Decisions copy={copy} decisions={decisions} onAdded={setDecisions} />
      <Search copy={copy} documents={documents ?? []} decisions={decisions} />
      <Keeping copy={copy} sealedAnew={decisions} onVerify={onVerify} />
    </HorizonPage>
  );
}

function NewDocument({ copy, onAdded }: { readonly copy: VaultCopy; readonly onAdded: (all: CorporateDocumentRecord[]) => void }) {
  const [typed, setTyped] = useState(NO_DOCUMENT);
  const badImo = typed.imo.trim() !== '' && !isValidImoCheckDigit(typed.imo.trim());
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!typed.title.trim() || badImo) return;
    // Emptied before the save, so that what is typed while it runs stays.
    setTyped(NO_DOCUMENT);
    onAdded(await addCompanyDocumentRecord({ docTitle: typed.title, docType: typed.type, vesselImo: typed.imo.replace(/\D/g, ''), validUntil: typed.until }));
  };
  return (
    <form className="hp-form" onSubmit={(e) => void add(e)}>
      <PageField name={copy.docName}>
        <input type="text" data-testid="gbrain-doc-title-input" value={typed.title} onChange={(e) => setTyped({ ...typed, title: e.target.value })} />
      </PageField>
      <PageField name={copy.docType}>
        <select data-testid="vault-doc-type" value={typed.type} onChange={(e) => setTyped({ ...typed, type: e.target.value as VaultDocType })}>
          {VAULT_DOC_TYPES.map((type) => <option key={type} value={type}>{copy.types[type]}</option>)}
        </select>
      </PageField>
      <PageField name={copy.docImo} error={badImo && typed.imo.trim().length >= 7 ? copy.badImo : null}>
        <input type="text" inputMode="numeric" data-testid="vault-doc-imo" aria-invalid={badImo || undefined} value={typed.imo} onChange={(e) => setTyped({ ...typed, imo: e.target.value })} />
      </PageField>
      <PageField name={copy.docUntil}>
        <input type="date" data-testid="vault-doc-until" value={typed.until} onChange={(e) => setTyped({ ...typed, until: e.target.value })} />
      </PageField>
      <button type="submit" className="hp-act" data-testid="gbrain-add-doc-btn" disabled={!typed.title.trim() || badImo}>{copy.addDocument}</button>
    </form>
  );
}

function Decisions({ copy, decisions, onAdded }: { readonly copy: VaultCopy; readonly decisions: readonly CorporateDecisionRecord[]; readonly onAdded: (all: CorporateDecisionRecord[]) => void }) {
  const [typed, setTyped] = useState(NO_DECISION);
  const target = typed.target.trim() === '' ? 0 : readFigure(typed.target);
  const ready = typed.title.trim() !== '' && typed.ground.trim() !== '' && target !== null;
  const total = decisions.reduce((sum, d) => sum + d.expected_annual_ebitda_eur, 0);
  const eur = (v: number) => `${v.toLocaleString(copy.locale)} €`;
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || target === null) return;
    setTyped(NO_DECISION);
    onAdded(await addCorporateDecisionRecord({ decisionTitle: typed.title, corridorCode: typed.route, citationSource: typed.ground, expectedAnnualEbitdaEur: target }));
  };
  const field = (key: keyof typeof NO_DECISION, name: string, error?: string | null) => (
    <PageField name={name} error={error}>
      <input type="text" inputMode={key === 'target' ? 'decimal' : undefined} data-testid={`vault-decision-${key}`} value={typed[key]} onChange={(e) => setTyped({ ...typed, [key]: e.target.value })} />
    </PageField>
  );
  return (
    <PageSection title={copy.decisions} note={copy.decisionsNote}>
      <form className="hp-form" onSubmit={(e) => void add(e)}>
        {field('title', copy.decision)}
        {field('ground', copy.ground)}
        {field('route', copy.route)}
        {field('target', copy.target, target === null ? copy.badFigure : null)}
        <button type="submit" className="hp-word" data-testid="vault-decision-add" disabled={!ready}>{copy.addDecision}</button>
      </form>
      {decisions.length > 0 && (
        <>
          {total !== 0 && <p>{copy.total(eur(total))}</p>}
          <ul className="hp-list" data-testid="vault-decisions">
            {decisions.map((d) => (
              <li key={d.id}>
                {d.decision_title}
                <small>{[d.citation_source, d.corridor_code, d.expected_annual_ebitda_eur !== 0 && eur(d.expected_annual_ebitda_eur), d.created_at].filter(Boolean).join(' · ')}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </PageSection>
  );
}

function Search({ copy, documents, decisions }: { readonly copy: VaultCopy; readonly documents: readonly CorporateDocumentRecord[]; readonly decisions: readonly CorporateDecisionRecord[] }) {
  const [query, setQuery] = useState('');
  const hits = useMemo(() => {
    if (!query.trim()) return [];
    const all = [
      ...decisions.map((d) => ({ id: `dec-${d.id}`, title: d.decision_title, category: d.corridor_code, sourceOrigin: d.citation_source, content: `${d.decision_title} ${d.corridor_code} ${d.citation_source} ${d.created_at}` })),
      ...documents.map((d) => ({ id: `doc-${d.id}`, title: d.doc_title, category: copy.types[d.doc_type as VaultDocType] ?? d.doc_type, sourceOrigin: d.valid_until, content: `${d.doc_title} ${d.doc_type} IMO ${d.vessel_imo} ${d.valid_until}` })),
    ];
    return rankSemanticDocumentsOffline(all, query, 6);
  }, [query, documents, decisions, copy]);
  return (
    <PageSection title={copy.search} note={copy.searchNote}>
      <div className="hp-ask">
        <input type="search" data-testid="gbrain-semantic-search-input" aria-label={copy.search} placeholder={copy.searchExample} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {query.trim() !== '' && (
        <div data-testid="gbrain-semantic-search-results" role="status">
          {hits.length === 0 ? <p>{copy.nothingFound}</p> : (
            <ul className="hp-list">
              {hits.map(({ doc }) => <li key={doc.id}>{doc.title}<small>{[doc.category, doc.sourceOrigin].filter((x) => x && !x.startsWith('UN')).join(' · ')}</small></li>)}
            </ul>
          )}
        </div>
      )}
    </PageSection>
  );
}

function Keeping({ copy, sealedAnew, onVerify }: { readonly copy: VaultCopy; readonly sealedAnew: readonly CorporateDecisionRecord[]; readonly onVerify: () => void }) {
  const [state, setState] = useState<CorporatePqcCrdtDiagnostics | null>(null);
  const [busy, setBusy] = useState(false);
  const [synced, setSynced] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void getCorporatePqcCrdtDiagnostics().then((d) => { if (live) setState(d); }).catch(() => {});
    return () => { live = false; };
  }, [sealedAnew]);
  const sync = async () => {
    setBusy(true);
    try {
      const { mode, ...rest } = (await syncCorporateCrdtWithDaemon()) as Awaited<ReturnType<typeof syncCorporateCrdtWithDaemon>> & { cloud?: string };
      setSynced(mode === 'carbon_daemon' ? copy.syncedStation : mode === 'local_offline_crdt' ? copy.noStation : rest.cloud === 'synced' ? copy.syncedCloud : copy.syncedDevice);
    } finally {
      setBusy(false);
    }
  };
  return (
    <PageSection title={copy.keeping} note={copy.keepingNote}>
      {state && (
        <PageRows
          rows={[
            { name: copy.seals, value: <span className={state.verification.valid ? undefined : 'hp-late'}>{state.sealedCount === 0 ? copy.noSeal : state.verification.valid ? copy.whole(state.sealedCount) : copy.broken}</span>, note: copy.sealsNote },
          ]}
        />
      )}
      <div className="hp-row">
        <button type="button" className="hp-word" data-testid="gbrain-crdt-sync-btn" disabled={busy} onClick={() => void sync()}>{copy.sync}</button>
        <button type="button" className="hp-word" data-testid="vault-verify" onClick={onVerify}>{copy.verify}</button>
      </div>
      {synced && <p role="status" data-testid="gbrain-crdt-sync-status">{synced}</p>}
    </PageSection>
  );
}
