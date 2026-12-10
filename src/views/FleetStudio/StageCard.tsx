import React from 'react';
import { Check } from 'lucide-react';

export type StageStatus = 'done' | 'active' | 'todo';

/**
 * The studio's passage plan: four waypoints on one vertical line. A finished leg is drawn solid,
 * the current waypoint opens its work area in place, and later ones wait greyed out.
 */
const STAGE_CSS = `
.fleet-plan { --plan-line: #2C4C66; --plan-done: #4ADE9A; --plan-now: #4DD0E1; --plan-ink: #E9F0F5; --plan-muted: #8CA2B3;
  display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.fleet-wp { position: relative; display: grid; grid-template-columns: 28px minmax(0, 1fr); column-gap: 12px; }
.fleet-wp::before { content: ''; position: absolute; left: 13px; top: 28px; bottom: -2px; width: 2px; background: var(--plan-line); }
.fleet-wp:last-child::before { display: none; }
.fleet-wp[data-status='done']::before { background: var(--plan-done); }
.fleet-wp-node { width: 28px; height: 28px; border-radius: 0; display: grid; place-items: center; position: relative; z-index: 1;
  font-size: 12px; font-weight: 700; background: #07121B; border: 2px solid var(--plan-line); color: var(--plan-muted);
  font-variant-numeric: tabular-nums; }
.fleet-wp[data-status='done'] .fleet-wp-node { background: var(--plan-done); border-color: var(--plan-done); color: #04251a; }
.fleet-wp[data-status='active'] .fleet-wp-node { border-color: var(--plan-now); color: var(--plan-now); outline: 3px solid rgba(77, 208, 225, 0.16); outline-offset: 1px; }
.fleet-wp-head { all: unset; box-sizing: border-box; display: flex; flex-direction: column; gap: 2px; min-width: 0; cursor: pointer; padding: 3px 0 18px; }
.fleet-wp-head:focus-visible { outline: 2px solid var(--plan-now); outline-offset: 3px; border-radius: 0; }
.fleet-wp-title { font-size: 15px; font-weight: 650; letter-spacing: -0.005em; color: var(--plan-ink); }
.fleet-wp[data-status='todo'] .fleet-wp-title { color: var(--plan-muted); font-weight: 550; }
.fleet-wp-summary { font-size: 12px; color: var(--plan-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.fleet-wp[data-status='done'] .fleet-wp-summary { color: #9fe8c4; }
.fleet-wp-body { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 2px 0 20px; }
.fleet-wp-body[hidden] { display: none; }
@media (prefers-reduced-motion: no-preference) {
  .fleet-wp-body:not([hidden]) { animation: fleet-wp-open 180ms ease-out; }
}
@keyframes fleet-wp-open { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }

/* Forms inside a waypoint: quiet, sentence-case, generous targets */
.fleet-wp-body > section, .fleet-wp-body > div > section { border: none !important; background: transparent !important; padding: 0 !important; min-width: 0; }
.fleet-wp-body > *, .fleet-wp-body label { min-width: 0; }
.fleet-wp-body .caelus-label-xs { text-transform: none !important; letter-spacing: 0 !important; font-size: 12px !important; font-weight: 600 !important; color: #B6C6D2 !important; }
.fleet-wp-body input:not([type='file']), .fleet-wp-body select, .fleet-wp-body textarea { min-width: 0; max-width: 100%; box-sizing: border-box; min-height: 36px;
  border-radius: 0 !important; background: #0C1B28 !important; border: 1px solid #22394D !important; color: #E9F0F5 !important; font-size: 13px !important; }
.fleet-wp-body input:focus-visible, .fleet-wp-body select:focus-visible { outline: 2px solid #4DD0E1; outline-offset: 1px; }
.fleet-wp-body button.caelus-btn-primary { border-radius: 0 !important; background: #4DD0E1 !important; color: #05222A !important; border: none !important; min-height: 36px; font-weight: 700 !important; }
.fleet-wp-body button.caelus-btn-ghost { border-radius: 0 !important; }
`;

export function StageCard(props: {
  index: number;
  title: string;
  summary?: string | null;
  status: StageStatus;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const { index, title, summary, status, open, onToggle, children } = props;
  return (
    <li
      id={`fleet-stage-${index}`}
      data-testid={`fleet-stage-card-${index}`}
      data-status={status}
      className="fleet-wp"
    >
      <span className="fleet-wp-node" aria-hidden>
        {status === 'done' ? <Check size={14} strokeWidth={3.2} /> : index}
      </span>
      <div style={{ minWidth: 0 }}>
        <button type="button" className="fleet-wp-head" aria-expanded={open} onClick={onToggle}>
          <span className="fleet-wp-title">{title}</span>
          {summary && !open ? <span className="fleet-wp-summary">{summary}</span> : null}
        </button>
        <div className="fleet-wp-body" hidden={!open}>
          {children}
        </div>
      </div>
    </li>
  );
}

export function StagePlan({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <ol className="fleet-plan" aria-label={label} data-testid="fleet-stage-plan">
      <style>{STAGE_CSS}</style>
      {children}
    </ol>
  );
}
