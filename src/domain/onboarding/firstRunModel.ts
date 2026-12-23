/**
 * CAELUS Task 11 PR 4 — Pure First-Run IMO Onboarding, Manual Provenance & Public AIS Preview Model.
 *
 * Strictly zero DOM side effects on pure helpers and strictly zero invented values:
 *  - Every field auto-filled from free keyless registries is tagged `provenance: 'official'` with `sourceId`.
 *  - Every missing field stays `provenance: 'missing'` (empty string) until the user types it by hand.
 *  - Any field entered or edited by hand is tagged `provenance: 'manual'` ("manuel" / "manual").
 *  - Public live AIS preview ships are visible ONLY when `ownFleetCount === 0`.
 */

import type { ImoOnboardPhoto, ImoOnboardResponse } from '../../../functions/api/v1/fleet/imo/[imo]/onboard';
import type { PublicLiveAisShip } from '../../../functions/api/v1/fleet/public-live-preview';
import type { LivePosition } from '../../../functions/api/v1/_sea_state_edge';

export type { ImoOnboardPhoto, ImoOnboardResponse, PublicLiveAisShip };

export type FirstRunFieldKey =
  | 'name'
  | 'flagIso2'
  | 'grossTonnage'
  | 'buildYear'
  | 'loaMeters'
  | 'beamMeters'
  | 'draftMeters';

export const FIRST_RUN_FIELD_ORDER: readonly FirstRunFieldKey[] = [
  'name',
  'flagIso2',
  'grossTonnage',
  'buildYear',
  'loaMeters',
  'beamMeters',
  'draftMeters',
];

export type FieldProvenanceKind = 'official' | 'manual' | 'missing';

export interface FirstRunFieldEntry {
  readonly value: string;
  readonly provenance: FieldProvenanceKind;
  readonly sourceId: string | null;
}

export interface FirstRunDraftState {
  readonly imo: string;
  readonly mmsi: string | null;
  readonly shipType: string | null;
  readonly fields: Record<FirstRunFieldKey, FirstRunFieldEntry>;
  readonly photo: ImoOnboardPhoto | null;
  readonly lastPosition: LivePosition | null;
  readonly sources: ReadonlyArray<{ id: string; url: string }>;
  readonly fetchedAtUtc: string;
}

export interface OnboardedShipMeta {
  readonly imo: string;
  readonly grossTonnage: number | null;
  readonly buildYear: number | null;
  readonly fieldProvenance: Partial<Record<FirstRunFieldKey, FieldProvenanceKind>>;
  readonly fieldSources: Partial<Record<FirstRunFieldKey, string | null>>;
  readonly photo: ImoOnboardPhoto | null;
  readonly lastPosition: LivePosition | null;
  readonly onboardingElapsedMs: number;
  readonly onboardedAtUtc: string;
}

const ONBOARD_META_STORAGE_KEY = 'caelus.onboarded-ship-meta.v1';

function toFieldEntry(
  rawVal: string | number | null | undefined,
  sourceId: string | null | undefined
): FirstRunFieldEntry {
  if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
    return { value: '', provenance: 'missing', sourceId: null };
  }
  return {
    value: String(rawVal).trim(),
    provenance: 'official',
    sourceId: sourceId ?? 'official-registry',
  };
}

/**
 * Builds an editable first-run draft from `/api/v1/fleet/imo/:imo/onboard`.
 * Official values stay tagged `official`; gaps stay `missing` so only gaps ask for manual entry.
 */
export function buildFirstRunDraftFromOnboardResponse(
  resp: ImoOnboardResponse
): FirstRunDraftState {
  const f = resp.fields;
  const s = resp.fieldSources;
  return {
    imo: resp.imo,
    mmsi: f.mmsi,
    shipType: f.shipType,
    fields: {
      name: toFieldEntry(f.name, s.name),
      flagIso2: toFieldEntry(f.flagIso2, s.flagIso2),
      grossTonnage: toFieldEntry(f.grossTonnage, s.grossTonnage),
      buildYear: toFieldEntry(f.buildYear, s.buildYear),
      loaMeters: toFieldEntry(f.loaMeters, s.loaMeters),
      beamMeters: toFieldEntry(f.beamMeters, s.beamMeters),
      draftMeters: toFieldEntry(f.draftMeters, s.draftMeters),
    },
    photo: resp.photo,
    lastPosition: resp.lastPosition,
    sources: resp.sources,
    fetchedAtUtc: resp.fetchedAtUtc,
  };
}

/**
 * Applies a user hand-edit to a single field, tagging it strictly as `provenance: 'manual'`
 * (or `'missing'` if cleared back to empty).
 */
export function applyManualFieldEdit(
  draft: FirstRunDraftState,
  key: FirstRunFieldKey,
  rawValue: string
): FirstRunDraftState {
  const cleaned = key === 'flagIso2' ? rawValue.toUpperCase().slice(0, 2) : rawValue;
  const hasValue = cleaned.trim().length > 0;
  return {
    ...draft,
    fields: {
      ...draft.fields,
      [key]: {
        value: cleaned,
        provenance: hasValue ? 'manual' : 'missing',
        sourceId: hasValue ? 'manual' : null,
      },
    },
  };
}

/** After a repeated lookup, keeps what the user typed by hand for the same ship. */
export function keepManualFields(next: FirstRunDraftState, previous: FirstRunDraftState | null): FirstRunDraftState {
  if (!previous || previous.imo !== next.imo) return next;
  const fields = { ...next.fields };
  for (const key of getDraftManualKeys(previous)) fields[key] = previous.fields[key];
  return { ...next, fields };
}

/**
 * Fields the ship record and its 3D model cannot do without. An empty one is asked for, never filled
 * with a made-up value.
 */
export function getUnusableRequiredKeys(draft: FirstRunDraftState): FirstRunFieldKey[] {
  const value = (key: FirstRunFieldKey) => draft.fields[key].value.trim();
  const required: FirstRunFieldKey[] = [];
  if (!/^[A-Za-z]{2}$/.test(value('flagIso2'))) required.push('flagIso2');
  for (const key of ['loaMeters', 'beamMeters', 'draftMeters'] as const) {
    if (parsePositiveNumber(value(key)) === null) required.push(key);
  }
  return required;
}

export function getDraftMissingKeys(draft: FirstRunDraftState): FirstRunFieldKey[] {
  return FIRST_RUN_FIELD_ORDER.filter((k) => draft.fields[k].provenance === 'missing');
}

export function getDraftManualKeys(draft: FirstRunDraftState): FirstRunFieldKey[] {
  return FIRST_RUN_FIELD_ORDER.filter((k) => draft.fields[k].provenance === 'manual');
}

export function parsePositiveNumber(raw: string): number | null {
  const n = Number(raw.replace(/,/g, '.').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Rule 3 of Task 11 PR 4:
 * 3 public live AIS ships are shown ONLY while the user has 0 own ships in their fleet,
 * and disappear immediately as soon as the first own ship is added.
 */
export function shouldShowPublicLivePreview(
  ownFleetCount: number,
  publicShipsCount: number
): boolean {
  return ownFleetCount === 0 && publicShipsCount > 0;
}

export function shouldHideEmptyOperationalPanel(
  newMenuEnabled: boolean,
  hasRealData: boolean
): boolean {
  return newMenuEnabled && !hasRealData;
}

export function persistOnboardedShipMeta(meta: OnboardedShipMeta): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const raw = window.localStorage.getItem(ONBOARD_META_STORAGE_KEY);
    const map: Record<string, OnboardedShipMeta> = raw ? (JSON.parse(raw) as Record<string, OnboardedShipMeta>) : {};
    map[meta.imo] = meta;
    window.localStorage.setItem(ONBOARD_META_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function loadOnboardedShipMeta(imo: string | null | undefined): OnboardedShipMeta | null {
  if (!imo || !/^\d{7}$/.test(imo)) return null;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(ONBOARD_META_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, OnboardedShipMeta>;
    return map[imo] ?? null;
  } catch {
    return null;
  }
}
