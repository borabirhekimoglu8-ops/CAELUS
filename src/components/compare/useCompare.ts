/** Two ships or two ports side by side and where their records come from, for the old drawer and its page. */
import { useCallback, useMemo, useState } from 'react';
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

export function useCompare({ fleetVessels, activeShipImo = null, initialMode = 'ships' }: {
  readonly fleetVessels: readonly VerifiedImoVessel[];
  readonly activeShipImo?: string | null;
  readonly initialMode?: CompareModeKind;
}) {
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

  return {
    copy, mode, setMode, handleSwap, shipRows, portRows, fetchShipByImo, fetchPortByCode,
    leftShip, setLeftShip, rightShip, setRightShip, leftImo, setLeftImo, rightImo, setRightImo, leftShipBusy, rightShipBusy, leftShipErr, rightShipErr,
    leftPort, setLeftPort, rightPort, setRightPort, leftCode, setLeftCode, rightCode, setRightCode, leftPortBusy, rightPortBusy, leftPortErr, rightPortErr,
  };
}
