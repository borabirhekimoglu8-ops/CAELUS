/**
 * The port stop (tek dünya Phase 4.1): the ships around the port draw the harbour, with its quays
 * and coast where they are published. The port's own tools open beside them (Phase 4.2).
 */
import { lazy, useEffect, useState } from 'react';
import { getActiveLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { Port } from '../data/ports';
import { fetchPortShape, hasShape, portBox, portView, type PortShape } from '../data/portShape';
import type { StageShip, StageShips } from '../data/ships';
import { regionCounts } from '../region';
import { Part } from './Part';
import { PortSea } from './PortSea';
import { RegionFacts } from './RegionFacts';
import { ShipList } from './ShipList';

const PortEntryPanel = lazy(() => import('../../views/PortEntry/PortEntryPanel').then((m) => ({ default: m.PortEntryPanel })));
const AgencySofHub = lazy(() => import('../../components/agency/AgencySofHub').then((m) => ({ default: m.AgencySofHub })));
const PortCallMarketplaceHub = lazy(() => import('../../components/marketplace/PortCallMarketplaceHub').then((m) => ({ default: m.PortCallMarketplaceHub })));
const NotaryPortPanel = lazy(() => import('../../components/notary/NotaryPortPanel').then((m) => ({ default: m.NotaryPortPanel })));
const WaitKillerWorldPanel = lazy(() => import('../../components/waitKiller/WaitKillerWorldPanel').then((m) => ({ default: m.WaitKillerWorldPanel })));

export function PortSheet({ id, port, feed, measured, onShape, onPick }: { id: string; port: Port | null; feed: StageShips | null; measured: boolean; onShape: (shape: PortShape | null) => void; onPick: (ship: StageShip) => void }) {
  // `undefined` while it is on its way.
  const [shape, setShape] = useState<PortShape | null | undefined>(hasShape(id) ? undefined : null);

  useEffect(() => {
    const abort = new AbortController();
    void fetchPortShape(id, abort.signal).then((next) => {
      if (abort.signal.aborted) return;
      setShape(next);
      onShape(next);
    });
    return () => {
      abort.abort();
      onShape(null);
    };
  }, [id, onShape]);

  const [imo, setImo] = useState('');
  const box = port && portBox(port);
  const counts = box && feed?.status === 'ok' ? regionCounts(box, feed) : null;

  return (
    <div data-testid="world-stage-port" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <strong>{port?.name ?? id}</strong>
      {port && <div>{port.unlocode} · {port.country}</div>}
      {counts && box && feed?.status === 'ok' && <RegionFacts counts={counts} feed={feed} view={box} />}
      {counts && counts.ships.length > 0 && <ShipList ships={counts.ships} onPick={onPick} />}
      {port && <PortSea {...portView(port)} />}
      <Part id="world-stage-port-entry" title={pickLocaleText({ tr: 'Varış şartları ve makamlar', en: 'Entry requirements and authorities' })}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, margin: '6px 0' }}>
          {pickLocaleText({ tr: 'Geminin IMO numarası', en: 'The ship’s IMO number' })}
          <input inputMode="numeric" maxLength={7} value={imo} onChange={(e) => setImo(e.target.value.replace(/\D/g, ''))} data-testid="world-stage-port-imo" />
        </label>
        <PortEntryPanel imo={imo} defaultUnlocode={id} locale={getActiveLocale()} />
      </Part>
      <Part id="world-stage-port-agents" title={pickLocaleText({ tr: 'Acenteler, karne ve SOF', en: 'Agents, scorecard and SOF' })}>
        <AgencySofHub initialUnlocode={id} initialVesselImo={imo} compact />
      </Part>
      <Part id="world-stage-port-request" title={pickLocaleText({ tr: 'Acente talebi', en: 'Agency request' })}>
        <PortCallMarketplaceHub initialUnlocode={id} />
      </Part>
      <Part id="world-stage-port-notary" title={pickLocaleText({ tr: 'Deniz Noteri ve mühür doğrulama', en: 'Port-call Notary and seal check' })}>
        <NotaryPortPanel unlocode={id} portName={port?.name ?? id} initialImo={imo} />
      </Part>
      <Part id="world-stage-port-wait-killer" title={pickLocaleText({ tr: 'Bekleme Katili ve kuyruk kapısı', en: 'Wait Killer and queue gate' })}>
        <WaitKillerWorldPanel imo={imo || null} lat={port?.lat ?? null} lon={port?.lon ?? null} />
      </Part>
      {/* A port that stands on the map in full needs no drawing. */}
      {!(measured && shape === null) && <span data-testid="world-stage-port-shape" style={{ color: 'var(--sea-quiet)' }}>
        {shape === undefined
          ? pickLocaleText({ tr: 'Rıhtım çizimi alınıyor…', en: 'Loading the harbour drawing…' })
          : shape
            ? `${pickLocaleText({ tr: 'Rıhtım, iskele ve kıyı', en: 'Quays, piers and coast' })}: ${shape.attribution}`
            : pickLocaleText({ tr: 'Rıhtım ve iskele çizimi: bilinmiyor.', en: 'Quays and piers: unknown.' })}
      </span>}
    </div>
  );
}
