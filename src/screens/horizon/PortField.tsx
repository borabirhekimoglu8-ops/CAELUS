/** A port by its name or its code. The world's port list is long, so it is fetched when the field is first entered. */
import { useId, useRef, useState } from 'react';
import { fetchPorts, fold, portLabel, searchPorts, type Port } from '../../world/data/ports';
import { PageField } from './HorizonPage';

const CODE = /^[A-Z]{2}[A-Z0-9]{3}$/;

/** The code of what was typed: "Rotterdam (NLRTM)", "nlrtm" or "Rotterdam". Null when it names no one port. */
export function portCode(typed: string, ports: readonly Port[]): string | null {
  const chosen = /\(([A-Z]{2}[A-Z0-9]{3})\)$/.exec(typed.trim())?.[1];
  if (chosen) return chosen;
  const code = typed.trim().toUpperCase();
  if (ports.some((p) => p.unlocode === code)) return code;
  const named = ports.filter((p) => fold(p.name) === fold(typed));
  if (named.length === 1) return named[0].unlocode;
  // Without the list a well-formed code is taken at its word; the server checks it.
  return ports.length === 0 && CODE.test(code) ? code : null;
}

export function PortField({ name, hint, code, error, testId, onCode }: {
  readonly name: string;
  readonly hint: string;
  /** The port the field starts with; the caller gives the field a new key when another one is handed over. */
  readonly code: string;
  readonly error?: string | null;
  readonly testId: string;
  /** The code and the name it was found under; an empty code while the text names no port. */
  readonly onCode: (code: string, name: string | null) => void;
}) {
  const list = useId();
  const [typed, setTyped] = useState(code);
  const latest = useRef(code);
  const [ports, setPorts] = useState<readonly Port[]>([]);
  const settle = (text: string, all: readonly Port[]) => {
    const found = portCode(text, all) ?? '';
    onCode(found, all.find((p) => p.unlocode === found)?.name ?? null);
  };
  return (
    <PageField name={name} error={error}>
      <input
        type="text"
        autoComplete="off"
        data-testid={testId}
        list={list}
        placeholder={hint}
        value={typed}
        aria-invalid={error ? true : undefined}
        onFocus={() => {
          if (ports.length > 0) return;
          void fetchPorts().then((all) => {
            setPorts(all);
            // What was typed while the list was on its way is looked up once it is here.
            if (latest.current) settle(latest.current, all);
          });
        }}
        onChange={(e) => {
          latest.current = e.target.value;
          setTyped(e.target.value);
          settle(e.target.value, ports);
        }}
      />
      <datalist id={list}>
        {searchPorts(ports, typed, 8).map((p) => <option key={p.unlocode} value={portLabel(ports, p.unlocode)} />)}
      </datalist>
    </PageField>
  );
}
