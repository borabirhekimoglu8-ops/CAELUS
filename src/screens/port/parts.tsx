/** Small pieces the sections of the port page share. */
import React, { useState } from 'react';
import type { NamedBody } from './portLive';

export const Out: React.FC<{ to: NamedBody }> = ({ to }) =>
  to.url ? <a href={to.url} target="_blank" rel="noreferrer noopener">{to.name}</a> : <>{to.name}</>;

/** The first few rows, and the rest behind one press. */
export function Rows<T>({ items, first, more, row, className = 'port-rows' }: { items: readonly T[]; first: number; more: string; row: (item: T) => React.ReactNode; className?: string }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className={className}>{(all ? items : items.slice(0, first)).map(row)}</ul>
      {items.length > first && !all && (
        <button type="button" className="port-link" onClick={() => setAll(true)}>{more}</button>
      )}
    </>
  );
}

export const Phone: React.FC<{ number: string }> = ({ number }) => <a href={`tel:${number.replace(/[^\d+]/g, '')}`}>{number}</a>;
