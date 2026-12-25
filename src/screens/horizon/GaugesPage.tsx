/** The fifty gauges as questions, ten to a reader. Each module still works its answer out itself; this page only draws it. */
import { useCallback, useId, useLayoutEffect, useMemo, useState } from 'react';
import { TelemetryNumber } from '../../components/motion/TelemetryNumber';
import { useI18n } from '../../i18n';
import { MODULE_REGISTRY } from '../../modules/registry';
import { ModuleCardLook, type OperationalRole, type VisionCardSpec, type VisionModulesContextData } from '../../modules/types';
import type { SeaPlace } from '../../sea/useSeaHere';
import { GAUGE_READERS, GAUGES_COPY, type GaugeReader, type GaugesCopy } from './gaugesCopy';
import { HorizonPage } from './HorizonPage';
import { useHorizonWords } from './words';

const READER_OF_ROLE: Record<OperationalRole, GaugeReader> = { executive: 'finance', bridge: 'captain', compliance: 'port' };
const OPERATIONAL_ROLES: readonly { id: OperationalRole; key: string }[] = [
  { id: 'executive', key: 'role-executive' },
  { id: 'bridge', key: 'role-bridge' },
  { id: 'compliance', key: 'role-compliance' },
];
const numberOf = (id: string) => Number(id.slice(1));

export function GaugesPage({ ctx, place, onChoose, onBack }: {
  readonly ctx: VisionModulesContextData;
  readonly place: SeaPlace | null;
  /** Leads to where a route and a ship are chosen. */
  readonly onChoose: () => void;
  readonly onBack: () => void;
}) {
  const copy = useHorizonWords('gauges', GAUGES_COPY);
  const [reader, setReader] = useState<GaugeReader>(READER_OF_ROLE[ctx.activeRole]);
  const [ready, setReady] = useState<Readonly<Record<string, boolean>>>({});
  const report = useCallback((id: string, is: boolean) => setReady((all) => (all[id] === is ? all : { ...all, [id]: is })), []);
  const modules = useMemo(() => {
    const first = GAUGE_READERS.indexOf(reader) * 10 + 1;
    return MODULE_REGISTRY.filter((m) => /^M\d\d$/.test(m.id) && numberOf(m.id) >= first && numberOf(m.id) < first + 10).sort((a, b) => numberOf(a.id) - numberOf(b.id));
  }, [reader]);
  const waiting = modules.filter((m) => ready[m.id] === false).length;
  const look = useCallback(
    (card: VisionCardSpec, onWhy: () => void) => (
      <Gauge
        card={card}
        copy={copy}
        question={copy.questions[reader][(numberOf(card.id) - 1) % 10] ?? card.title}
        activeRole={ctx.activeRole}
        onChangeRole={ctx.onChangeRole}
        onWhy={onWhy}
        onReady={report}
      />
    ),
    [copy, ctx.activeRole, ctx.onChangeRole, reader, report]
  );

  return (
    <HorizonPage
      testId="gauges-page"
      screen="gauges"
      title={copy.titles[reader]}
      place={place}
      onBack={onBack}
      lead={
        <>
          <p data-testid="gauges-count">{waiting === 0 ? copy.allReady : copy.waiting(waiting, modules.length)}</p>
          {(!ctx.route || !ctx.vessel) && <button type="button" className="hp-act" data-testid="gauges-choose" onClick={onChoose}>{copy.choose}</button>}
        </>
      }
    >
      <div className="hp-tabs" role="group" aria-label={copy.titles[reader]}>
        {GAUGE_READERS.map((r) => (
          <button key={r} type="button" data-testid={`gauges-${r}`} aria-pressed={r === reader} onClick={() => setReader(r)}>{copy.readers[r]}</button>
        ))}
      </div>
      <ModuleCardLook.Provider value={look}>
        <ul className="hp-gauges">
          {modules.map(({ id, Component }) => <Component key={id} ctx={ctx} />)}
        </ul>
      </ModuleCardLook.Provider>
    </HorizonPage>
  );
}

function Gauge({ card, copy, question, activeRole, onChangeRole, onWhy, onReady }: {
  readonly card: VisionCardSpec;
  readonly copy: GaugesCopy;
  readonly question: string;
  readonly activeRole: OperationalRole;
  readonly onChangeRole: (role: OperationalRole) => void;
  readonly onWhy: () => void;
  readonly onReady: (id: string, ready: boolean) => void;
}) {
  const { tf } = useI18n();
  const [open, setOpen] = useState(false);
  const body = useId();
  // The team's tools count themselves (one state, five lines); their answer is their sentence, not that number.
  const tool = card.id >= 'M41' && card.id !== 'M45';
  const known = card.metricValue !== null && Number.isFinite(card.metricValue);
  const answered = tool || known;
  useLayoutEffect(() => onReady(card.id, answered), [card.id, answered, onReady]);
  return (
    <li
      data-testid={`vision-module-${card.id}`}
      data-module-id={card.id}
      data-module-code={card.code}
      data-commercial-secret={card.commercialSecret || undefined}
      data-urgent={(answered && card.status === 'critical') || undefined}
      className={card.commercialSecret ? 'caelus-redacted-print' : undefined}
    >
      <button type="button" aria-expanded={open} aria-controls={body} onClick={() => setOpen((v) => !v)}>
        <span>{question}<small>{card.detailLine}</small></span>
        <span>
          {known && !tool && <TelemetryNumber value={card.metricValue} unit={card.metricUnit} decimals={card.metricDecimals ?? 0} commercialSecret={card.commercialSecret} />}
          {answered && card.status === 'critical' && <small>{copy.critical}</small>}
        </span>
      </button>
      <div id={body} hidden={!open}>
        <p>{card.subtitle}</p>
        {card.id === 'M47' && (
          <div className="hp-chips" role="group" aria-label={tf('role-group-aria')}>
            {OPERATIONAL_ROLES.map((r) => (
              <button
                key={r.id}
                type="button"
                data-testid={`gauges-role-${r.id}`}
                aria-pressed={activeRole === r.id}
                onClick={() => onChangeRole(r.id)}
              >
                {tf(r.key)}
              </button>
            ))}
          </div>
        )}
        <div className="hp-row">
          {card.actionLabel && card.onAction && <button type="button" className="hp-word" data-testid={`module-action-${card.id}`} onClick={card.onAction}>{card.actionLabel}</button>}
          <button type="button" className="hp-word" data-testid={`provenance-btn-${card.id}`} onClick={onWhy}>{copy.why}</button>
        </div>
        {card.extraFooter && <div className="hp-old">{card.extraFooter}</div>}
      </div>
    </li>
  );
}
