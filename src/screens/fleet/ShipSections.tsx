/** The ship's page below the horizon: flat sections, each a heading and its rows. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { sha256HexSync } from '../../core/provenance';
import type { SealedFleetVesselRecord } from '../../data/fleetVaultStore';
import { useRapidsLakehouseStore } from '../../data/rapidsLakehouseStore';
import type { VoyageEtaResponse } from '../../data/voyageClient';
import type { ShipModel } from '../../naval/shipyard';
import type { ExtraViewKind, PhotoPixels } from '../../naval/shipyard/types';
import { positionLabel } from '../../sea/useSeaHere';
import type { FleetCopy } from './fleetCopy';
import { dimensionProvenanceOf, fieldProvenanceNote, type FleetShip } from './fleetShip';
import { LineOnPhoto } from './LineOnPhoto';
import {
  END_VIEW_LINE,
  FIRST_LINE,
  readPhoto,
  type PhotoLine,
  type StoredExtraView,
  type StoredLine,
  type YardBuildMetrics,
} from './yard';

interface Row {
  readonly name: string;
  readonly value: string;
  readonly note?: string | null;
  readonly testId?: string;
}

function Section({ title, note, id, children }: { readonly title: string; readonly note?: string | null; readonly id: string; readonly children: ReactNode }) {
  return (
    <section className="fl-section" data-testid={`fleet-section-${id}`} aria-labelledby={`fl-${id}`}>
      <div>
        <h3 id={`fl-${id}`}>{title}</h3>
        {note && <p>{note}</p>}
      </div>
      <div>{children}</div>
    </section>
  );
}

const Rows = ({ rows }: { readonly rows: readonly Row[] }) => (
  <dl className="fl-rows">
    {rows.map(({ name, value, note, testId }) => (
      <div key={name} data-testid={testId}>
        <dt>{name}{note && <small>{note}</small>}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);

const EXTRA_SLOTS: readonly ExtraViewKind[] = ['otherSide', 'bow', 'stern'];
const HEX_128 = /^[0-9a-f]{128}$/i;

export function ShipSections({
  copy,
  ship,
  model,
  live,
  storedYard = null,
  hasOwnPrimaryPhoto = false,
  buildMetrics = null,
  sealedRecord = null,
  sparkNativeVerified = false,
  onApplyExtraView,
  onRemoveExtraView,
  onEdit,
  onWorkshop,
  portEntry,
}: {
  readonly copy: FleetCopy;
  readonly ship: FleetShip;
  readonly model: ShipModel | null;
  readonly live: VoyageEtaResponse | null;
  readonly storedYard?: StoredLine | null;
  readonly hasOwnPrimaryPhoto?: boolean;
  readonly buildMetrics?: YardBuildMetrics | null;
  readonly sealedRecord?: SealedFleetVesselRecord | null;
  readonly sparkNativeVerified?: boolean;
  readonly onApplyExtraView?: (extra: StoredExtraView) => Promise<string | null>;
  readonly onRemoveExtraView?: (view: ExtraViewKind) => Promise<void>;
  readonly onEdit: () => void;
  readonly onWorkshop: () => void;
  readonly portEntry: ReactNode;
}) {
  const n = (v: number, digits = 1) => v.toLocaleString(copy.locale, { maximumFractionDigits: digits });
  const orUnknown = (v: number | null, unit = '', digits = 1) => (v === null ? copy.unknown : `${n(v, digits)}${unit}`);
  const rapids = useRapidsLakehouseStore();

  const fingerprint = useMemo(
    () =>
      model && model.vertices.byteLength > 0
        ? sha256HexSync(new Uint8Array(model.vertices.buffer, model.vertices.byteOffset, model.vertices.byteLength))
        : null,
    [model],
  );

  const at = live?.position ?? null;
  const sea = live?.seaAtShip ?? null;
  const now: Row[] = at
    ? [
        { name: copy.now.position, value: positionLabel(at.lat, at.lon), note: at.source },
        { name: copy.now.speed, value: orUnknown(at.sogKn, ' kn'), note: at.cogDeg === null ? null : copy.now.course(n(at.cogDeg, 0)) },
        { name: copy.now.destination, value: live?.voyage.destination ?? copy.unknown, note: live?.voyage.destination ? copy.now.reported : null },
        // The model writes 0 for enclosed waters it does not compute.
        { name: copy.now.wave, value: orUnknown(sea?.waveHeightM || null, ' m') },
        { name: copy.now.wind, value: orUnknown(sea?.windKn ?? null, ' kn', 0) },
      ]
    : [];

  const dimProv = dimensionProvenanceOf(ship);
  const dimNote =
    !ship.lengthM && !ship.beamM && !ship.draftM
      ? null
      : dimProv === 'official'
        ? ship.sources.join(', ')
        : dimProv === 'manual'
          ? copy.identity.typedIn
          : copy.identity.sourceUnknown;
  const size = [ship.lengthM, ship.beamM, ship.draftM].map((v) => orUnknown(v));
  const identity: Row[] = [
    { name: copy.identity.imo, value: ship.imo },
    { name: copy.identity.mmsi, value: ship.mmsi ?? copy.unknown },
    { name: copy.identity.flag, value: ship.flag ?? copy.unknown, note: ship.flag ? fieldProvenanceNote(ship, 'flagIso2', copy) : null },
    { name: copy.identity.type, value: ship.typeText ?? (ship.kind ? copy.add.kinds[ship.kind] : copy.unknown) },
    { name: copy.identity.built, value: ship.buildYear === null ? copy.unknown : String(ship.buildYear), note: ship.buildYear ? fieldProvenanceNote(ship, 'buildYear', copy) : null },
    { name: copy.identity.tonnage, value: orUnknown(ship.grossTonnage, '', 0), note: ship.grossTonnage ? fieldProvenanceNote(ship, 'grossTonnage', copy) : null },
    { name: copy.identity.size, value: `${size.join(' × ')} m`, note: dimNote, testId: 'fleet-identity-size' },
  ];

  // Every row under "Perde arkası" requires a real live measurement; anything else displays `copy.behind.unverified` ("doğrulanmadı").
  const liveTriangles = buildMetrics?.triangles ?? null;
  const liveMs = buildMetrics?.buildMs ?? null;
  const verifiedSig =
    sealedRecord?.ed25519SignatureHex && HEX_128.test(sealedRecord.ed25519SignatureHex)
      ? sealedRecord.ed25519SignatureHex
      : null;
  const rapidsLive = rapids.synced && rapids.summary && rapids.summary.rowCount > 0 ? rapids.summary : null;
  const netCalls = buildMetrics?.measuredNetworkCalls ?? null;
  const u = copy.behind.unverified;

  const behindRows: readonly Row[] = [
    {
      name: copy.behind.fingerprint,
      value: fingerprint ? `${fingerprint.slice(0, 16)}…` : u,
      note: copy.behind.fingerprintNote,
      testId: 'fleet-behind-fingerprint',
    },
    {
      name: copy.behind.budget,
      value: liveTriangles !== null && liveMs !== null ? copy.behind.budgetValue(n(liveTriangles, 0), n(liveMs, 0)) : u,
      note: copy.behind.budgetNote,
      testId: 'fleet-behind-budget',
    },
    {
      name: copy.behind.prover,
      value: sparkNativeVerified ? 'SPARK' : u,
      note: copy.behind.proverNote,
      testId: 'fleet-behind-prover',
    },
    {
      name: copy.behind.seal,
      value: verifiedSig ? `${verifiedSig.slice(0, 16)}…` : u,
      note: copy.behind.sealNote,
      testId: 'fleet-behind-seal',
    },
    {
      name: copy.behind.rapids,
      value:
        rapidsLive !== null
          ? copy.behind.rapidsValue(n(rapidsLive.rowCount, 0), n(Math.max(1, Math.round(rapidsLive.sizeBytes / 1024)), 0))
          : u,
      note: copy.behind.rapidsNote,
      testId: 'fleet-behind-rapids',
    },
    {
      name: copy.behind.int8,
      value: u,
      note: copy.behind.int8Note,
      testId: 'fleet-behind-int8',
    },
    {
      name: copy.behind.network,
      value: netCalls === null ? u : netCalls === 0 ? copy.behind.networkZero : copy.behind.networkUsed(netCalls),
      note: copy.behind.networkNote,
      testId: 'fleet-behind-network',
    },
  ];

  const ownPhotoCount = useMemo(() => {
    if (model?.ownPhotoCount !== undefined) return model.ownPhotoCount;
    const primaryOwn = storedYard?.sisterOf ? 0 : hasOwnPrimaryPhoto ? 1 : 0;
    const extraOwn = (storedYard?.extraViews ?? []).filter((ev) => !ev.sisterOf).length;
    return primaryOwn + extraOwn;
  }, [model?.ownPhotoCount, storedYard, hasOwnPrimaryPhoto]);

  return (
    <div className="fl-page">
      {now.length > 0 && (
        <Section id="now" title={copy.now.title} note={copy.now.note}><Rows rows={now} /></Section>
      )}
      {model && <Proof copy={copy} model={model} n={n} />}
      {model && onApplyExtraView && (
        <PhotoViews
          copy={copy}
          ship={ship}
          stored={storedYard}
          ownPhotoCount={ownPhotoCount}
          onApply={onApplyExtraView}
          onRemove={onRemoveExtraView}
        />
      )}
      {model && <Origin copy={copy} model={model} ship={ship} n={n} />}
      <Section id="identity" title={copy.identity.title} note={copy.identity.note}>
        <Rows rows={identity} />
        <button type="button" className="fl-word" data-testid="fleet-edit" onClick={onEdit}>{copy.identity.edit}</button>
      </Section>
      <Section id="entry" title={copy.entry.title}>{portEntry}</Section>
      <Section id="behind" title={copy.behind.title} note={copy.behind.note}>
        <details className="fl-more">
          <summary data-testid="fleet-behind-summary">{copy.behind.open}</summary>
          <Rows rows={behindRows} />
        </details>
      </Section>
      <Section id="rest" title={copy.rest.title} note={copy.rest.note}>
        <button type="button" className="fl-word" data-testid="fleet-open-workshop" onClick={onWorkshop}>{copy.rest.open}</button>
      </Section>
    </div>
  );
}

function PhotoViews({
  copy,
  ship,
  stored,
  ownPhotoCount,
  onApply,
  onRemove,
}: {
  readonly copy: FleetCopy;
  readonly ship: FleetShip;
  readonly stored: StoredLine | null;
  readonly ownPhotoCount: number;
  readonly onApply: (extra: StoredExtraView) => Promise<string | null>;
  readonly onRemove?: (view: ExtraViewKind) => Promise<void>;
}) {
  const v = copy.views;
  const [editing, setEditing] = useState<{
    readonly view: ExtraViewKind;
    readonly blob: Blob;
    readonly pixels: PhotoPixels;
    readonly url: string;
  } | null>(null);
  const [line, setLine] = useState<PhotoLine>(FIRST_LINE);
  const [useSister, setUseSister] = useState(false);
  const [sisterConfirmed, setSisterConfirmed] = useState(false);
  const [sisterName, setSisterName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => { if (editing?.url) URL.revokeObjectURL(editing.url); }, [editing?.url]);

  const pickViewFile = async (view: ExtraViewKind, file: Blob) => {
    setError(null);
    try {
      const pixels = await readPhoto(file);
      const existing = stored?.extraViews?.find((x) => x.view === view);
      if (editing?.url) URL.revokeObjectURL(editing.url);
      setEditing({ view, blob: file, pixels, url: URL.createObjectURL(file) });
      setLine(existing?.line ?? (view === 'otherSide' ? FIRST_LINE : END_VIEW_LINE));
      setUseSister(Boolean(existing?.sisterOf));
      setSisterConfirmed(Boolean(existing?.sisterConfirmed));
      setSisterName(existing?.sisterOf ?? '');
    } catch {
      setError(copy.add.photoBad);
    }
  };

  const sisterClean = sisterName.trim();
  const sisterReady = !useSister || (sisterConfirmed && sisterClean.length >= 2);

  const submit = async () => {
    if (!editing) return;
    if (!sisterReady) return setError(copy.add.sisterRequired);
    setBusy(true);
    setError(null);
    const problem = await onApply({
      view: editing.view,
      blob: editing.blob,
      line,
      ...(useSister ? { sisterConfirmed: true, sisterOf: sisterClean } : {}),
    });
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    URL.revokeObjectURL(editing.url);
    setEditing(null);
  };

  return (
    <Section id="views" title={v.title} note={v.note}>
      <p data-testid="fleet-own-photo-count">{v.ownCount(ownPhotoCount)}</p>
      <div className="fl-views-grid">
        <div className="fl-view-slot" data-testid="fleet-view-slot-primary">
          <strong>{v.slots.primary}</strong>
          {stored?.sisterOf ? (
            <span className="fl-sister-tag" data-testid="fleet-view-sister-tag-primary">{`kardeş gemi: ${stored.sisterOf}`}</span>
          ) : (
            <small>{v.ownBadge}</small>
          )}
        </div>
        {EXTRA_SLOTS.map((slot) => {
          const found = stored?.extraViews?.find((x) => x.view === slot);
          return (
            <div key={slot} className="fl-view-slot" data-testid={`fleet-view-slot-${slot}`}>
              <strong>{v.slots[slot]}</strong>
              {found ? (
                found.sisterOf ? (
                  <span className="fl-sister-tag" data-testid={`fleet-view-sister-tag-${slot}`}>{`kardeş gemi: ${found.sisterOf}`}</span>
                ) : (
                  <small>{v.ownBadge}</small>
                )
              ) : null}
              <div className="fl-row">
                <label className="fl-word">
                  {found ? v.replaceSlot(v.slots[slot]) : v.addSlot(v.slots[slot])}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    data-testid={`fleet-view-input-${slot}`}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void pickViewFile(slot, f);
                    }}
                  />
                </label>
                {found && onRemove && (
                  <button
                    type="button"
                    className="fl-word"
                    data-testid={`fleet-view-remove-${slot}`}
                    disabled={busy}
                    onClick={() => void onRemove(slot)}
                  >
                    {v.removeSlot}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {editing && (
        <div className="fl-extra-editor" data-testid="fleet-extra-editor">
          <h4>{v.slots[editing.view]}</h4>
          <LineOnPhoto
            url={editing.url}
            alt={`${ship.name} · ${v.slots[editing.view]}`}
            pixels={editing.pixels}
            line={line}
            onChange={setLine}
            copy={copy.line}
            endView={editing.view !== 'otherSide'}
          />
          <p>{editing.view === 'otherSide' ? copy.add.lineHint : v.endLineHint}</p>
          <div className="fl-sister-box">
            <label className="fl-check">
              <input
                type="checkbox"
                data-testid="fleet-extra-sister-toggle"
                checked={useSister}
                onChange={(e) => {
                  setUseSister(e.target.checked);
                  if (!e.target.checked) {
                    setSisterConfirmed(false);
                    setSisterName('');
                  }
                  setError(null);
                }}
              />
              <span>{copy.add.sisterToggle}</span>
            </label>
            {useSister && (
              <div className="fl-sister-confirm">
                <label className="fl-check">
                  <input
                    type="checkbox"
                    data-testid="fleet-extra-sister-confirm"
                    checked={sisterConfirmed}
                    onChange={(e) => {
                      setSisterConfirmed(e.target.checked);
                      setError(null);
                    }}
                  />
                  <span>{copy.add.sisterConfirm}</span>
                </label>
                <label className="fl-sister-field">
                  <span>{copy.add.sisterNameLabel}</span>
                  <input
                    type="text"
                    data-testid="fleet-extra-sister-name"
                    placeholder={copy.add.sisterNameLabel}
                    value={sisterName}
                    onChange={(e) => {
                      setSisterName(e.target.value);
                      setError(null);
                    }}
                  />
                </label>
              </div>
            )}
          </div>
          <div className="fl-row">
            <button
              type="button"
              className="fl-act"
              data-testid="fleet-extra-apply"
              disabled={busy || !sisterReady}
              onClick={() => void submit()}
            >
              {busy ? v.updating : v.applyView}
            </button>
            <button
              type="button"
              className="fl-word"
              data-testid="fleet-extra-cancel"
              disabled={busy}
              onClick={() => {
                URL.revokeObjectURL(editing.url);
                setEditing(null);
                setError(null);
              }}
            >
              {copy.steps.cancel}
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="fl-note" data-testid="fleet-extra-error">{error}</p>}
    </Section>
  );
}

type Num = (v: number, digits?: number) => string;

function Proof({ copy, model, n }: { readonly copy: FleetCopy; readonly model: ShipModel; readonly n: Num }) {
  const p = model.proof;
  const c = copy.proof;
  return (
    <Section id="proof" title={c.title}>
      <p data-testid="fleet-proof-verdict" data-verdict={p.verdict}>
        {c.verdicts[p.verdict]}
        {p.tonnageGap !== null && Math.abs(p.tonnageGap) >= 0.005 && ` ${c.gap(n(Math.abs(p.tonnageGap) * 100, 0), p.tonnageGap > 0)}`}
      </p>
      <Rows
        rows={[
          { name: c.length, value: `${n(p.builtLengthM)} m`, note: c.record(`${n(p.officialLengthM)} m`) },
          { name: c.fullness, value: n(p.blockCoefficient, 2), note: c.range(n(p.blockRange[0], 2), n(p.blockRange[1], 2)) },
          { name: c.tonnage, value: n(Math.round(p.builtTonnage / 100) * 100, 0), note: c.record(p.officialTonnage === null ? copy.unknown : n(p.officialTonnage, 0)) },
          { name: c.volume, value: `${n(Math.round(p.underwaterVolumeM3 / 100) * 100, 0)} m³`, note: c.fromLine },
        ]}
      />
    </Section>
  );
}

function Origin({ copy, model, ship, n }: { readonly copy: FleetCopy; readonly model: ShipModel; readonly ship: FleetShip; readonly n: Num }) {
  const c = copy.origin;
  const m = model.measured;
  const dimProv = dimensionProvenanceOf(ship);
  const origins = model.surfaceOrigins;
  const region = (r: string) => origins?.find((o) => o.region === r);

  const nearOrigin = region('nearSide');
  const farOrigin = region('farSide');
  const bowOrigin = region('bow');
  const sternOrigin = region('stern');

  const primaryParts = [
    c.angle(n(m.cameraAngleDeg, 0)),
    c.side(n(m.bowHeightM)),
    c.decks(m.deckCount, m.funnelCount),
    ...(m.lifeboatCount ? [c.boats(m.lifeboatCount)] : []),
    c.skin,
  ];

  const measuredParts: string[] = [];
  const sisterByShip = new Map<string, string[]>();
  const addSister = (sisterName: string, line: string) => {
    const list = sisterByShip.get(sisterName) ?? [];
    list.push(line);
    sisterByShip.set(sisterName, list);
  };

  if (nearOrigin?.source === 'sister' && nearOrigin.sisterName) {
    for (const part of primaryParts) addSister(nearOrigin.sisterName, part);
  } else {
    measuredParts.push(...primaryParts);
  }

  if (farOrigin?.source === 'photo') {
    measuredParts.push(c.farMeasured);
  } else if (farOrigin?.source === 'sister' && farOrigin.sisterName) {
    addSister(farOrigin.sisterName, farOrigin.view === 'otherSide' ? c.farMeasured : c.mirrored);
  }

  if (bowOrigin?.view === 'bow') {
    if (bowOrigin.source === 'sister' && bowOrigin.sisterName) addSister(bowOrigin.sisterName, c.bowMeasured);
    else measuredParts.push(c.bowMeasured);
  }

  if (sternOrigin?.view === 'stern') {
    if (sternOrigin.source === 'sister' && sternOrigin.sisterName) addSister(sternOrigin.sisterName, c.sternMeasured);
    else measuredParts.push(c.sternMeasured);
  }

  const guessedParts: string[] = [
    ...(!farOrigin || farOrigin.source === 'rule' ? [c.mirrored] : []),
    sternOrigin?.view === 'stern' ? c.unseenNoStern : c.unseen,
    c.width(n(m.houseBeamM)),
  ];

  const sizeSourceKind = dimProv === 'official' ? 'official' : dimProv === 'manual' ? 'typed' : 'unverified';
  const sizeTitle = dimProv === 'official' ? c.official : dimProv === 'manual' ? c.typed : c.unverifiedSize;

  return (
    <Section id="origin" title={c.title} note={c.note}>
      <div className="fl-origin" data-source={sizeSourceKind} data-testid="fleet-origin-dimensions">
        <h4>{sizeTitle}</h4>
        <ul>
          <li>{c.size(n(model.lengthM), n(model.beamM), n(model.draftM))}</li>
          <li>{c.tonnage(ship.grossTonnage === null ? copy.unknown : n(ship.grossTonnage, 0))}</li>
        </ul>
      </div>
      {measuredParts.length > 0 && (
        <div className="fl-origin" data-source="measured" data-testid="fleet-origin-measured">
          <h4>{c.measured}</h4>
          <ul>{measuredParts.map((part) => <li key={part}>{part}</li>)}</ul>
        </div>
      )}
      {[...sisterByShip.entries()].map(([sisterName, parts]) => (
        <div key={sisterName} className="fl-origin" data-source="sister" data-testid="fleet-origin-sister">
          <h4>
            <span className="fl-sister-tag">{c.sisterTitle(sisterName)}</span>
          </h4>
          <ul>{parts.map((part) => <li key={part}>{part} (<span className="fl-sister-inline">{`kardeş gemi: ${sisterName}`}</span>)</li>)}</ul>
        </div>
      ))}
      <div className="fl-origin" data-source="guessed" data-testid="fleet-origin-guessed">
        <h4>{c.guessed}</h4>
        <ul>{guessedParts.map((part) => <li key={part}>{part}</li>)}</ul>
      </div>
    </Section>
  );
}
