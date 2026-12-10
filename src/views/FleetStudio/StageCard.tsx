import React from 'react';
import { Check, ChevronDown } from 'lucide-react';

const STAGE_BODY_CSS = `
.fleet-stage-body > section,
.fleet-stage-body > div > section { border: none !important; background: transparent !important; padding: 0 !important; min-width: 0; }
.fleet-stage-body input, .fleet-stage-body select, .fleet-stage-body textarea { min-width: 0; max-width: 100%; box-sizing: border-box; }
.fleet-stage-body > *, .fleet-stage-body label { min-width: 0; }
`;

export type StageStatus = 'done' | 'active' | 'todo';

interface StageDef {
  index: number;
  title: string;
  status: StageStatus;
}

const COLORS: Record<StageStatus, string> = { done: '#34D399', active: '#FFFFFF', todo: '#525252' };

function Dot({ index, status }: { index: number; status: StageStatus }) {
  return (
    <span
      aria-hidden
      style={{
        width: 20,
        height: 20,
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 10.5,
        fontWeight: 800,
        border: `1px solid ${COLORS[status]}`,
        background: status === 'done' ? '#34D399' : 'transparent',
        color: status === 'done' ? '#052e1c' : COLORS[status],
      }}
    >
      {status === 'done' ? <Check size={12} strokeWidth={3} /> : index}
    </span>
  );
}

/** Four-step strip across the top of the studio's left panel; each step jumps to its card. */
export function StageStepper({ stages, onJump }: { stages: StageDef[]; onJump: (index: number) => void }) {
  return (
    <nav
      data-testid="fleet-stage-stepper"
      aria-label="Studio stages"
      style={{ display: 'grid', gridTemplateColumns: `repeat(${stages.length}, 1fr)`, gap: 6 }}
    >
      {stages.map((s) => (
        <button
          key={s.index}
          type="button"
          data-testid={`fleet-stage-step-${s.index}`}
          data-status={s.status}
          onClick={() => onJump(s.index)}
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 5,
            padding: '7px 8px',
            background: 'transparent',
            border: 'none',
            borderTop: `2px solid ${COLORS[s.status]}`,
            cursor: 'pointer',
            textAlign: 'left',
            color: s.status === 'todo' ? '#737373' : '#E5E5E5',
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
          }}
        >
          <Dot index={s.index} status={s.status} />
          <span>{s.title}</span>
        </button>
      ))}
    </nav>
  );
}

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
    <section
      id={`fleet-stage-${index}`}
      data-testid={`fleet-stage-card-${index}`}
      data-status={status}
      style={{ border: '1px solid #262626', background: '#0A0A0A', borderLeft: `3px solid ${COLORS[status]}` }}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 9,
          padding: '9px 10px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          color: '#FFFFFF',
          textAlign: 'left',
        }}
      >
        <Dot index={index} status={status} />
        <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{title}</span>
        {summary && !open ? (
          <span
            className="caelus-telemetry-num"
            style={{ marginLeft: 'auto', fontSize: 10.5, color: '#A3A3A3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}
          >
            {summary}
          </span>
        ) : (
          <span style={{ marginLeft: 'auto' }} />
        )}
        <ChevronDown size={14} style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', color: '#737373' }} />
      </button>
      <div
        hidden={!open}
        className="fleet-stage-body"
        style={{ display: open ? 'flex' : 'none', flexDirection: 'column', gap: 10, padding: '0 10px 10px', minWidth: 0 }}
      >
        <style>{STAGE_BODY_CSS}</style>
        {children}
      </div>
    </section>
  );
}
