/**
 * The Fleet Studio on the sea (K1b step 3), shown with `horizon_frame`.
 * The ship itself is the screen: its name, one line on what it does, and the tools one press away. Its
 * records are flat sections under the horizon. The old studio stays whole, as the detailed workshop.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import './fleet.css';
import type { CoreScreenContextPayload } from '../../components/ui/AskCoreContextButton';
import { FrameSheet } from '../../components/frame/FrameSheet';
import { companyApi, type ApiShip } from '../../data/companyApi';
import { loadVesselPhoto } from '../../core/vesselPhotoStore';
import { fleetVaultStore, normalizeCompanyId, useFleetVaultStore } from '../../data/fleetVaultStore';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { buildVoyageEtaUrl, fetchVoyageEta, type VoyageEtaResponse } from '../../data/voyageClient';
import { useI18n } from '../../i18n';
import type { ShipModel } from '../../naval/shipyard';
import type { ExtraViewKind } from '../../naval/shipyard/types';
import { UNKNOWN_SEA, type SeaForecast } from '../../sea/forecast';
import { PortEntryPanel } from '../../views/PortEntry/PortEntryPanel';
import { AddShip, type AddShipAgain, type OnTheSlip } from './AddShip';
import { FLEET_COPY, type FleetCopy, type LegacyWayId } from './fleetCopy';
import { companyShip, sealedShip, type FleetShip } from './fleetShip';
import { FilesPanel, ViewPanel } from './panels';
import { saveShip } from './saveShip';
import { ShipSections } from './ShipSections';
import { FIRST_VIEW, ShipStage, type ShipView } from './ShipStage';
import {
  builtMetrics,
  builtShip,
  forgetShip,
  layDown,
  loadLine,
  readPhoto,
  saveLine,
  yardExtraInput,
  yardInput,
  type PhotoLine,
  type StoredExtraView,
  type StoredLine,
  type YardBuildMetrics,
} from './yard';

const LAST = 'caelus.fleet-last-ship';
const readLast = (): string | null => {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
};
/** Ships named under the horizon; the rest are behind "All". */
const ON_STRIP = 8;
const KN_TO_MS = 0.514444;
const UNDER_WAY_KN = 0.5;

export interface FleetHorizonProps {
  readonly selectedVessel: VerifiedImoVessel | null;
  readonly homePort: string | null;
  /** A name or an IMO number the user asked for somewhere else. */
  readonly asked: string | null;
  readonly onSelectVessel: (vessel: VerifiedImoVessel) => void;
  readonly onStartVoyage: () => void;
  readonly onAskCore: (context: CoreScreenContextPayload) => void;
  readonly onOpenOnGlobe: (vessel: VerifiedImoVessel) => void;
  readonly onBack: () => void;
  /** The whole old studio. */
  readonly workshop: ReactNode;
}

/** The signed-in company's ships, or none; ships of this device are shown either way. */
function useCompanyShips(activeCompanyId: string | null): readonly { row: ApiShip; companyId: string }[] {
  const [ships, setShips] = useState<readonly { row: ApiShip; companyId: string }[]>([]);
  useEffect(() => {
    let alive = true;
    void companyApi
      .me()
      .then(async ({ companies }) => {
        const mine = companies.find((c) => normalizeCompanyId(c.id) === activeCompanyId) ?? companies[0];
        if (!mine) return [];
        const { ships: rows } = await companyApi.ships(mine.id);
        return rows.map((row) => ({ row, companyId: mine.id }));
      })
      .catch(() => [])
      .then((found) => {
        if (alive) setShips(found);
      });
    return () => { alive = false; };
  }, [activeCompanyId]);
  return ships;
}

/** Where the ship says it is, and the sea there. Undefined while the question is out. */
function useLive(imo: string | null): VoyageEtaResponse | null | undefined {
  const [live, setLive] = useState<{ imo: string; answer: VoyageEtaResponse | null } | null>(null);
  useEffect(() => {
    if (!imo) return;
    const stop = new AbortController();
    void fetchVoyageEta(buildVoyageEtaUrl({ imo }), stop.signal).then((answer) => {
      if (!stop.signal.aborted) setLive({ imo, answer });
    });
    return () => stop.abort();
  }, [imo]);
  return live && live.imo === imo ? live.answer : undefined;
}

type Twin =
  | { readonly state: 'looking' | 'building' }
  | { readonly state: 'none'; readonly why: keyof FleetCopy['noTwin'] }
  | { readonly state: 'built'; readonly model: ShipModel; readonly fresh: boolean };
interface Adding {
  /** A number given somewhere else. */
  readonly imo: string | null;
  /** The ship of the fleet whose twin is built, or built again. */
  readonly again: AddShipAgain | null;
}
const FIRST_SHIP: Adding = { imo: null, again: null };
interface Papers {
  readonly photo: Blob | null;
  readonly line: PhotoLine | null;
  readonly stored: StoredLine | null;
  readonly hasOwnPrimary: boolean;
  readonly metrics: YardBuildMetrics | null;
}

async function decodeExtraViews(list: readonly StoredExtraView[] | undefined) {
  if (!list?.length) return [];
  return Promise.all(
    list.map(async (ev) =>
      yardExtraInput(await readPhoto(ev.blob), ev.view, ev.line, {
        sisterConfirmed: ev.sisterConfirmed,
        sisterOf: ev.sisterOf,
      }),
    ),
  );
}

/** Builds the ship again from its own photo and line; both are on this device. */
function useTwin(ship: FleetShip | null, version: number): { twin: Twin; papers: Papers } {
  const [twin, setTwin] = useState<Twin>({ state: 'looking' });
  const [papers, setPapers] = useState<Papers>({ photo: null, line: null, stored: null, hasOwnPrimary: false, metrics: null });
  const { imo, lengthM, beamM, draftM, grossTonnage } = ship ?? { imo: null, lengthM: null, beamM: null, draftM: null, grossTonnage: null };
  useEffect(() => {
    if (!ship || !imo) return;
    let alive = true;
    const say = (next: Twin) => { if (alive) setTwin(next); };
    void (async () => {
      const stored = await loadLine(imo);
      const ownSaved = (await loadVesselPhoto(imo))?.blob ?? null;
      const fallbackOwn = ownSaved ?? (stored?.sisterOf ? null : await ship.photo());
      // A sister ship's photo lives only in `stored.primaryBlob`, never in `vesselPhotoStore`.
      const photo = stored?.sisterOf ? (stored.primaryBlob ?? null) : ((stored && ownSaved) || fallbackOwn);
      if (!alive) return;
      const hasOwnPrimary = !stored?.sisterOf && Boolean(ownSaved ?? fallbackOwn);
      if (!lengthM || !beamM || !draftM) {
        setPapers({ photo, line: stored?.line ?? null, stored, hasOwnPrimary, metrics: null });
        return say({ state: 'none', why: 'noSize' });
      }
      const ready = builtShip(imo);
      if (ready) {
        setPapers({ photo, line: stored?.line ?? null, stored, hasOwnPrimary, metrics: builtMetrics(imo) });
        return say({ state: 'built', model: ready, fresh: false });
      }
      if (!photo) {
        setPapers({ photo: null, line: stored?.line ?? null, stored, hasOwnPrimary: false, metrics: null });
        return say({ state: 'none', why: 'noPhoto' });
      }
      if (!stored) {
        setPapers({ photo, line: null, stored: null, hasOwnPrimary, metrics: null });
        return say({ state: 'none', why: 'noLine' });
      }
      say({ state: 'building' });
      try {
        const extraViews = await decodeExtraViews(stored.extraViews);
        const input = yardInput(
          await readPhoto(photo),
          stored.line,
          { lengthM, beamM, draftM, grossTonnage },
          stored.kind,
          {
            ...(stored.sisterOf ? { sisterConfirmed: stored.sisterConfirmed, sisterOf: stored.sisterOf } : {}),
            ...(extraViews.length ? { extraViews } : {}),
          },
        );
        const result = await layDown(imo, input);
        if (!alive) return;
        setPapers({ photo, line: stored.line, stored, hasOwnPrimary, metrics: builtMetrics(imo) });
        say(result.ok ? { state: 'built', model: result.ship, fresh: true } : { state: 'none', why: 'noLine' });
      } catch {
        if (!alive) return;
        setPapers({ photo, line: stored.line, stored, hasOwnPrimary, metrics: null });
        say({ state: 'none', why: 'noLine' });
      }
    })();
    return () => {
      alive = false;
      setTwin({ state: 'looking' });
      setPapers({ photo: null, line: null, stored: null, hasOwnPrimary: false, metrics: null });
    };
    // `ship` is rebuilt with every change of the store; these are what the twin depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imo, lengthM, beamM, draftM, grossTonnage, version]);
  return { twin, papers };
}

function stateLine(copy: FleetCopy, live: VoyageEtaResponse | null | undefined): string {
  if (live === undefined) return copy.state.waiting;
  const at = live?.position;
  if (!at) return copy.state.noPosition;
  const words: string[] = [];
  if (at.sogKn !== null) {
    words.push(at.sogKn > UNDER_WAY_KN ? copy.state.underWay(at.sogKn.toLocaleString(copy.locale, { maximumFractionDigits: 1 })) : copy.state.still);
  }
  if (at.reportedAtUtc) {
    const when = new Date(at.reportedAtUtc);
    const today = when.toDateString() === new Date().toDateString();
    words.push(copy.state.seenAt(when.toLocaleString(copy.locale, { ...(today ? {} : { day: 'numeric', month: 'long' }), hour: '2-digit', minute: '2-digit' })));
  }
  if (at.headingDeg === null && at.cogDeg === null) words.push(copy.state.noHeading);
  return words.join(' ');
}

const seaFrom = (live: VoyageEtaResponse | null | undefined): SeaForecast => {
  const at = live?.position;
  if (!at) return UNKNOWN_SEA;
  const s = live.seaAtShip;
  return {
    ...UNKNOWN_SEA,
    // The model writes 0 for enclosed waters it does not compute.
    waveM: s?.waveHeightM || null, periodS: s?.wavePeriodS || null, waveFromDeg: s?.waveFromDeg ?? null,
    windMs: s?.windKn == null ? null : s.windKn * KN_TO_MS, windFromDeg: s?.windFromDeg ?? null,
    place: { lat: at.lat, lon: at.lon }, timeMs: Date.parse(live.computedAtUtc),
  };
};

export function FleetHorizon({ selectedVessel, homePort, asked, onSelectVessel, onStartVoyage, onAskCore, onOpenOnGlobe, onBack, workshop }: FleetHorizonProps) {
  const { locale } = useI18n();
  const copy = FLEET_COPY[locale] ?? FLEET_COPY.en;
  const vault = useFleetVaultStore();
  const settled = vault.hydrated;
  useEffect(() => {
    void fleetVaultStore.hydrateFromIdb();
  }, []);
  const companyShips = useCompanyShips(vault.activeCompanyId);
  const ships = useMemo<readonly FleetShip[]>(() => {
    const sealed = new Map(vault.vessels.map((v) => [v.imo, sealedShip(v)]));
    const listed = new Set(companyShips.map(({ row }) => row.imo));
    return [
      // The company's own record leads; the rest of the app still needs the vessel sealed on this device.
      ...companyShips.map(({ row, companyId }) => ({ ...companyShip(row, companyId), vessel: sealed.get(row.imo)?.vessel ?? null })),
      ...[...sealed.values()].filter((s) => !listed.has(s.imo)),
    ];
  }, [vault.vessels, companyShips]);

  const [chosen, setChosen] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [slip, setSlip] = useState<OnTheSlip | null>(null);
  const [panel, setPanel] = useState<'view' | 'files' | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [inWorkshop, setInWorkshop] = useState(false);
  const [view, setView] = useState<ShipView>(FIRST_VIEW);

  const ship = useMemo(
    () => [chosen, selectedVessel?.imo, readLast()].map((imo) => ships.find((s) => s.imo === imo)).find(Boolean) ?? ships[0] ?? null,
    [ships, chosen, selectedVessel?.imo],
  );
  const sealedRecord = useMemo(
    () => (ship ? vault.vessels.find((v) => v.imo === ship.imo) ?? null : null),
    [vault.vessels, ship],
  );
  const live = useLive(ship?.imo ?? null);
  const { twin, papers } = useTwin(ship, version);
  const sea = useMemo(() => seaFrom(live), [live]);

  const open = useCallback(
    (next: FleetShip) => {
      setChosen(next.imo);
      setPanel(null);
      setShowAll(false);
      setView((v) => ({ ...FIRST_VIEW, light: v.light }));
      try {
        localStorage.setItem(LAST, next.imo);
      } catch {
        // The ship is only not remembered.
      }
      if (next.vessel) onSelectVessel(next.vessel);
    },
    [onSelectVessel],
  );

  const wish = useCallback(
    (words: string) => {
      const digits = words.replace(/\D/g, '');
      const q = words.trim().toLocaleLowerCase(copy.locale);
      const known = ships.find((s) => (digits.length === 7 ? s.imo === digits : s.name.toLocaleLowerCase(copy.locale).includes(q)));
      if (known) return open(known);
      if (digits.length === 7) setAdding({ imo: digits, again: null });
    },
    [ships, open, copy.locale],
  );
  useEffect(() => {
    if (asked && settled) wish(asked);
    // A question is answered once, not again whenever the fleet changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, settled]);
  useEffect(() => {
    const onOpenImo = (e: Event) => {
      const imo = (e as CustomEvent<{ imo?: string }>).detail?.imo;
      if (imo) wish(imo);
    };
    window.addEventListener('caelus:open-imo-fleet-studio', onOpenImo);
    return () => window.removeEventListener('caelus:open-imo-fleet-studio', onOpenImo);
  }, [wish]);

  const stopAdding = () => {
    setAdding(null);
    setSlip(null);
  };
  const toWorkshop = (legacyWay?: LegacyWayId) => {
    setPanel(null);
    setInWorkshop(true);
    if (legacyWay && typeof window !== 'undefined') {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('caelus:select-legacy-3d-way', { detail: { way: legacyWay } }));
      }, 0);
    }
  };

  const rebuildWithExtraViews = useCallback(
    async (nextExtras: readonly StoredExtraView[]): Promise<string | null> => {
      if (!ship || !papers.photo || !papers.stored || !ship.lengthM || !ship.beamM || !ship.draftM) {
        return copy.add.photoBad;
      }
      try {
        const extraInputs = await decodeExtraViews(nextExtras);
        const input = yardInput(
          await readPhoto(papers.photo),
          papers.stored.line,
          { lengthM: ship.lengthM, beamM: ship.beamM, draftM: ship.draftM, grossTonnage: ship.grossTonnage },
          papers.stored.kind,
          {
            ...(papers.stored.sisterOf ? { sisterConfirmed: papers.stored.sisterConfirmed, sisterOf: papers.stored.sisterOf } : {}),
            ...(extraInputs.length ? { extraViews: extraInputs } : {}),
          },
        );
        forgetShip(ship.imo);
        const result = await layDown(ship.imo, input);
        if (!result.ok) return copy.line.states[result.reason];
        const nextStored: StoredLine = { ...papers.stored, extraViews: nextExtras };
        await saveLine(ship.imo, nextStored);
        await saveShip(ship, papers.photo, result.ship, papers.stored.sisterOf ? { photoIsSister: true } : undefined);
        setVersion((v) => v + 1);
        return null;
      } catch {
        return copy.add.saveFailed;
      }
    },
    [ship, papers, copy],
  );

  const handleApplyExtraView = useCallback(
    async (extra: StoredExtraView): Promise<string | null> => {
      const rest = (papers.stored?.extraViews ?? []).filter((x) => x.view !== extra.view);
      return rebuildWithExtraViews([...rest, extra]);
    },
    [papers.stored?.extraViews, rebuildWithExtraViews],
  );

  const handleRemoveExtraView = useCallback(
    async (viewKind: ExtraViewKind): Promise<void> => {
      const rest = (papers.stored?.extraViews ?? []).filter((x) => x.view !== viewKind);
      await rebuildWithExtraViews(rest);
    },
    [papers.stored?.extraViews, rebuildWithExtraViews],
  );

  if (inWorkshop) {
    return (
      <div className="fl-workshop" data-testid="fleet-workshop">
        <button type="button" className="fl-word" data-testid="fleet-workshop-back" onClick={() => setInWorkshop(false)}>{copy.back}</button>
        {workshop}
      </div>
    );
  }

  const empty = settled && ships.length === 0;
  const add = adding ?? (empty ? FIRST_SHIP : null);
  const model = add ? (slip?.model ?? null) : twin.state === 'built' ? twin.model : null;
  const at = live?.position ?? null;

  return (
    <div className="fl-root" data-testid="fleet-horizon">
      <ShipStage
        ship={add ? (slip?.ship ?? null) : ship}
        model={model}
        view={add ? FIRST_VIEW : view}
        onView={add ? () => {} : setView}
        sea={sea}
        heading={at?.headingDeg ?? at?.cogDeg ?? null}
        speedKn={add ? 0 : (at?.sogKn ?? 0)}
        rising={add !== null || (twin.state === 'built' && twin.fresh)}
        narrowed={panel !== null}
        copy={copy.stage}
      >
        <div className="fl-sky">
          <p>
            <button type="button" className="fl-word" data-testid="fleet-back" onClick={onBack}>{copy.back}</button>
            <span>{copy.studio}</span>
          </p>
          <h2 data-testid="fleet-title">{add ? (slip?.title ?? copy.add.which) : (ship?.name ?? copy.studio)}</h2>
        </div>
        {add ? (
          <div className="fl-water">
            <AddShip
              key={add.imo ?? add.again?.ship.imo ?? 'new'}
              copy={copy}
              firstImo={add.imo}
              again={add.again}
              empty={empty}
              onStage={setSlip}
              onCancel={stopAdding}
              onWorkshop={toWorkshop}
              onSaved={(vessel) => {
                stopAdding();
                setChosen(vessel.imo);
                setVersion((v) => v + 1);
                onSelectVessel(vessel);
              }}
            />
          </div>
        ) : ship ? (
          <div className="fl-water" data-under-panel={panel ? 'true' : undefined}>
            <p data-testid="fleet-state">
              {stateLine(copy, live)}
              {twin.state === 'none' && ` ${copy.noTwin[twin.why]}`}
              {twin.state === 'building' && ` ${copy.building}`}
            </p>
            <div className="fl-row">
              <button type="button" className="fl-act" data-testid="fleet-start-voyage" onClick={() => { if (ship.vessel) onSelectVessel(ship.vessel); onStartVoyage(); }}>{copy.acts.voyage}</button>
              {(twin.state === 'none' || twin.state === 'built') && (
                <button
                  type="button"
                  className="fl-word"
                  data-testid="fleet-build-twin"
                  onClick={() => {
                    setPanel(null);
                    setAdding({
                      imo: null,
                      again: {
                        ship,
                        photo: papers.photo,
                        line: papers.line,
                        sisterConfirmed: papers.stored?.sisterConfirmed,
                        sisterOf: papers.stored?.sisterOf,
                        extraViews: papers.stored?.extraViews,
                      },
                    });
                  }}
                >
                  {twin.state === 'built' ? copy.acts.redo : copy.acts.twin}
                </button>
              )}
              <button type="button" className="fl-word" data-testid="fleet-view" aria-expanded={panel === 'view'} onClick={() => setPanel(panel === 'view' ? null : 'view')}>{copy.acts.view}</button>
              <button type="button" className="fl-word" data-testid="fleet-files" aria-expanded={panel === 'files'} onClick={() => setPanel(panel === 'files' ? null : 'files')}>{copy.acts.files}</button>
              <button type="button" className="fl-word" data-testid="fleet-ask" onClick={() => onAskCore({ screenId: 'fleet_studio', shipImo: ship.imo, shipName: ship.name })}>{copy.acts.ask}</button>
            </div>
            <div className="fl-row fl-strip" role="group" aria-label={copy.yourShips}>
              {ships.slice(0, ON_STRIP).map((s) => (
                <button key={s.imo} type="button" data-testid={`fleet-ship-${s.imo}`} aria-pressed={s.imo === ship.imo} onClick={() => open(s)}>
                  {/* The bar is as long as the ship is, next to the others. */}
                  <i aria-hidden="true" style={{ width: Math.min(92, Math.max(16, (s.lengthM ?? 0) * 0.36)) }} />
                  {s.name}
                </button>
              ))}
              {ships.length > ON_STRIP && <button type="button" className="fl-word" data-testid="fleet-all" onClick={() => setShowAll(true)}>{copy.allShips(ships.length)}</button>}
              <button type="button" className="fl-word" data-testid="fleet-add-ship" onClick={() => { setPanel(null); setAdding(FIRST_SHIP); }}>{copy.acts.add}</button>
            </div>
          </div>
        ) : null}
        {!add && ship && panel === 'view' && (
          <ViewPanel
            copy={copy.view} title={copy.acts.view} close={copy.close} view={view} onView={setView} built={model !== null}
            onMap={ship.vessel ? () => onOpenOnGlobe(ship.vessel!) : null} onClose={() => setPanel(null)}
          />
        )}
        {!add && ship && panel === 'files' && (
          <FilesPanel copy={copy.files} title={copy.acts.files} close={copy.close} ship={ship} model={model} onWorkshop={() => toWorkshop()} onClose={() => setPanel(null)} />
        )}
      </ShipStage>
      {!add && ship && (
        <ShipSections
          copy={copy}
          ship={ship}
          model={model}
          live={live ?? null}
          storedYard={papers.stored}
          hasOwnPrimaryPhoto={papers.hasOwnPrimary}
          buildMetrics={papers.metrics}
          sealedRecord={sealedRecord}
          onApplyExtraView={papers.stored && papers.photo ? handleApplyExtraView : undefined}
          onRemoveExtraView={papers.stored && papers.photo ? handleRemoveExtraView : undefined}
          onEdit={() => toWorkshop()}
          onWorkshop={() => toWorkshop()}
          portEntry={<PortEntryPanel key={ship.imo} imo={ship.imo} defaultUnlocode={homePort} locale={locale} />}
        />
      )}
      {showAll && <AllShips copy={copy} ships={ships} onOpen={open} onClose={() => setShowAll(false)} />}
    </div>
  );
}

function AllShips({ copy, ships, onOpen, onClose }: { readonly copy: FleetCopy; readonly ships: readonly FleetShip[]; readonly onOpen: (ship: FleetShip) => void; readonly onClose: () => void }) {
  const [words, setWords] = useState('');
  const q = words.trim().toLocaleLowerCase(copy.locale);
  const found = ships.filter((s) => s.name.toLocaleLowerCase(copy.locale).includes(q) || s.imo.includes(q));
  return (
    <FrameSheet title={copy.allTitle} closeLabel={copy.close} testId="fleet-all-sheet" onClose={onClose}>
      <div className="fl-ask">
        <input type="search" aria-label={copy.find} placeholder={copy.find} value={words} onChange={(e) => setWords(e.target.value)} />
      </div>
      {found.length === 0 && <p>{copy.noneFound}</p>}
      <ul className="fl-list">
        {found.map((s) => (
          <li key={s.imo}>
            <button type="button" onClick={() => onOpen(s)}>
              {s.name}
              <small>{[`IMO ${s.imo}`, s.lengthM ? copy.stage.metres(s.lengthM) : null, s.flag].filter(Boolean).join(', ')}</small>
            </button>
          </li>
        ))}
      </ul>
    </FrameSheet>
  );
}
