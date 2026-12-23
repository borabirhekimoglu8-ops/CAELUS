import React, { useCallback, useMemo, useState } from 'react';
import { ArrowLeftRight, Anchor, Ship, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { VesselIdentityReplySchema } from '../../contracts/vesselIdentity';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { getPortByUnlocode } from '../../data/portsRegistry';
import type { PortEntryResponse } from '../../views/PortEntry/PortEntryPanel';
import { COMPARE_COPY } from '../../domain/compare/compareCopy';
import {
  buildPortComparisonRows,
  buildShipComparisonRows,
  maritimePortToCompareInput,
  portEntryToCompareInput,
  shipIdentityToCompareInput,
  vaultVesselToCompareInput,
  type CompareModeKind,
  type ComparePortActivityInput,
  type ComparePortInput,
  type CompareShipInput,
} from '../../domain/compare/compareModels';
import { CompareTable } from './CompareTable';

export interface CompareDrawerProps {
  readonly fleetVessels: readonly VerifiedImoVessel[];
  readonly activeShipImo?: string | null;
  readonly initialMode?: CompareModeKind;
  readonly onClose: () => void;
}

interface PortActivityApiShape {
  ok?: boolean;
  covered?: boolean;
  estimate_label?: string;
  source_url?: string;
  fetched_at?: string;
  activity?: {
    avg_daily_calls_30d?: number | null;
  } | null;
}

const IMO_RE = /^\d{7}$/;
const UNLOCODE_RE = /^[A-Z]{2}[A-Z0-9]{3}$/;

export const CompareDrawer: React.FC<CompareDrawerProps> = ({
  fleetVessels,
  activeShipImo = null,
  initialMode = 'ships',
  onClose,
}) => {
  const { locale } = useI18n();
  const copy = COMPARE_COPY[locale] ?? COMPARE_COPY.en;

  const [mode, setMode] = useState<CompareModeKind>(initialMode);

  // Ships state
  const [leftShip, setLeftShip] = useState<CompareShipInput | null>(null);
  const [rightShip, setRightShip] = useState<CompareShipInput | null>(null);
  const [leftImo, setLeftImo] = useState('');
  const [rightImo, setRightImo] = useState('');
  const [leftShipBusy, setLeftShipBusy] = useState(false);
  const [rightShipBusy, setRightShipBusy] = useState(false);
  const [leftShipErr, setLeftShipErr] = useState<string | null>(null);
  const [rightShipErr, setRightShipErr] = useState<string | null>(null);

  // Ports state
  const [leftPort, setLeftPort] = useState<ComparePortInput | null>(null);
  const [rightPort, setRightPort] = useState<ComparePortInput | null>(null);
  const [leftCode, setLeftCode] = useState('');
  const [rightCode, setRightCode] = useState('');
  const [leftPortBusy, setLeftPortBusy] = useState(false);
  const [rightPortBusy, setRightPortBusy] = useState(false);
  const [leftPortErr, setLeftPortErr] = useState<string | null>(null);
  const [rightPortErr, setRightPortErr] = useState<string | null>(null);

  const fetchShipByImo = useCallback(
    async (side: 'left' | 'right', rawImo: string) => {
      const clean = rawImo.replace(/\D/g, '').slice(0, 7);
      const setBusy = side === 'left' ? setLeftShipBusy : setRightShipBusy;
      const setErr = side === 'left' ? setLeftShipErr : setRightShipErr;
      const setShip = side === 'left' ? setLeftShip : setRightShip;

      if (!IMO_RE.test(clean)) {
        setErr(copy.invalidImoError);
        return;
      }
      setErr(null);
      setBusy(true);
      try {
        const res = await fetch(`/api/v1/fleet/imo/${clean}/identity`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error(`HTTP_${res.status}`);
        const parsed = VesselIdentityReplySchema.safeParse(await res.json());
        if (!parsed.success) throw new Error('CONTRACT_MISMATCH');
        setShip(shipIdentityToCompareInput(parsed.data, copy.sourceOfficial));
      } catch {
        const localMatch = fleetVessels.find((v) => v.imo === clean);
        if (localMatch) {
          setShip(vaultVesselToCompareInput(localMatch, copy.sourceVault));
        } else {
          setShip({
            imo: clean,
            name: null,
            sourceLabel: copy.sourceNone,
            officialSource: false,
            sourceCount: 0,
            method: 'unavailable',
          });
        }
        setErr(copy.lookupFailedError);
      } finally {
        setBusy(false);
      }
    },
    [copy, fleetVessels]
  );

  const fetchPortByCode = useCallback(
    async (side: 'left' | 'right', rawCode: string) => {
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const setBusy = side === 'left' ? setLeftPortBusy : setRightPortBusy;
      const setErr = side === 'left' ? setLeftPortErr : setRightPortErr;
      const setPort = side === 'left' ? setLeftPort : setRightPort;

      if (!UNLOCODE_RE.test(code)) {
        setErr(copy.invalidPortError);
        return;
      }
      setErr(null);
      setBusy(true);
      try {
        const validImo = activeShipImo && IMO_RE.test(activeShipImo) ? activeShipImo : null;
        const [entryRes, activityRes] = await Promise.allSettled([
          validImo
            ? fetch(
                `/api/v1/port-entry/requirements?imo=${encodeURIComponent(validImo)}&unlocode=${encodeURIComponent(code)}`,
                { headers: { Accept: 'application/json' } }
              )
            : Promise.resolve(null),
          fetch(`/api/v1/ports/activity?unlocode=${encodeURIComponent(code)}`, {
            headers: { Accept: 'application/json' },
          }),
        ]);

        let activity: ComparePortActivityInput | null = null;
        if (activityRes.status === 'fulfilled' && activityRes.value?.ok) {
          const actBody = (await activityRes.value.json()) as PortActivityApiShape;
          const avg = actBody.activity?.avg_daily_calls_30d;
          if (actBody.covered && typeof avg === 'number' && Number.isFinite(avg)) {
            activity = {
              avgDailyCalls30d: avg,
              observedUtc: actBody.fetched_at ?? null,
              sourceLabel: actBody.estimate_label ?? copy.sourcePortWatch,
              sourceUrl: actBody.source_url ?? 'https://portwatch.imf.org',
            };
          }
        }

        if (entryRes.status === 'fulfilled' && entryRes.value?.ok) {
          const entry = (await entryRes.value.json()) as PortEntryResponse;
          if (entry.ok) {
            setPort(portEntryToCompareInput(entry, copy.sourcePortEntry, activity));
            return;
          }
        }

        const dirPort = getPortByUnlocode(code);
        if (dirPort) {
          setPort(maritimePortToCompareInput(dirPort, copy.sourcePortRegistry, activity));
          return;
        }

        setPort({
          unlocode: code,
          name: null,
          activity,
          sourceLabel: activity ? copy.sourcePortWatch : copy.sourceNone,
          officialSource: false,
          sourceCount: activity ? 1 : 0,
          method: 'unlocode-lookup',
        });
      } catch {
        const dirPort = getPortByUnlocode(code);
        if (dirPort) {
          setPort(maritimePortToCompareInput(dirPort, copy.sourcePortRegistry));
        }
        setErr(copy.lookupFailedError);
      } finally {
        setBusy(false);
      }
    },
    [activeShipImo, copy]
  );

  const shipRows = useMemo(() => buildShipComparisonRows(leftShip, rightShip), [leftShip, rightShip]);
  const portRows = useMemo(
    () =>
      buildPortComparisonRows(leftPort, rightPort, {
        inside: copy.ecaInside,
        outside: copy.ecaOutside,
        uncertain: copy.ecaUncertain,
      }),
    [leftPort, rightPort, copy.ecaInside, copy.ecaOutside, copy.ecaUncertain]
  );

  const handleSwap = () => {
    if (mode === 'ships') {
      setLeftShip(rightShip);
      setRightShip(leftShip);
      setLeftImo(rightImo);
      setRightImo(leftImo);
    } else {
      setLeftPort(rightPort);
      setRightPort(leftPort);
      setLeftCode(rightCode);
      setRightCode(leftCode);
    }
  };

  const renderShipSlot = (side: 'left' | 'right') => {
    const label = side === 'left' ? copy.slotA : copy.slotB;
    const imoVal = side === 'left' ? leftImo : rightImo;
    const setImoVal = side === 'left' ? setLeftImo : setRightImo;
    const busy = side === 'left' ? leftShipBusy : rightShipBusy;
    const err = side === 'left' ? leftShipErr : rightShipErr;
    const selected = side === 'left' ? leftShip : rightShip;
    const setSelected = side === 'left' ? setLeftShip : setRightShip;

    return (
      <div
        data-testid={`compare-ship-slot-${side}`}
        style={{
          padding: '12px',
          border: '1px solid var(--caelus-border-subtle, #16304D)',
          background: 'var(--caelus-surface, #071729)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          borderRadius: '0px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--caelus-gold-text, #F5E7C6)',
            }}
          >
            {label}
          </span>
          {selected && (
            <button
              type="button"
              className="caelus-btn-ghost"
              data-testid={`compare-clear-ship-${side}`}
              onClick={() => {
                setSelected(null);
                setImoVal('');
              }}
              style={{ padding: '2px 8px', fontSize: '11px', borderRadius: '0px' }}
            >
              {copy.clearLabel}
            </button>
          )}
        </div>

        {fleetVessels.length > 0 && (
          <select
            aria-label={copy.pickFleetPlaceholder}
            data-testid={`compare-fleet-select-${side}`}
            value={selected?.imo ?? ''}
            onChange={(e) => {
              const found = fleetVessels.find((v) => v.imo === e.target.value);
              if (found) {
                setImoVal(found.imo);
                setSelected(vaultVesselToCompareInput(found, copy.sourceVault));
              }
            }}
            className="caelus-input"
            style={{ fontSize: '12.5px', padding: '6px 8px', borderRadius: '0px' }}
          >
            <option value="">{copy.pickFleetPlaceholder}</option>
            {fleetVessels.map((v) => (
              <option key={v.imo} value={v.imo}>
                {`${v.name} (IMO ${v.imo})`}
              </option>
            ))}
          </select>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchShipByImo(side, imoVal);
          }}
          style={{ display: 'flex', gap: '6px' }}
        >
          <input
            type="text"
            inputMode="numeric"
            value={imoVal}
            onChange={(e) => setImoVal(e.target.value)}
            placeholder={copy.imoInputPlaceholder}
            aria-label={copy.imoInputAria}
            data-testid={`compare-imo-input-${side}`}
            className="caelus-input"
            style={{ flex: 1, fontSize: '12.5px', padding: '6px 8px', borderRadius: '0px' }}
          />
          <button
            type="submit"
            disabled={busy}
            data-testid={`compare-imo-load-${side}`}
            className="caelus-btn-primary"
            style={{ padding: '6px 12px', fontSize: '12px', fontWeight: 700, borderRadius: '0px' }}
          >
            {busy ? copy.loadingLabel : copy.fetchImoLabel}
          </button>
        </form>

        {err && (
          <div role="alert" style={{ fontSize: '11.5px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
            {err}
          </div>
        )}
      </div>
    );
  };

  const renderPortSlot = (side: 'left' | 'right') => {
    const label = side === 'left' ? copy.slotA : copy.slotB;
    const codeVal = side === 'left' ? leftCode : rightCode;
    const setCodeVal = side === 'left' ? setLeftCode : setRightCode;
    const busy = side === 'left' ? leftPortBusy : rightPortBusy;
    const err = side === 'left' ? leftPortErr : rightPortErr;
    const selected = side === 'left' ? leftPort : rightPort;
    const setSelected = side === 'left' ? setLeftPort : setRightPort;

    return (
      <div
        data-testid={`compare-port-slot-${side}`}
        style={{
          padding: '12px',
          border: '1px solid var(--caelus-border-subtle, #16304D)',
          background: 'var(--caelus-surface, #071729)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          borderRadius: '0px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: 'var(--caelus-gold-text, #F5E7C6)',
            }}
          >
            {label}
          </span>
          {selected && (
            <button
              type="button"
              className="caelus-btn-ghost"
              data-testid={`compare-clear-port-${side}`}
              onClick={() => {
                setSelected(null);
                setCodeVal('');
              }}
              style={{ padding: '2px 8px', fontSize: '11px', borderRadius: '0px' }}
            >
              {copy.clearLabel}
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchPortByCode(side, codeVal);
          }}
          style={{ display: 'flex', gap: '6px' }}
        >
          <input
            type="text"
            value={codeVal}
            onChange={(e) => setCodeVal(e.target.value)}
            placeholder={copy.portInputPlaceholder}
            aria-label={copy.portInputAria}
            data-testid={`compare-port-input-${side}`}
            className="caelus-input"
            style={{ flex: 1, fontSize: '12.5px', padding: '6px 8px', borderRadius: '0px' }}
          />
          <button
            type="submit"
            disabled={busy}
            data-testid={`compare-port-load-${side}`}
            className="caelus-btn-primary"
            style={{ padding: '6px 12px', fontSize: '12px', fontWeight: 700, borderRadius: '0px' }}
          >
            {busy ? copy.loadingLabel : copy.fetchPortLabel}
          </button>
        </form>

        {err && (
          <div role="alert" style={{ fontSize: '11.5px', color: 'var(--caelus-status-advisory-fg, #FCD34D)' }}>
            {err}
          </div>
        )}
      </div>
    );
  };

  const leftHeading =
    mode === 'ships'
      ? leftShip
        ? `${leftShip.name ?? copy.unknownValue} (IMO ${leftShip.imo})`
        : null
      : leftPort
        ? `${leftPort.name ?? copy.unknownValue} (${leftPort.unlocode})`
        : null;

  const rightHeading =
    mode === 'ships'
      ? rightShip
        ? `${rightShip.name ?? copy.unknownValue} (IMO ${rightShip.imo})`
        : null
      : rightPort
        ? `${rightPort.name ?? copy.unknownValue} (${rightPort.unlocode})`
        : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.drawerTitle}
      data-testid="compare-drawer"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9600,
        background: 'rgba(2, 8, 16, 0.78)',
        display: 'flex',
        justifyContent: 'flex-end',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(960px, 100vw)',
          height: '100%',
          background: 'var(--caelus-bg, #030A14)',
          borderLeft: '2px solid var(--caelus-gold, #C4A66F)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: '0px',
        }}
      >
        <header
          style={{
            padding: '14px 18px',
            background: 'var(--caelus-header-bg, #040B14)',
            borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: '15px',
                fontWeight: 700,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                color: 'var(--caelus-gold-text, #F5E7C6)',
              }}
            >
              {copy.drawerTitle}
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
              {copy.drawerSubtitle}
            </p>
          </div>
          <button
            type="button"
            className="caelus-btn-ghost"
            aria-label={copy.closeAria}
            data-testid="compare-drawer-close"
            onClick={onClose}
            style={{ width: '32px', height: '32px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '0px' }}
          >
            <X size={16} />
          </button>
        </header>

        <div
          style={{
            padding: '12px 18px',
            borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <div role="tablist" aria-label={copy.drawerTitle} style={{ display: 'inline-flex', gap: '6px' }}>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'ships'}
              data-testid="compare-tab-ships"
              className={mode === 'ships' ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
              onClick={() => setMode('ships')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, borderRadius: '0px' }}
            >
              <Ship size={13} />
              <span>{copy.tabShips}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'ports'}
              data-testid="compare-tab-ports"
              className={mode === 'ports' ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
              onClick={() => setMode('ports')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, borderRadius: '0px' }}
            >
              <Anchor size={13} />
              <span>{copy.tabPorts}</span>
            </button>
          </div>

          <button
            type="button"
            className="caelus-btn-ghost"
            aria-label={copy.swapAria}
            data-testid="compare-swap-btn"
            onClick={handleSwap}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 10px', fontSize: '12px', borderRadius: '0px' }}
          >
            <ArrowLeftRight size={13} />
            <span>{copy.swapAria}</span>
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '12px',
            }}
          >
            {mode === 'ships' ? (
              <>
                {renderShipSlot('left')}
                {renderShipSlot('right')}
              </>
            ) : (
              <>
                {renderPortSlot('left')}
                {renderPortSlot('right')}
              </>
            )}
          </div>

          {mode === 'ports' && (
            <p style={{ margin: 0, fontSize: '11.5px', color: 'var(--caelus-ink-muted, #9EB3CA)' }}>
              {copy.optionalImoNote}
            </p>
          )}

          <CompareTable
            mode={mode}
            leftHeading={leftHeading}
            rightHeading={rightHeading}
            rows={mode === 'ships' ? shipRows : portRows}
          />
        </div>
      </div>
    </div>
  );
};
