/** The tools beside the ship: how it is looked at, and the files it can be taken away as. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { triggerBinaryFileDownload } from '../../contracts/fleetStudioIpc';
import type { ShipModel } from '../../naval/shipyard';
import type { FleetCopy } from './fleetCopy';
import type { FleetShip } from './fleetShip';
import { shipFiles } from './saveShip';
import { SIGHTS, type Light, type ShipView, type Sight } from './ShipStage';

function Panel({ title, close, testId, onClose, children }: {
  readonly title: string; readonly close: string; readonly testId: string; readonly onClose: () => void; readonly children: ReactNode;
}) {
  const shut = useRef<HTMLButtonElement>(null);
  useEffect(() => shut.current?.focus({ preventScroll: true }), []);
  return (
    <aside
      className="fl-panel"
      aria-label={title}
      data-testid={testId}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
    >
      <header>
        <h3>{title}</h3>
        <button ref={shut} type="button" onClick={onClose}>{close}</button>
      </header>
      {children}
    </aside>
  );
}

function Choice<T extends string>({ name, options, value, onChoose, testId }: {
  readonly name: string; readonly options: readonly (readonly [T, string])[]; readonly value: T | null; readonly onChoose: (v: T) => void; readonly testId: string;
}) {
  return (
    <div role="group" aria-label={name} className="fl-choice">
      <h4>{name}</h4>
      {options.map(([v, words]) => (
        <button key={v} type="button" data-testid={`${testId}-${v}`} aria-pressed={value === v} onClick={() => onChoose(v)}>{words}</button>
      ))}
    </div>
  );
}

function Switch({ words, on, onChange, testId }: { readonly words: string; readonly on: boolean; readonly onChange: (on: boolean) => void; readonly testId: string }) {
  return (
    <label className="fl-switch">
      <span>{words}</span>
      <input type="checkbox" role="switch" data-testid={testId} checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

const list = <T extends string>(words: Record<T, string>) => Object.entries(words) as [T, string][];

export function ViewPanel({ copy, title, close, view, onView, built, onMap, onClose }: {
  readonly copy: FleetCopy['view']; readonly title: string; readonly close: string; readonly view: ShipView; readonly onView: (view: ShipView) => void;
  /** The ship has a twin; without one only the light can change. */
  readonly built: boolean;
  readonly onMap: (() => void) | null; readonly onClose: () => void;
}) {
  return (
    <Panel title={title} close={close} testId="fleet-view-panel" onClose={onClose}>
      {built ? (
        <>
          <Choice<Sight> name={copy.sight} testId="fleet-sight" options={list(copy.sights)} value={view.sight} onChoose={(sight) => onView({ ...view, sight, bearing: SIGHTS[sight], above: sight === 'above' })} />
          <Choice<ShipView['look']> name={copy.hull} testId="fleet-look" options={list(copy.looks)} value={view.look} onChoose={(look) => onView({ ...view, look })} />
          {view.look === 'sources' && <p>{copy.sourcesNote}</p>}
          {view.look === 'section' && <p>{copy.sectionNote}</p>}
        </>
      ) : (
        <p>{copy.onlyLight}</p>
      )}
      <Choice<Light> name={copy.light} testId="fleet-light" options={list(copy.lights)} value={view.light} onChoose={(light) => onView({ ...view, light })} />
      {built && (
        <>
          <Switch words={copy.deckLights} testId="fleet-deck-lights" on={view.deckLights} onChange={(deckLights) => onView({ ...view, deckLights })} />
          {view.deckLights && <p>{copy.deckNote}</p>}
          <Switch words={copy.sizes} testId="fleet-show-sizes" on={view.sizes} onChange={(sizes) => onView({ ...view, sizes })} />
          <Switch words={copy.turning} testId="fleet-turning" on={view.turning} onChange={(turning) => onView({ ...view, turning })} />
        </>
      )}
      <div className="fl-row">
        {built && <button type="button" className="fl-word" data-testid="fleet-turn-round" onClick={() => onView({ ...view, turnedRound: !view.turnedRound })}>{copy.turnRound}</button>}
        {onMap && <button type="button" className="fl-word" data-testid="fleet-open-map" onClick={onMap}>{copy.map}</button>}
      </div>
    </Panel>
  );
}

export function FilesPanel({ copy, title, close, ship, model, onWorkshop, onClose }: {
  readonly copy: FleetCopy['files']; readonly title: string; readonly close: string; readonly ship: FleetShip; readonly model: ShipModel | null; readonly onWorkshop: () => void; readonly onClose: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (kind: 'glb' | 'usdz' | 'usda') => {
    if (!model) return;
    setBusy(true);
    setFailed(false);
    try {
      const files = await shipFiles(ship, model);
      const name = `IMO_${ship.imo}_CAELUS.${kind}`;
      if (kind === 'glb') triggerBinaryFileDownload(files.glb, name, 'model/gltf-binary');
      else if (kind === 'usdz') triggerBinaryFileDownload(files.usdz(), name, 'model/vnd.usdz+zip');
      else triggerBinaryFileDownload(new TextEncoder().encode(files.usda), name, 'text/plain; charset=utf-8');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const row = (words: string, note: string, onPress: () => void, testId: string) => (
    <li>
      <button type="button" data-testid={testId} disabled={busy} onClick={onPress}>
        {words}
        <small>{note}</small>
      </button>
    </li>
  );
  return (
    <Panel title={title} close={close} testId="fleet-files-panel" onClose={onClose}>
      {!model && <p>{copy.none}</p>}
      <ul className="fl-list">
        {model && row(copy.glb, copy.glbNote, () => void save('glb'), 'fleet-file-glb')}
        {model && row(copy.usdz, copy.usdzNote, () => void save('usdz'), 'fleet-file-usdz')}
        {model && row(copy.usda, copy.usdaNote, () => void save('usda'), 'fleet-file-usda')}
        {row(copy.rest, copy.restNote, onWorkshop, 'fleet-file-rest')}
      </ul>
      {failed && <p role="alert">{copy.failed}</p>}
    </Panel>
  );
}
