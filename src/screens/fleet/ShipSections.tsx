/** The ship's page below the horizon: flat sections, each a heading and its rows. */
import { useMemo, type ReactNode } from 'react';
import { sha256HexSync } from '../../core/provenance';
import type { VoyageEtaResponse } from '../../data/voyageClient';
import type { FirstRunFieldKey } from '../../domain/onboarding/firstRunModel';
import type { ShipModel } from '../../naval/shipyard';
import { positionLabel } from '../../sea/useSeaHere';
import type { FleetCopy } from './fleetCopy';
import type { FleetShip } from './fleetShip';

interface Row {
  readonly name: string;
  readonly value: string;
  readonly note?: string | null;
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
    {rows.map(({ name, value, note }) => (
      <div key={name}>
        <dt>{name}{note && <small>{note}</small>}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);

export function ShipSections({ copy, ship, model, live, onEdit, onWorkshop, portEntry }: {
  readonly copy: FleetCopy;
  readonly ship: FleetShip;
  readonly model: ShipModel | null;
  readonly live: VoyageEtaResponse | null;
  readonly onEdit: () => void;
  readonly onWorkshop: () => void;
  readonly portEntry: ReactNode;
}) {
  const n = (v: number, digits = 1) => v.toLocaleString(copy.locale, { maximumFractionDigits: digits });
  const orUnknown = (v: number | null, unit = '', digits = 1) => (v === null ? copy.unknown : `${n(v, digits)}${unit}`);
  const fingerprint = useMemo(() => (model ? sha256HexSync(new Uint8Array(model.vertices.buffer, model.vertices.byteOffset, model.vertices.byteLength)) : null), [model]);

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

  const from = (key: FirstRunFieldKey): string | null =>
    ship.typedIn === null ? copy.identity.sourceUnknown : ship.typedIn.includes(key) ? copy.identity.typedIn : ship.sources.join(', ') || null;
  const size = [ship.lengthM, ship.beamM, ship.draftM].map((v) => orUnknown(v));
  const identity: Row[] = [
    { name: copy.identity.imo, value: ship.imo },
    { name: copy.identity.mmsi, value: ship.mmsi ?? copy.unknown },
    { name: copy.identity.flag, value: ship.flag ?? copy.unknown, note: ship.flag && from('flagIso2') },
    { name: copy.identity.type, value: ship.typeText ?? (ship.kind ? copy.add.kinds[ship.kind] : copy.unknown) },
    { name: copy.identity.built, value: ship.buildYear === null ? copy.unknown : String(ship.buildYear), note: ship.buildYear && from('buildYear') },
    { name: copy.identity.tonnage, value: orUnknown(ship.grossTonnage, '', 0), note: ship.grossTonnage && from('grossTonnage') },
    { name: copy.identity.size, value: `${size.join(' × ')} m`, note: ship.lengthM && from('loaMeters') },
  ].map((r) => ({ ...r, note: r.note || null }));

  return (
    <div className="fl-page">
      {now.length > 0 && (
        <Section id="now" title={copy.now.title} note={copy.now.note}><Rows rows={now} /></Section>
      )}
      {model && <Proof copy={copy} model={model} n={n} />}
      {model && <Origin copy={copy} model={model} ship={ship} n={n} />}
      <Section id="identity" title={copy.identity.title} note={copy.identity.note}>
        <Rows rows={identity} />
        <button type="button" className="fl-word" data-testid="fleet-edit" onClick={onEdit}>{copy.identity.edit}</button>
      </Section>
      <Section id="entry" title={copy.entry.title}>{portEntry}</Section>
      {model && fingerprint && (
        <Section id="behind" title={copy.behind.title} note={copy.behind.note}>
          <details className="fl-more">
            <summary>{copy.behind.open}</summary>
            <Rows
              rows={[
                { name: copy.behind.fingerprint, value: `${fingerprint.slice(0, 16)}…`, note: copy.behind.fingerprintNote },
                { name: copy.behind.prover, value: copy.behind.unverified, note: copy.behind.proverNote },
                { name: copy.behind.network, value: copy.behind.networkValue, note: copy.behind.networkNote },
              ]}
            />
          </details>
        </Section>
      )}
      <Section id="rest" title={copy.rest.title} note={copy.rest.note}>
        <button type="button" className="fl-word" data-testid="fleet-open-workshop" onClick={onWorkshop}>{copy.rest.open}</button>
      </Section>
    </div>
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
  const groups = [
    {
      source: 'official',
      title: ship.typedIn?.length === 0 ? c.official : c.typed,
      parts: [c.size(n(model.lengthM), n(model.beamM), n(model.draftM)), c.tonnage(ship.grossTonnage === null ? copy.unknown : n(ship.grossTonnage, 0))],
    },
    {
      source: 'measured',
      title: c.measured,
      parts: [c.angle(n(m.cameraAngleDeg, 0)), c.side(n(m.bowHeightM)), c.decks(m.deckCount, m.funnelCount), ...(m.lifeboatCount ? [c.boats(m.lifeboatCount)] : []), c.skin],
    },
    { source: 'guessed', title: c.guessed, parts: [c.mirrored, c.unseen, c.width(n(m.houseBeamM))] },
  ];
  return (
    <Section id="origin" title={c.title} note={c.note}>
      {groups.map((g) => (
        <div key={g.source} className="fl-origin" data-source={g.source}>
          <h4>{g.title}</h4>
          <ul>{g.parts.map((part) => <li key={part}>{part}</li>)}</ul>
        </div>
      ))}
    </Section>
  );
}
