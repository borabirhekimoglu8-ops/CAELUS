import React from 'react';
import { useI18n } from '../../i18n';
import { TrustDot } from '../ui/TrustDot';
import { COMPARE_COPY } from '../../domain/compare/compareCopy';
import type { CompareCell, CompareModeKind, CompareRow } from '../../domain/compare/compareModels';

export interface CompareTableProps {
  readonly mode: CompareModeKind;
  readonly leftHeading: string | null;
  readonly rightHeading: string | null;
  readonly rows: readonly CompareRow[];
  readonly nowMs?: number;
}

const cellBoxStyle: React.CSSProperties = {
  padding: '10px 12px',
  borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
  borderLeft: '1px solid var(--caelus-border-subtle, #16304D)',
  verticalAlign: 'top',
};

const renderCell = (
  cell: CompareCell,
  unknownText: string,
  noSourceText: string,
  nowMs?: number,
  sideTestId?: string
) => (
  <td style={cellBoxStyle} data-testid={sideTestId} data-unknown={cell.isUnknown ? 'true' : 'false'}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
      <TrustDot evidence={cell.evidence} nowMs={nowMs} showStaleInline={false} />
      <span
        className="caelus-telemetry-num"
        style={{
          fontSize: '13px',
          fontWeight: cell.isUnknown ? 500 : 700,
          color: cell.isUnknown
            ? 'var(--caelus-ink-muted, #9EB3CA)'
            : 'var(--caelus-ink-primary, #F3F6FA)',
        }}
      >
        {cell.isUnknown ? unknownText : cell.value}
      </span>
    </div>
    <div
      style={{
        marginTop: '4px',
        fontSize: '11px',
        color: 'var(--caelus-ink-muted, #9EB3CA)',
        letterSpacing: '0.02em',
      }}
    >
      {cell.sourceLabel ?? noSourceText}
    </div>
  </td>
);

/**
 * Shared side-by-side comparison table (Prompt 27 / Part A.2).
 * Square 0px geometry, sapphire + gold CAELUS tokens, TrustDot + source on every value.
 */
export const CompareTable: React.FC<CompareTableProps> = ({
  mode,
  leftHeading,
  rightHeading,
  rows,
  nowMs,
}) => {
  const { locale } = useI18n();
  const copy = COMPARE_COPY[locale] ?? COMPARE_COPY.en;

  if (!leftHeading && !rightHeading) {
    return (
      <div
        data-testid="compare-empty-state"
        style={{
          padding: '24px 18px',
          border: '1px solid var(--caelus-border-subtle, #16304D)',
          background: 'var(--caelus-surface, #071729)',
          color: 'var(--caelus-ink-secondary, #D6E1EE)',
          fontSize: '13px',
          borderRadius: '0px',
        }}
      >
        {mode === 'ships' ? copy.emptyShipsHint : copy.emptyPortsHint}
      </div>
    );
  }

  return (
    <div
      data-testid="compare-table-wrap"
      style={{
        width: '100%',
        overflowX: 'auto',
        border: '1px solid var(--caelus-border-strong, #23466E)',
        background: 'var(--caelus-surface, #071729)',
        borderRadius: '0px',
      }}
    >
      <table
        data-testid="compare-table"
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          textAlign: 'left',
        }}
      >
        <thead>
          <tr
            style={{
              background: 'var(--caelus-header-bg, #040B14)',
              borderBottom: '2px solid var(--caelus-gold, #C4A66F)',
            }}
          >
            <th
              scope="col"
              style={{
                padding: '10px 12px',
                fontSize: '11.5px',
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: 'var(--caelus-gold-text, #F5E7C6)',
                width: '28%',
              }}
            >
              {copy.metricColumn}
            </th>
            <th
              scope="col"
              data-testid="compare-col-left"
              style={{
                padding: '10px 12px',
                fontSize: '13px',
                fontWeight: 700,
                color: 'var(--caelus-ink-primary, #F3F6FA)',
                borderLeft: '1px solid var(--caelus-border-subtle, #16304D)',
                width: '36%',
              }}
            >
              {leftHeading ?? copy.unknownValue}
            </th>
            <th
              scope="col"
              data-testid="compare-col-right"
              style={{
                padding: '10px 12px',
                fontSize: '13px',
                fontWeight: 700,
                color: 'var(--caelus-ink-primary, #F3F6FA)',
                borderLeft: '1px solid var(--caelus-border-subtle, #16304D)',
                width: '36%',
              }}
            >
              {rightHeading ?? copy.unknownValue}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-testid={`compare-row-${row.id}`}>
              <th
                scope="row"
                style={{
                  padding: '10px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: 'var(--caelus-ink-secondary, #D6E1EE)',
                  borderBottom: '1px solid var(--caelus-border-subtle, #16304D)',
                  verticalAlign: 'top',
                }}
              >
                {copy.rowLabels[row.labelKey]}
              </th>
              {renderCell(row.left, copy.unknownValue, copy.noSourceLabel, nowMs, `compare-cell-${row.id}-left`)}
              {renderCell(row.right, copy.unknownValue, copy.noSourceLabel, nowMs, `compare-cell-${row.id}-right`)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
