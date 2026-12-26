/** Depth and length limit of a port nobody has recorded, written by the person who knows it. */
import { useState, type FormEvent } from 'react';
import type { GlobalPort } from '../../contracts';
import { isPortDepth, isPortLength, type OwnPortLimits } from '../../domain/ports/ownPortLimits';
import { PageField } from './HorizonPage';
import type { PassageCopy } from './passageCopy';

const written = (n: number | null) => (n === null ? '' : String(n));

export function PortLimitsForm({
  port,
  copy,
  metres,
  onSave,
}: {
  readonly port: GlobalPort;
  readonly copy: PassageCopy['ownPort'];
  readonly metres: (n: number) => string;
  readonly onSave: (limits: OwnPortLimits | null) => void;
}) {
  const own = port.ownLimits === true && port.maxDepthMeters !== null;
  const [writing, setWriting] = useState(false);
  const [depth, setDepth] = useState(written(port.maxDepthMeters));
  const [length, setLength] = useState(written(port.maxLoaMeters));
  const whole = isPortDepth(Number(depth)) && (length.trim() === '' || isPortLength(Number(length)));
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!whole) return;
    onSave({ depthMeters: Number(depth), lengthMeters: length.trim() === '' ? null : Number(length) });
    setWriting(false);
  };
  if (own && !writing) {
    return (
      <p data-testid={`port-limits-own-${port.unlocode}`}>
        {copy.yours(port.name, metres(port.maxDepthMeters ?? 0))}
        {port.maxLoaMeters !== null && ` ${copy.yoursLength(metres(port.maxLoaMeters))}`}{' '}
        <button type="button" className="hp-word" data-testid={`port-limits-change-${port.unlocode}`} onClick={() => setWriting(true)}>{copy.change}</button>{' '}
        <button type="button" className="hp-word" data-testid={`port-limits-forget-${port.unlocode}`} onClick={() => onSave(null)}>{copy.forget}</button>
      </p>
    );
  }
  return (
    <form data-testid={`port-limits-${port.unlocode}`} onSubmit={save}>
      <p>{copy.ask(port.name)}</p>
      <div className="hp-form">
        <PageField name={copy.depth}>
          <input type="number" inputMode="decimal" min={0} max={60} step="0.1" data-testid={`port-limits-depth-${port.unlocode}`} value={depth} onChange={(e) => setDepth(e.target.value)} />
        </PageField>
        <PageField name={copy.length}>
          <input type="number" inputMode="decimal" min={0} max={600} step="1" data-testid={`port-limits-length-${port.unlocode}`} value={length} onChange={(e) => setLength(e.target.value)} />
        </PageField>
        <button type="submit" className="hp-act" data-testid={`port-limits-save-${port.unlocode}`} disabled={!whole}>{copy.save}</button>
      </div>
      <p>{copy.kept}</p>
    </form>
  );
}
