/** Starting a voyage: which ship, from where to where, with what, which papers the port asks for and which agent. What is written so far is kept on this device. */
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { useVoyages } from '../../components/home/Voyages';
import { isValidImoCheckDigit } from '../../contracts/vessel';
import { loadShipCertificates } from '../../data/browserCertificateStore';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { getPortByUnlocode, searchMaritimePortsDynamic, type MaritimePort } from '../../data/portsRegistry';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { addVoyageDecision, createVoyage, type Voyage } from '../../voyage/voyageStore';
import { usePortLive } from '../port/usePortLive';
import { HorizonPage, PageField, PageRows, PageSection } from './HorizonPage';
import { PortField } from './PortField';
import { VOYAGE_CARGOES, VOYAGE_START_COPY, VOYAGE_STEPS, type VoyageCargo, type VoyageStep } from './voyageStartCopy';
import { useHorizonWords } from './words';

const ManifestCheckPanel = lazy(() => import('../../components/ManifestCheckPanel').then((m) => ({ default: m.ManifestCheckPanel })));

const DRAFT_KEY = 'caelus:voyage-draft';
const AGENTS_SHOWN = 8;

interface Draft {
  readonly imo: string;
  readonly from: string;
  readonly to: string;
  readonly cargo: VoyageCargo | null;
  readonly amount: string;
  /** What was chosen elsewhere in the app when the draft was last written; a later choice there wins over the draft. */
  readonly over: string;
}

/** A draft that cannot be read is no draft; nothing is filled in for it. */
function readDraft(): Partial<Draft> {
  try {
    const kept = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}') as Record<string, unknown>;
    const text = (key: string) => (typeof kept[key] === 'string' && kept[key] ? { [key]: kept[key] } : {});
    return { ...text('imo'), ...text('from'), ...text('to'), ...text('amount'), ...text('over'), ...((VOYAGE_CARGOES as readonly unknown[]).includes(kept.cargo) ? { cargo: kept.cargo as VoyageCargo } : {}) };
  } catch {
    return {};
  }
}

function keepDraft(draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Without storage the draft lives as long as the page.
  }
}

/** The port with that code, from the ports the app knows well or from the world's list. */
async function findPort(code: string): Promise<MaritimePort | null> {
  return getPortByUnlocode(code) ?? (await searchMaritimePortsDynamic(code).catch(() => [])).find((p) => p.unlocode === code) ?? null;
}

function usePort(code: string): MaritimePort | null {
  const [port, setPort] = useState<MaritimePort | null>(() => getPortByUnlocode(code) ?? null);
  useEffect(() => {
    let live = true;
    setPort(getPortByUnlocode(code) ?? null);
    if (code) void findPort(code).then((p) => { if (live) setPort(p); });
    return () => { live = false; };
  }, [code]);
  return port;
}

export function VoyageStartPage({ place, fleet, ship: atHand, from, to, onRoute, onAddShip, onMap, onFollow, onLog, onPort, onBreaks, onBack }: {
  readonly place: SeaPlace | null;
  readonly fleet: readonly VerifiedImoVessel[];
  /** The ship and the ports already chosen elsewhere in the app. */
  readonly ship: VerifiedImoVessel | null;
  readonly from: string;
  readonly to: string;
  /** Makes this the voyage in hand: its ports, and its ship when the fleet has it. */
  readonly onRoute: (from: MaritimePort, to: MaritimePort, imo: string | null) => void;
  readonly onAddShip: () => void;
  readonly onMap: () => void;
  readonly onFollow: () => void;
  readonly onLog: () => void;
  readonly onPort: () => void;
  readonly onBreaks: (question: string) => void;
  readonly onBack: () => void;
}) {
  const { locale } = useI18n();
  const copy = useHorizonWords('voyageStart', VOYAGE_START_COPY);
  const over = [atHand?.imo ?? '', from, to].join('|');
  const [draft, setDraft] = useState<Draft>(() => {
    const kept = readDraft();
    const chosen = kept.over === over ? {} : { ...(atHand && { imo: atHand.imo }), ...(from && { from }), ...(to && { to }) };
    return { imo: '', from: '', to: '', cargo: null, amount: '', ...kept, ...chosen, over };
  });
  const [step, setStep] = useState<VoyageStep>('ship');
  /** null until the step is settled; an empty name means it was put off. */
  const [agent, setAgent] = useState<string | null>(null);
  const [saved, setSaved] = useState<'new' | 'joined' | null>(null);
  const [voyages, applyVoyages] = useVoyages();
  const origin = usePort(draft.from);
  const destination = usePort(draft.to);
  const live = usePortLive(step === 'papers' || step === 'agent' ? destination : null, draft.imo || null);

  /** The newest draft: a port field answers late, once its list is here, and must not bring an older draft back. */
  const held = useRef(draft);
  const write = (part: Partial<Draft>) => {
    const next = { ...held.current, ...part, over };
    held.current = next;
    setDraft(next);
    keepDraft(next);
  };
  const ship = fleet.find((v) => v.imo === draft.imo) ?? null;
  const shipName = ship?.name ?? (draft.imo ? `IMO ${draft.imo}` : null);
  const cargoName = draft.cargo && [copy.cargoes[draft.cargo], draft.amount.trim()].filter(Boolean).join(', ');
  const routed = Boolean(origin && destination && origin.unlocode !== destination.unlocode);
  const soFar = [shipName, routed && `${origin!.name} – ${destination!.name}`, cargoName, agent].filter(Boolean).join('. ');
  /** The route is what a voyage cannot do without; the rest can be put off. */
  const reachable = (s: VoyageStep) => s === 'ship' || s === 'route' || routed;

  const entry = live.entry;
  const title =
    saved ? copy.saved
    : step === 'ship' ? copy.which
    : step === 'route' ? copy.where
    : step === 'cargo' ? copy.what
    : step === 'agent' ? (agent === null ? copy.agentFor(destination?.name ?? '') : copy.ready)
    : entry === undefined ? copy.papersReading
    : entry === null ? copy.papersUnread
    : entry.required === null ? copy.papersByShip
    : copy.papers(entry.required);

  const save = () => {
    if (!origin || !destination) return;
    const now = new Date().toISOString();
    const made = createVoyage(voyages, origin.unlocode, destination.unlocode, now);
    const note = [shipName && copy.note.ship(shipName), cargoName && copy.note.cargo(cargoName), agent && copy.note.agent(agent)].filter(Boolean).join(' ');
    applyVoyages(() => addVoyageDecision(made.list, made.voyage.id, note, now));
    onRoute(origin, destination, ship?.imo ?? null);
    keepDraft(null);
    setSaved(made.created ? 'new' : 'joined');
  };
  const again = () => {
    setDraft({ imo: '', from: '', to: '', cargo: null, amount: '', over });
    setAgent(null);
    setSaved(null);
    setStep('ship');
  };

  return (
    <HorizonPage testId="voyage-start-page" screen="voyage_start" title={title} place={place} onBack={onBack} lead={<p data-testid="voyage-so-far">{saved ? (saved === 'joined' ? copy.already : copy.savedLead) : soFar || copy.intro}</p>}>
      {saved ? (
        <PageSection title={copy.next} testId="voyage-saved">
          <ul className="hp-list">
            {([['route', onFollow], ['log', onLog], ['port', onPort]] as const).map(([id, open]) => (
              <li key={id}><button type="button" className="hp-word" data-testid={`voyage-open-${id}`} onClick={open}>{copy.links[id][0]}</button><small>{copy.links[id][1]}</small></li>
            ))}
          </ul>
          <div className="hp-row">
            <button type="button" className="hp-word" data-testid="voyage-breaks" onClick={() => onBreaks(copy.breaks)}>{copy.breaks}</button>
            <button type="button" className="hp-word" data-testid="voyage-again" onClick={again}>{copy.another}</button>
          </div>
        </PageSection>
      ) : (
        <>
          <div className="hp-tabs" role="group" aria-label={title}>
            {VOYAGE_STEPS.map((s) => (
              <button key={s} type="button" data-testid={`voyage-step-${s}`} aria-pressed={s === step} disabled={!reachable(s)} onClick={() => setStep(s)}>{copy.steps[s]}</button>
            ))}
          </div>
          {step === 'ship' && (
            <PageSection title={copy.steps.ship} testId="voyage-ship">
              {fleet.length > 0 && (
                <ul className="hp-list">
                  {fleet.map((v) => (
                    <li key={v.imo} aria-current={v.imo === draft.imo || undefined}>
                      <button type="button" className="hp-word" data-testid={`voyage-ship-${v.imo}`} onClick={() => { write({ imo: v.imo }); setStep('route'); }}>{v.name}</button>
                      <small>{v.hasVerifiedParticulars ? copy.size(v.loaMeters.toLocaleString(locale), v.draftMeters.toLocaleString(locale)) : copy.noSize}</small>
                    </li>
                  ))}
                </ul>
              )}
              <OtherShip copy={copy} start={ship ? '' : draft.imo} onUse={(imo) => { write({ imo }); setStep('route'); }} />
              <div className="hp-row">
                <button type="button" className="hp-word" data-testid="voyage-add-ship" onClick={onAddShip}>{copy.addShip}</button>
                <button type="button" className="hp-word" data-testid="voyage-no-ship" onClick={() => { write({ imo: '' }); setStep('route'); }}>{copy.noShip}</button>
              </div>
            </PageSection>
          )}
          {step === 'route' && (
            <PageSection title={copy.steps.route} note={draft.from && draft.from === draft.to ? <span role="alert">{copy.samePort}</span> : null} testId="voyage-route">
              <div className="hp-form">
                <PortField name={copy.from} hint={copy.portHint} code={origin ? `${origin.name} (${origin.unlocode})` : draft.from} testId="voyage-from" onCode={(code) => write({ from: code })} />
                <PortField name={copy.to} hint={copy.portHint} code={destination ? `${destination.name} (${destination.unlocode})` : draft.to} testId="voyage-to" onCode={(code) => { write({ to: code }); setAgent(null); }} />
              </div>
              <div className="hp-row">
                <button type="button" className="hp-act" data-testid="voyage-route-next" disabled={!routed} onClick={() => setStep('cargo')}>{copy.goOn}</button>
                <button type="button" className="hp-word" data-testid="voyage-map" onClick={onMap}>{copy.map}</button>
              </div>
            </PageSection>
          )}
          {step === 'cargo' && (
            <PageSection title={copy.steps.cargo} testId="voyage-cargo">
              <div className="hp-chips" role="group" aria-label={copy.what}>
                {VOYAGE_CARGOES.map((c) => <button key={c} type="button" data-testid={`voyage-cargo-${c}`} aria-pressed={c === draft.cargo} onClick={() => write({ cargo: c === draft.cargo ? null : c })}>{copy.cargoes[c]}</button>)}
              </div>
              <div className="hp-form">
                <PageField name={copy.amount}><input type="text" data-testid="voyage-amount" placeholder={copy.amountHint} value={draft.amount} onChange={(e) => write({ amount: e.target.value })} /></PageField>
              </div>
              <button type="button" className="hp-act" data-testid="voyage-cargo-next" onClick={() => setStep('papers')}>{copy.goOn}</button>
            </PageSection>
          )}
          {step === 'papers' && (
            <PageSection title={copy.papersFor(destination?.name ?? '')} testId="voyage-papers">
              <PageRows
                rows={[
                  { name: copy.certificates, value: draft.imo ? String(loadShipCertificates(draft.imo).length) : copy.unknown },
                  { name: copy.authority, value: entry?.authority?.name ?? copy.unknown },
                  { name: copy.inspection, value: entry?.psc?.name ?? copy.unknown },
                ]}
              />
              {entry && entry.documents.length > 0 && (
                <ul className="hp-list" data-testid="voyage-papers-list">
                  {entry.documents.map((d) => <li key={d.id}>{locale === 'tr' ? d.title.tr : d.title.en}{d.basis && <small>{d.basis}</small>}</li>)}
                </ul>
              )}
              <button type="button" className="hp-act" data-testid="voyage-papers-next" onClick={() => setStep('agent')}>{copy.goOn}</button>
            </PageSection>
          )}
          {step === 'agent' && (
            <PageSection title={copy.steps.agent} note={agent === null ? null : copy.unsaved} testId="voyage-agent">
              {agent === null ? (
                <>
                  {live.agents === undefined ? <p role="status">{copy.agentsReading}</p>
                    : live.agents === null ? <p>{copy.agentsUnread}</p>
                    : live.agents.agents.length === 0 ? <p>{copy.noAgents}</p>
                    : (
                      <ul className="hp-list">
                        {live.agents.agents.slice(0, AGENTS_SHOWN).map((a) => (
                          <li key={a.id}><button type="button" className="hp-word" data-testid={`voyage-agent-${a.id}`} onClick={() => setAgent(a.name)}>{a.name}</button>{a.verified && <small>{copy.verified}</small>}</li>
                        ))}
                      </ul>
                    )}
                  <button type="button" className="hp-word" data-testid="voyage-no-agent" onClick={() => setAgent('')}>{copy.noAgent}</button>
                </>
              ) : (
                <div className="hp-row">
                  <button type="button" className="hp-act" data-testid="voyage-save" disabled={!routed} onClick={save}>{copy.save}</button>
                  <button type="button" className="hp-word" data-testid="voyage-change-agent" onClick={() => setAgent(null)}>{copy.change}</button>
                </div>
              )}
            </PageSection>
          )}
        </>
      )}
      <Kept voyages={voyages} copy={copy} onOpen={(from1, to1) => { onRoute(from1, to1, null); onFollow(); }} />
      <PageSection title={copy.list} testId="voyage-list-check">
        <div className="hp-old"><Suspense fallback={null}><ManifestCheckPanel /></Suspense></div>
      </PageSection>
    </HorizonPage>
  );
}

type Copy = (typeof VOYAGE_START_COPY)['en'];

function OtherShip({ copy, start, onUse }: { readonly copy: Copy; readonly start: string; readonly onUse: (imo: string) => void }) {
  const [imo, setImo] = useState(start);
  const [bad, setBad] = useState(false);
  const use = (e: FormEvent) => {
    e.preventDefault();
    const clean = imo.trim();
    if (isValidImoCheckDigit(clean)) onUse(clean);
    else setBad(true);
  };
  return (
    <form className="hp-form" onSubmit={use}>
      <PageField name={copy.otherShip} error={bad ? copy.badImo : null}>
        <input type="text" inputMode="numeric" autoComplete="off" data-testid="voyage-imo" value={imo} onChange={(e) => { setImo(e.target.value); setBad(false); }} />
      </PageField>
      <button type="submit" className="hp-word" data-testid="voyage-use-imo" disabled={!imo.trim()}>{copy.useShip}</button>
    </form>
  );
}

function Kept({ voyages, copy, onOpen }: { readonly voyages: readonly Voyage[]; readonly copy: Copy; readonly onOpen: (from: MaritimePort, to: MaritimePort) => void }) {
  const { locale } = useI18n();
  const name = (code: string) => getPortByUnlocode(code)?.name ?? code;
  const open = async (v: Voyage) => {
    const [a, b] = await Promise.all([findPort(v.originCode), findPort(v.destCode)]);
    if (a && b) onOpen(a, b);
  };
  return (
    <PageSection title={copy.voyages} note={copy.voyagesNote} testId="voyage-kept">
      {voyages.length === 0 ? <p>{copy.noVoyages}</p> : (
        <ul className="hp-list">
          {voyages.map((v) => (
            <li key={v.id} data-testid={`voyage-kept-${v.id}`}>
              {`${name(v.originCode)} – ${name(v.destCode)}`}
              <small>{`${new Date(v.createdAt).toLocaleDateString(locale, { day: 'numeric', month: 'long' })}, ${copy.status[v.status]}`}</small>
              {v.events.filter((e) => e.kind === 'decision').slice(-1).map((e) => <small key={e.at}>{e.text}</small>)}
              <button type="button" className="hp-word" data-testid={`voyage-reopen-${v.id}`} onClick={() => void open(v)}>{copy.openVoyage}</button>
            </li>
          ))}
        </ul>
      )}
    </PageSection>
  );
}
