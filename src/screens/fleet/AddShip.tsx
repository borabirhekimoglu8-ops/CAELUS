/** Adding a ship, one question at a time: its number, its photo, the line on the photo, and only then saving. */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { validateImoNumber, type VerifiedImoVessel } from '../../data/imoVesselsRegistry';
import { assertContract, ImoOnboardReplySchema } from '../../contracts/fleet';
import { FIRST_RUN_COPY } from '../../domain/onboarding/firstRunCopy';
import {
  applyManualFieldEdit, buildFirstRunDraftFromOnboardResponse, FIRST_RUN_FIELD_ORDER, getUnusableRequiredKeys, persistOnboardedShipMeta,
  type FirstRunDraftState, type ImoOnboardResponse,
} from '../../domain/onboarding/firstRunModel';
import { useI18n } from '../../i18n';
import type { ShipModel } from '../../naval/shipyard';
import type { PhotoPixels, ShipKind } from '../../naval/shipyard/types';
import type { FleetCopy, LegacyWayId } from './fleetCopy';
import { draftShip, type FleetShip } from './fleetShip';
import { LineOnPhoto } from './LineOnPhoto';
import { saveShip } from './saveShip';
import {
  FIRST_LINE, kindOfType, layDown, readPhoto, saveLine, yardExtraInput, yardInput,
  type PhotoLine, type StoredExtraView,
} from './yard';

type Step = 'imo' | 'photo' | 'twin' | 'save';
const STEPS: readonly Step[] = ['imo', 'photo', 'twin', 'save'];
const KINDS: readonly ShipKind[] = ['passenger', 'cargo', 'service'];
const LEGACY_WAYS: readonly LegacyWayId[] = ['generative', 'depth', 'twin', 'photo', 'cad'];

const NOTHING_KNOWN = (imo: string): ImoOnboardResponse => ({
  ok: true, imo, found: false,
  fields: { name: null, flagIso2: null, grossTonnage: null, buildYear: null, loaMeters: null, beamMeters: null, draftMeters: null, mmsi: null, shipType: null },
  fieldSources: {}, photo: null, lastPosition: null, sources: [], elapsedMs: 0, fetchedAtUtc: new Date().toISOString(),
});

/** What the sea behind the steps shows. */
export interface OnTheSlip {
  readonly ship: FleetShip | null;
  readonly model: ShipModel | null;
  readonly title: string;
}

export interface AddShipAgain {
  readonly ship: FleetShip;
  readonly photo: Blob | null;
  readonly line: PhotoLine | null;
  readonly sisterConfirmed?: boolean;
  readonly sisterOf?: string | null;
  readonly extraViews?: readonly StoredExtraView[];
}

export function AddShip({ copy, firstImo, again, empty, onStage, onSaved, onCancel, onWorkshop }: {
  readonly copy: FleetCopy;
  /** A number the user already gave somewhere else. */
  readonly firstImo: string | null;
  /** A ship of the fleet whose twin is built, or built again. */
  readonly again: AddShipAgain | null;
  /** The fleet is empty, so there is nothing to go back to. */
  readonly empty: boolean;
  readonly onStage: (slip: OnTheSlip) => void;
  readonly onSaved: (vessel: VerifiedImoVessel) => void;
  readonly onCancel: () => void;
  readonly onWorkshop: (legacyWay?: LegacyWayId) => void;
}) {
  const { locale } = useI18n();
  const first = FIRST_RUN_COPY[locale] ?? FIRST_RUN_COPY.en;
  const c = copy.add;
  const [step, setStep] = useState<Step>(again ? (again.photo ? 'twin' : 'photo') : 'imo');
  const [imo, setImo] = useState(firstImo ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [draft, setDraft] = useState<FirstRunDraftState | null>(null);
  const [kind, setKind] = useState<ShipKind | null>(again?.ship.kind ?? null);
  const [photo, setPhoto] = useState<Blob | null>(again?.photo ?? null);
  /** The photo is the one the open archive gave, so its author is named; the user's own needs no credit. */
  const [fromArchive, setFromArchive] = useState(false);
  const [pixels, setPixels] = useState<PhotoPixels | null>(null);
  const [line, setLine] = useState<PhotoLine>(again?.line ?? FIRST_LINE);
  const [model, setModel] = useState<ShipModel | null>(null);

  // Sister-ship explicit confirmation gate.
  const [useSister, setUseSister] = useState<boolean>(Boolean(again?.sisterOf));
  const [sisterConfirmed, setSisterConfirmed] = useState<boolean>(Boolean(again?.sisterConfirmed));
  const [sisterName, setSisterName] = useState<string>(again?.sisterOf ?? '');

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const ship = useMemo<FleetShip | null>(
    () => (again ? { ...again.ship, kind } : draft && draftShip(draft, kind)),
    [again, draft, kind],
  );
  const url = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const sisterClean = sisterName.trim();
  const sisterReady = !useSister || (sisterConfirmed && sisterClean.length >= 2);

  const fails = model?.proof.verdict === 'fails';
  const title =
    step === 'imo' ? (empty ? copy.firstShip : draft && ship ? ship.name : c.which)
      : step === 'photo' ? (ship?.name ?? c.which)
        : step === 'twin' ? c.lineTitle
          : ship ? (fails ? c.failsTitle(ship.name) : c.readyTitle(ship.name)) : c.which;
  useEffect(() => {
    onStage({ ship: step === 'twin' ? null : ship, model: step === 'save' ? model : null, title });
  }, [onStage, ship, model, step, title]);

  const openPhoto = async (file: Blob, next: Step) => {
    if (!sisterReady) {
      setNote(c.sisterRequired);
      return;
    }
    setNote(null);
    try {
      const read = await readPhoto(file);
      if (!alive.current) return;
      if (file !== photo) {
        setLine(FIRST_LINE);
        setFromArchive(false);
      }
      setPhoto(file);
      setPixels(read);
      setModel(null);
      setStep(next);
    } catch {
      if (alive.current) setNote(c.photoBad);
    }
  };
  useEffect(() => {
    if (step === 'twin' && photo && !pixels) void openPhoto(photo, 'twin');
    // Only for a ship that is opened straight at its line.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Offline / zero-network manual particulars entry: validates IMO modulo-10 locally without calling fetch. */
  const startManual = () => {
    if (!validateImoNumber(imo)) return setNote(first.invalidImoError);
    setNote(null);
    const next = buildFirstRunDraftFromOnboardResponse(NOTHING_KNOWN(imo));
    setDraft(next);
    setKind(null);
  };

  const lookUp = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!validateImoNumber(imo)) return setNote(first.invalidImoError);
    setNote(null);
    setBusy(true);
    let answer = NOTHING_KNOWN(imo);
    try {
      const r = await fetch(`/api/v1/fleet/imo/${imo}/onboard`, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`HTTP_${r.status}`);
      answer = assertContract(ImoOnboardReplySchema, await r.json(), 'fleet onboard') as ImoOnboardResponse;
      if (alive.current && answer.unavailableSources?.length) setNote(first.registrySlowError);
    } catch {
      // Without an answer every field stays empty and can be typed in, and is marked so.
      if (alive.current) setNote(first.lookupFailedError);
    }
    if (!alive.current) return;
    const next = buildFirstRunDraftFromOnboardResponse(answer);
    setDraft(next);
    setKind(kindOfType(next.shipType));
    setBusy(false);
  };
  useEffect(() => {
    if (firstImo && !again) void lookUp();
    // Once, for a number that was given before this opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const missing = draft
    ? [...(draft.fields.name.value.trim().length < 2 ? [first.fieldLabels.name] : []), ...getUnusableRequiredKeys(draft).map((k) => first.fieldLabels[k]), ...(kind ? [] : [c.kind])]
    : [];
  const toPhoto = async (e: FormEvent) => {
    e.preventDefault();
    if (missing.length > 0 || !ship) return setNote(`${c.missing}: ${missing.join(', ')}`);
    setNote(null);
    setBusy(true);
    const found = photo ?? (await ship.photo());
    if (!alive.current) return;
    setPhoto(found);
    if (!photo) setFromArchive(found !== null);
    setBusy(false);
    setStep('photo');
  };

  const build = async () => {
    if (!sisterReady) return setNote(c.sisterRequired);
    if (!ship || !pixels || !ship.kind || !ship.lengthM || !ship.beamM || !ship.draftM) return;
    setBusy(true);
    setNote(null);
    const { lengthM, beamM, draftM, grossTonnage } = ship;
    const extraInputs = await Promise.all(
      (again?.extraViews ?? []).map(async (ev) =>
        yardExtraInput(await readPhoto(ev.blob), ev.view, ev.line, {
          sisterConfirmed: ev.sisterConfirmed,
          sisterOf: ev.sisterOf,
        }),
      ),
    ).catch(() => []);
    const input = yardInput(
      pixels,
      line,
      { lengthM, beamM, draftM, grossTonnage },
      ship.kind,
      useSister
        ? { sisterConfirmed: true, sisterOf: sisterClean, extraViews: extraInputs }
        : extraInputs.length
          ? { extraViews: extraInputs }
          : undefined,
    );
    const result = await layDown(ship.imo, input).catch(() => null);
    if (!alive.current) return;
    setBusy(false);
    if (!result?.ok) return setNote(copy.line.states[result?.reason ?? 'no-edge']);
    setModel(result.ship);
    setStep('save');
  };

  const save = async () => {
    if (!ship) return;
    if (model && !sisterReady) return setNote(c.sisterRequired);
    setBusy(true);
    setNote(null);
    try {
      const isSister = Boolean(model && useSister && sisterConfirmed && sisterClean);
      if (model && ship.kind) {
        await saveLine(ship.imo, {
          line,
          kind: ship.kind,
          ...(isSister ? { sisterConfirmed: true, sisterOf: sisterClean, primaryBlob: photo } : {}),
          ...(again?.extraViews?.length ? { extraViews: again.extraViews } : {}),
        });
      }
      const vessel = await saveShip(ship, photo, model, isSister ? { photoIsSister: true } : undefined);
      if (draft) {
        persistOnboardedShipMeta({
          imo: draft.imo, grossTonnage: ship.grossTonnage, buildYear: ship.buildYear,
          fieldProvenance: Object.fromEntries(FIRST_RUN_FIELD_ORDER.map((k) => [k, draft.fields[k].provenance])),
          fieldSources: Object.fromEntries(FIRST_RUN_FIELD_ORDER.map((k) => [k, draft.fields[k].sourceId])),
          photo: !isSister && fromArchive ? draft.photo : null, lastPosition: draft.lastPosition, onboardingElapsedMs: 0, onboardedAtUtc: new Date().toISOString(),
        });
      }
      onSaved(vessel);
    } catch {
      if (alive.current) {
        setBusy(false);
        setNote(c.saveFailed);
      }
    }
  };

  const picker = (words: string, main: boolean) => (
    <label className={main ? 'fl-act' : 'fl-word'}>
      {words}
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        data-testid="fleet-add-photo-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void openPhoto(file, 'twin');
        }}
      />
    </label>
  );
  const reached = (s: Step) =>
    s === 'imo' ? !again : s === 'photo' ? ship !== null && missing.length === 0 : s === 'twin' ? pixels !== null : model !== null || step === 'save';

  const sisterControls = (
    <div className="fl-sister-box" data-testid="fleet-sister-gate">
      <label className="fl-check">
        <input
          type="checkbox"
          data-testid="fleet-sister-toggle"
          checked={useSister}
          onChange={(e) => {
            setUseSister(e.target.checked);
            if (!e.target.checked) {
              setSisterConfirmed(false);
              setSisterName('');
            }
            setNote(null);
          }}
        />
        <span>{c.sisterToggle}</span>
      </label>
      {useSister && (
        <div className="fl-sister-confirm">
          <label className="fl-check">
            <input
              type="checkbox"
              data-testid="fleet-sister-confirm"
              checked={sisterConfirmed}
              onChange={(e) => {
                setSisterConfirmed(e.target.checked);
                setNote(null);
              }}
            />
            <span>{c.sisterConfirm}</span>
          </label>
          <label className="fl-sister-field">
            <span>{c.sisterNameLabel}</span>
            <input
              type="text"
              data-testid="fleet-sister-name"
              placeholder={c.sisterNameLabel}
              value={sisterName}
              onChange={(e) => {
                setSisterName(e.target.value);
                setNote(null);
              }}
            />
          </label>
          {sisterConfirmed && sisterClean.length >= 2 && (
            <span className="fl-sister-tag" data-testid="fleet-sister-tag-preview">{`kardeş gemi: ${sisterClean}`}</span>
          )}
        </div>
      )}
    </div>
  );

  const otherWays = (
    <details className="fl-more" data-testid="fleet-other-ways">
      <summary>{c.otherWays}</summary>
      <p>{c.otherWaysNote}</p>
      <div className="fl-row">
        {LEGACY_WAYS.map((way) => (
          <button
            key={way}
            type="button"
            className="fl-word"
            data-testid={`fleet-legacy-way-${way}`}
            onClick={() => onWorkshop(way)}
          >
            {c.legacyWays[way]}
          </button>
        ))}
        <button type="button" className="fl-word" data-testid="fleet-other-ways-open" onClick={() => onWorkshop()}>{c.otherWaysOpen}</button>
      </div>
    </details>
  );

  return (
    <div className="fl-add" data-testid="fleet-add" data-step={step}>
      {step === 'imo' && !draft && (
        <>
          <p>{empty ? copy.firstShipHint : c.whichHint}</p>
          <form className="fl-ask" onSubmit={(e) => void lookUp(e)}>
            <input
              inputMode="numeric"
              autoComplete="off"
              maxLength={7}
              data-testid="fleet-add-imo"
              aria-label={c.field}
              placeholder={c.field}
              value={imo}
              onChange={(e) => setImo(e.target.value.replace(/\D/g, '').slice(0, 7))}
            />
            <button type="submit" data-testid="fleet-add-lookup" disabled={busy}>{busy ? c.getting : c.get}</button>
          </form>
          <div className="fl-row">
            <button type="button" className="fl-word" data-testid="fleet-add-manual" disabled={busy} onClick={startManual}>{c.manualEntry}</button>
            <button type="button" className="fl-word" data-testid="fleet-other-ways-open" onClick={() => onWorkshop()}>{c.otherWaysOpen}</button>
          </div>
        </>
      )}
      {step === 'imo' && draft && (
        <form className="fl-form" onSubmit={(e) => void toPhoto(e)}>
          <p>{c.found(ship?.name ?? '', draft.fields.loaMeters.value || copy.unknown)}</p>
          <div className="fl-fields">
            {FIRST_RUN_FIELD_ORDER.map((k) => (
              <label key={k} data-field={k}>
                <span>{first.fieldLabels[k]}</span>
                <input
                  data-testid={`fleet-add-${k}`}
                  value={draft.fields[k].value}
                  inputMode={k === 'name' || k === 'flagIso2' ? 'text' : 'decimal'}
                  onChange={(e) => setDraft(applyManualFieldEdit(draft, k, e.target.value))}
                />
                {draft.fields[k].provenance === 'manual' && <small>{copy.identity.typedIn}</small>}
              </label>
            ))}
          </div>
          <KindChoice copy={c} kind={kind} onKind={setKind} />
          <button type="submit" className="fl-act" data-testid="fleet-add-next" disabled={busy}>{c.next}</button>
        </form>
      )}
      {step === 'photo' && (
        <>
          {(fromArchive || !photo) && <p>{photo ? c.photoFound : c.photoNone}</p>}
          {sisterControls}
          <div className="fl-photo">
            {url && <img src={url} alt={ship?.name ?? ''} />}
            <div>
              {photo && <button type="button" className="fl-act" data-testid="fleet-add-use-photo" disabled={!sisterReady} onClick={() => void openPhoto(photo, 'twin')}>{c.usePhoto}</button>}
              {picker(photo ? c.otherPhoto : c.choosePhoto, !photo)}
              <button type="button" className="fl-word" data-testid="fleet-add-no-photo" onClick={() => { setModel(null); setStep('save'); }}>{c.withoutPhoto}</button>
              {fromArchive && !useSister && ship?.credit && (
                <small>{c.source}: {ship.credit.url ? <a href={ship.credit.url} target="_blank" rel="noreferrer">{ship.credit.text}</a> : ship.credit.text}</small>
              )}
            </div>
          </div>
          {otherWays}
        </>
      )}
      {step === 'twin' && pixels && url && (
        <>
          <LineOnPhoto url={url} alt={ship?.name ?? ''} pixels={pixels} line={line} onChange={setLine} copy={copy.line} />
          <p>{c.lineHint}</p>
          {sisterControls}
          {!ship?.kind && <KindChoice copy={c} kind={kind} onKind={setKind} />}
          <div className="fl-row">
            <button type="button" className="fl-act" data-testid="fleet-add-build" disabled={busy || !ship?.kind || !sisterReady} onClick={() => void build()}>{busy ? c.buildingNow : c.build}</button>
            {picker(c.otherPhoto, false)}
          </div>
          {otherWays}
        </>
      )}
      {step === 'save' && (
        <>
          <p>{fails ? c.fails : model ? c.ready : c.readyPlain}</p>
          {model && useSister && sisterClean && (
            <p><span className="fl-sister-tag" data-testid="fleet-save-sister-tag">{`kardeş gemi: ${sisterClean}`}</span></p>
          )}
          <div className="fl-row">
            <button type="button" className="fl-act" data-testid="fleet-add-save" disabled={busy} onClick={() => void save()}>{busy ? c.saving : c.save}</button>
            {pixels && <button type="button" className="fl-word" onClick={() => setStep('twin')}>{c.lineAgain}</button>}
          </div>
        </>
      )}
      {note && <p role="alert" className="fl-note" data-testid="fleet-add-note">{note}</p>}
      <div className="fl-row fl-steps">
        {STEPS.map((s) => (
          <button
            key={s}
            type="button"
            className="fl-word"
            aria-current={s === step ? 'step' : undefined}
            disabled={busy || !reached(s)}
            onClick={() => {
              setNote(null);
              setStep(s);
            }}
          >
            {copy.steps[s]}
          </button>
        ))}
        {!empty && <button type="button" className="fl-word" data-testid="fleet-add-cancel" onClick={onCancel}>{copy.steps.cancel}</button>}
      </div>
    </div>
  );
}

function KindChoice({ copy, kind, onKind }: { readonly copy: FleetCopy['add']; readonly kind: ShipKind | null; readonly onKind: (kind: ShipKind) => void }) {
  return (
    <div className="fl-row" role="group" aria-label={copy.kind}>
      <span className="fl-row-name">{copy.kind}</span>
      {KINDS.map((k) => (
        <button key={k} type="button" className="fl-word" data-testid={`fleet-add-kind-${k}`} aria-pressed={kind === k} onClick={() => onKind(k)}>{copy.kinds[k]}</button>
      ))}
    </div>
  );
}
