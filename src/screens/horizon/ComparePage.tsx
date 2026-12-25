/** Two ships or two ports side by side, each value with the record it came from (K5.15). */
import { useState } from 'react';
import { TrustDot } from '../../components/ui/TrustDot';
import { useCompare } from '../../components/compare/useCompare';
import type { VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { vaultVesselToCompareInput, type CompareCell } from '../../domain/compare/compareModels';
import { useI18n } from '../../i18n';
import type { SeaPlace } from '../../sea/useSeaHere';
import { HorizonPage, PageField, PageSection } from './HorizonPage';
import { PortField } from './PortField';
import { VOYAGE_TOOL_COPY } from './voyageToolCopy';
import { useHorizonWords } from './words';

export function ComparePage({ place, fleetVessels, activeShipImo, onBack }: {
  readonly place: SeaPlace | null;
  readonly fleetVessels: readonly VerifiedImoVessel[];
  readonly activeShipImo: string | null;
  readonly onBack: () => void;
}) {
  const { intlLocale } = useI18n();
  const say = useHorizonWords('voyageTool', VOYAGE_TOOL_COPY).compare;
  const c = useCompare({ fleetVessels, activeShipImo });
  const { copy, mode } = c;
  const ships = mode === 'ships';
  /** Counts the swaps, so that the port fields start again from the port now on their side. */
  const [turn, setTurn] = useState(0);
  const n = (value: number) => value.toLocaleString(intlLocale, { maximumFractionDigits: 1 });

  const shipSides = [
    { side: 'left', name: copy.slotA, at: c.leftShip, put: c.setLeftShip, typed: c.leftImo, type: c.setLeftImo, busy: c.leftShipBusy, error: c.leftShipErr },
    { side: 'right', name: copy.slotB, at: c.rightShip, put: c.setRightShip, typed: c.rightImo, type: c.setRightImo, busy: c.rightShipBusy, error: c.rightShipErr },
  ] as const;
  const portSides = [
    { side: 'left', name: copy.slotA, at: c.leftPort, put: c.setLeftPort, code: c.leftCode, type: c.setLeftCode, busy: c.leftPortBusy, error: c.leftPortErr },
    { side: 'right', name: copy.slotB, at: c.rightPort, put: c.setRightPort, code: c.rightCode, type: c.setRightCode, busy: c.rightPortBusy, error: c.rightPortErr },
  ] as const;
  const [a, b] = ships ? [c.leftShip, c.rightShip] : [c.leftPort, c.rightPort];
  const nameA = a && (a.name ?? ('imo' in a ? `IMO ${a.imo}` : a.unlocode));
  const nameB = b && (b.name ?? ('imo' in b ? `IMO ${b.imo}` : b.unlocode));
  const measure = (x: typeof a) => (x === null ? null : ('imo' in x ? x.loaMeters : x.activity?.avgDailyCalls30d) ?? null);
  const [sizeA, sizeB] = [measure(a), measure(b)];

  let title = say.ask;
  if (nameA && nameB) {
    title = say.both(nameA, nameB);
    if (sizeA !== null && sizeB !== null) {
      const gap = Math.abs(sizeA - sizeB);
      const ahead = sizeA > sizeB ? nameA : nameB;
      if (gap >= 0.05) title = ships ? say.longer(ahead, n(gap)) : say.busier(ahead, n(gap));
      else if (ships) title = say.same;
    }
  }
  const rows = ships ? c.shipRows : c.portRows;
  const cell = (at: CompareCell, id: string) => (
    <td data-testid={id} data-unknown={at.isUnknown}>
      <span className="hp-value"><TrustDot evidence={at.evidence} showStaleInline={false} />{at.isUnknown ? copy.unknownValue : at.value}</span>
      <small>{at.sourceLabel ?? copy.noSourceLabel}</small>
    </td>
  );

  return (
    <HorizonPage testId="compare-page" screen="compare" title={title} lead={<p>{nameA && nameB ? say.bothLead : say.lead}</p>} place={place} onBack={onBack}>
      <div className="hp-tabs" role="tablist" aria-label={copy.drawerTitle}>
        <button type="button" role="tab" data-testid="compare-tab-ships" aria-selected={ships} onClick={() => c.setMode('ships')}>{copy.tabShips}</button>
        <button type="button" role="tab" data-testid="compare-tab-ports" aria-selected={!ships} onClick={() => c.setMode('ports')}>{copy.tabPorts}</button>
      </div>
      {ships
        ? shipSides.map((s) => (
            <PageSection key={s.side} title={s.name} note={s.at && `${s.at.name ?? copy.unknownValue} (IMO ${s.at.imo})`} testId={`compare-ship-slot-${s.side}`}>
              <form
                className="hp-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void c.fetchShipByImo(s.side, s.typed);
                }}
              >
                {fleetVessels.length > 0 && (
                  <PageField name={copy.pickFleetPlaceholder}>
                    <select
                      data-testid={`compare-fleet-select-${s.side}`}
                      value={fleetVessels.some((v) => v.imo === s.at?.imo) ? s.at!.imo : ''}
                      onChange={(e) => {
                        const found = fleetVessels.find((v) => v.imo === e.target.value);
                        if (!found) return;
                        s.type(found.imo);
                        s.put(vaultVesselToCompareInput(found, copy.sourceVault));
                      }}
                    >
                      <option value="">—</option>
                      {fleetVessels.map((v) => <option key={v.imo} value={v.imo}>{`${v.name} (IMO ${v.imo})`}</option>)}
                    </select>
                  </PageField>
                )}
                <PageField name={say.imo} error={s.error}><input inputMode="numeric" data-testid={`compare-imo-input-${s.side}`} value={s.typed} onChange={(e) => s.type(e.target.value)} /></PageField>
                <button type="submit" className="hp-word" data-testid={`compare-imo-load-${s.side}`} disabled={s.busy}>{s.busy ? copy.loadingLabel : copy.fetchImoLabel}</button>
                {s.at && <button type="button" className="hp-word" data-testid={`compare-clear-ship-${s.side}`} onClick={() => { s.put(null); s.type(''); }}>{copy.clearLabel}</button>}
              </form>
            </PageSection>
          ))
        : portSides.map((s) => (
            <PageSection key={s.side} title={s.name} note={s.at && `${s.at.name ?? copy.unknownValue} (${s.at.unlocode})`} testId={`compare-port-slot-${s.side}`}>
              <form
                className="hp-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void c.fetchPortByCode(s.side, s.code);
                }}
              >
                <PortField key={turn} name={say.port} hint={say.portHint} code={s.at?.name ? `${s.at.name} (${s.at.unlocode})` : s.code} error={s.error} testId={`compare-port-input-${s.side}`} onCode={s.type} />
                <button type="submit" className="hp-word" data-testid={`compare-port-load-${s.side}`} disabled={s.busy}>{s.busy ? copy.loadingLabel : copy.fetchPortLabel}</button>
                {s.at && <button type="button" className="hp-word" data-testid={`compare-clear-port-${s.side}`} onClick={() => { s.put(null); s.type(''); setTurn(turn + 1); }}>{copy.clearLabel}</button>}
              </form>
            </PageSection>
          ))}
      <PageSection title={copy.drawerTitle} note={ships ? null : copy.optionalImoNote}>
        {!a && !b ? <p data-testid="compare-empty-state">{ships ? copy.emptyShipsHint : copy.emptyPortsHint}</p> : (
          <>
            <button type="button" className="hp-word" data-testid="compare-swap-btn" onClick={() => { c.handleSwap(); setTurn(turn + 1); }}>{copy.swapAria}</button>
            <table className="hp-pair" data-testid="compare-table">
              <thead><tr><td /><th scope="col">{nameA ?? copy.unknownValue}</th><th scope="col">{nameB ?? copy.unknownValue}</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid={`compare-row-${r.id}`}>
                    <th scope="row">{copy.rowLabels[r.labelKey]}</th>
                    {cell(r.left, `compare-cell-${r.id}-left`)}
                    {cell(r.right, `compare-cell-${r.id}-right`)}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </PageSection>
    </HorizonPage>
  );
}
