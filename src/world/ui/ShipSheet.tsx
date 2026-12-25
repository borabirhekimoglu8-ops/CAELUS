/**
 * The sheet beside the hull (tek dünya Phase 3.2): what the ship's own AIS reports say, each with a
 * trust dot, and the ship's functions. A value that was not sent reads "unknown".
 */
import { lazy, useMemo } from 'react';
import { TrustDot } from '../../components/ui/TrustDot';
import { isValidImo, roleAtLeast } from '../../domain/company/shipFields';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { getActiveLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { MyShip } from '../data/myShips';
import type { StageShip } from '../data/ships';
import { aisTypeText } from '../../naval/realShip/shipLook';
import type { OwnModel } from '../../naval/realShip/ownModel';
import { Part } from './Part';
import { ShipAppearance } from './ShipAppearance';

const CertificateTracker = lazy(() => import('../../views/PortEntry/CertificateTracker').then((m) => ({ default: m.CertificateTracker })));
const ShipVoiceForShip = lazy(() => import('../../components/fleet/ShipVoiceForShip').then((m) => ({ default: m.ShipVoiceForShip })));
const ShipCollabForShip = lazy(() => import('../../components/fleet/ShipCollabForShip').then((m) => ({ default: m.ShipCollabForShip })));
const WaitKillerWorldPanel = lazy(() => import('../../components/waitKiller/WaitKillerWorldPanel').then((m) => ({ default: m.WaitKillerWorldPanel })));

export function ShipSheet({ mmsi, ship, myShips, model, onModel }: { mmsi: string; ship: StageShip | null; myShips: readonly MyShip[]; model: OwnModel | null; onModel: (model: OwnModel | null) => void }) {
  const flags = useMemo(() => readBrowserFeatureFlags(), []);
  const mine = myShips.find((m) => m.mmsi === mmsi || (ship?.imo && m.imo === ship.imo)) ?? null;
  const imo = ship?.imo ?? (mine && isValidImo(mine.imo) ? mine.imo : null);
  const unknown = pickLocaleText({ tr: 'bilinmiyor', en: 'unknown' });
  const named = ship && ship.name !== `MMSI ${ship.mmsi}` ? ship.name : null;

  const fact = (label: string, value: string | null, method: string) => (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <TrustDot
        showStaleInline={false}
        evidence={{
          sourceLabel: ship?.source || unknown,
          observedUtc: ship?.reportedAt || null,
          method,
          sourceCount: value === null ? 0 : 1,
          officialSource: false,
          isUnknown: value === null,
        }}
      />
      <span>
        {label}: {value ?? unknown}
      </span>
    </div>
  );
  const position = pickLocaleText({ tr: 'Geminin AIS konum bildirimi', en: 'The ship’s AIS position report' });
  const typed = pickLocaleText({ tr: 'Geminin AIS’e girdiği bilgi', en: 'Entered into AIS aboard the ship' });
  const type = aisTypeText(ship?.shipType ?? null);
  const metres = (v: number | null) => (v === null ? null : `${v} m`);
  const reported = ship && Number.isFinite(Date.parse(ship.reportedAt)) ? new Date(ship.reportedAt).toLocaleTimeString() : null;

  return (
    <div data-testid="world-stage-ship" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <strong>{ship?.name ?? mine?.name ?? `MMSI ${mmsi}`}</strong>
      <span>
        MMSI {mmsi}
        {imo ? ` · IMO ${imo}` : ''}
      </span>
      {ship && <ShipAppearance key={imo ?? mmsi} ship={ship} imo={imo} model={model} onModel={onModel} />}
      {ship ? (
        <>
          {fact(pickLocaleText({ tr: 'Ad', en: 'Name' }), named, typed)}
          {fact(pickLocaleText({ tr: 'Hız', en: 'Speed' }), ship.sogKn === null ? null : `${ship.sogKn.toFixed(1)} kn`, position)}
          {fact(pickLocaleText({ tr: 'Tür', en: 'Type' }), type && pickLocaleText(type), typed)}
          {fact(pickLocaleText({ tr: 'Boy', en: 'Length' }), metres(ship.lengthM), typed)}
          {fact(pickLocaleText({ tr: 'En', en: 'Beam' }), metres(ship.beamM), typed)}
          {fact(pickLocaleText({ tr: 'Su çekimi', en: 'Draught' }), metres(ship.draughtM), typed)}
          {fact(pickLocaleText({ tr: 'Varış yeri', en: 'Destination' }), ship.destination, typed)}
          <span style={{ color: 'var(--sea-quiet)' }}>
            {pickLocaleText({ tr: 'Konum saati', en: 'Position time' })}: {reported ?? unknown} · {pickLocaleText({ tr: 'Kaynak', en: 'Source' })}: {ship.source || unknown}
          </span>
        </>
      ) : (
        <span>{pickLocaleText({ tr: 'Bu geminin güncel konumu listede yok.', en: 'This ship has no current position in the list.' })}</span>
      )}
      {imo ? (
        <>
          <Part id="world-stage-ship-certificates" title={pickLocaleText({ tr: 'Sertifikalar', en: 'Certificates' })}>
            <CertificateTracker imo={imo} requirements={[]} port={false} lang={getActiveLocale() === 'tr' ? 'tr' : 'en'} />
          </Part>
          {flags.ship_voice && (
            <Part id="world-stage-ship-voice" title={pickLocaleText({ tr: 'Geminin sözleri', en: 'The ship’s own lines' })}>
              <ShipVoiceForShip imo={imo} mmsi={mmsi} />
            </Part>
          )}
        </>
      ) : (
        <span>{pickLocaleText({ tr: 'Sertifikalar: bu geminin IMO numarası bilinmiyor.', en: 'Certificates: this ship’s IMO number is unknown.' })}</span>
      )}
      {flags.ship_collab && mine?.id && mine.companyId && mine.role && (
        <Part id="world-stage-ship-collab" title={pickLocaleText({ tr: 'Ekip: yazışma ve görevler', en: 'Team: chat and tasks' })}>
          <ShipCollabForShip companyId={mine.companyId} shipId={mine.id} canManageTasks={roleAtLeast(mine.role, 'fleet_manager')} canModerate={roleAtLeast(mine.role, 'admin')} />
        </Part>
      )}
      <Part id="world-stage-ship-wait-killer" title={pickLocaleText({ tr: 'Bekleme Katili ve tasarruf defteri', en: 'Wait Killer and savings ledger' })}>
        <WaitKillerWorldPanel
          shipName={named ?? mine?.name ?? null}
          imo={imo}
          sogKn={ship?.sogKn ?? null}
          lat={ship?.lat ?? null}
          lon={ship?.lon ?? null}
        />
      </Part>
      {imo && (
        <a data-testid="world-stage-ship-page" href={`#/fleet?imo=${imo}`} style={{ color: 'var(--sea-live)' }}>
          {pickLocaleText({ tr: 'Gemi sayfası: belgeler ve diğer işlevler', en: 'Ship page: documents and everything else' })}
        </a>
      )}
    </div>
  );
}
