/**
 * Company ecosystem: roles and the manually entered ship record.
 *
 * Shared by the Cloudflare Worker API (functions/api/v1/company) and the Fleet Studio UI,
 * so the server validates exactly the fields the form shows. Nothing here holds ship data:
 * every value comes from what a company member types (or confirms from an official lookup).
 */

export const COMPANY_ROLES = ['owner', 'admin', 'fleet_manager', 'viewer'] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];

/** Higher rank can do everything a lower rank can. */
export const ROLE_RANK: Record<CompanyRole, number> = {
  viewer: 1,
  fleet_manager: 2,
  admin: 3,
  owner: 4,
};

export function isCompanyRole(v: unknown): v is CompanyRole {
  return typeof v === 'string' && (COMPANY_ROLES as readonly string[]).includes(v);
}

export function roleAtLeast(role: CompanyRole, min: CompanyRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[min];
}

export const SHIP_PHOTO_VIEWS = ['starboard', 'port', 'bow', 'stern', 'aerial', 'bridge', 'other'] as const;
export type ShipPhotoView = (typeof SHIP_PHOTO_VIEWS)[number];

export const SHIP_STATUSES = ['active', 'laid_up', 'under_construction', 'sold'] as const;

export type ShipFieldKind = 'text' | 'int' | 'real' | 'iso2' | 'imo' | 'mmsi' | 'status';

export interface ShipFieldSpec {
  /** column name in D1 and key in the JSON API */
  key: string;
  kind: ShipFieldKind;
  group: 'identity' | 'dimensions' | 'capacity' | 'machinery' | 'commercial';
  unit?: string;
  min?: number;
  max?: number;
  maxLen?: number;
  /** key in GET /api/v1/fleet/imo/:imo/identity that can prefill this field */
  officialKey?: string;
  /** identity value -> field value (e.g. millimetres -> metres) */
  officialScale?: number;
}

export const SHIP_FIELDS: readonly ShipFieldSpec[] = [
  { key: 'imo', kind: 'imo', group: 'identity' },
  { key: 'name', kind: 'text', group: 'identity', maxLen: 80, officialKey: 'name' },
  { key: 'mmsi', kind: 'mmsi', group: 'identity', officialKey: 'mmsi' },
  { key: 'call_sign', kind: 'text', group: 'identity', maxLen: 12, officialKey: 'callSign' },
  { key: 'flag_iso2', kind: 'iso2', group: 'identity', officialKey: 'flagIso2' },
  { key: 'port_of_registry', kind: 'text', group: 'identity', maxLen: 60 },
  { key: 'ship_type', kind: 'text', group: 'identity', maxLen: 60, officialKey: 'shipClass' },
  { key: 'class_society', kind: 'text', group: 'identity', maxLen: 60 },
  { key: 'status', kind: 'status', group: 'identity' },
  { key: 'builder', kind: 'text', group: 'identity', maxLen: 80, officialKey: 'builder' },
  { key: 'yard_number', kind: 'text', group: 'identity', maxLen: 30 },
  { key: 'build_year', kind: 'int', group: 'identity', min: 1850, max: 2100, officialKey: 'buildYear' },
  { key: 'loa_m', kind: 'real', group: 'dimensions', unit: 'm', min: 3, max: 500, officialKey: 'loaMm', officialScale: 0.001 },
  { key: 'lbp_m', kind: 'real', group: 'dimensions', unit: 'm', min: 3, max: 500 },
  { key: 'beam_m', kind: 'real', group: 'dimensions', unit: 'm', min: 1, max: 80, officialKey: 'beamMm', officialScale: 0.001 },
  { key: 'depth_m', kind: 'real', group: 'dimensions', unit: 'm', min: 0.5, max: 60 },
  { key: 'draft_m', kind: 'real', group: 'dimensions', unit: 'm', min: 0.3, max: 30, officialKey: 'draftMm', officialScale: 0.001 },
  { key: 'air_draft_m', kind: 'real', group: 'dimensions', unit: 'm', min: 1, max: 100 },
  { key: 'gross_tonnage', kind: 'int', group: 'capacity', min: 1, max: 300000, officialKey: 'grossTonnage' },
  { key: 'net_tonnage', kind: 'int', group: 'capacity', min: 1, max: 300000 },
  { key: 'deadweight_t', kind: 'int', group: 'capacity', unit: 't', min: 1, max: 600000 },
  { key: 'teu', kind: 'int', group: 'capacity', min: 0, max: 30000 },
  { key: 'passengers', kind: 'int', group: 'capacity', min: 0, max: 10000 },
  { key: 'crew', kind: 'int', group: 'capacity', min: 0, max: 3000 },
  { key: 'cars', kind: 'int', group: 'capacity', min: 0, max: 10000 },
  { key: 'lane_meters', kind: 'int', group: 'capacity', unit: 'm', min: 0, max: 10000 },
  { key: 'main_engine', kind: 'text', group: 'machinery', maxLen: 120 },
  { key: 'engine_power_kw', kind: 'int', group: 'machinery', unit: 'kW', min: 1, max: 150000 },
  { key: 'service_speed_kn', kind: 'real', group: 'machinery', unit: 'kn', min: 0, max: 60 },
  { key: 'max_speed_kn', kind: 'real', group: 'machinery', unit: 'kn', min: 0, max: 70 },
  { key: 'hull_material', kind: 'text', group: 'machinery', maxLen: 40 },
  { key: 'ice_class', kind: 'text', group: 'machinery', maxLen: 20 },
  { key: 'registered_owner', kind: 'text', group: 'commercial', maxLen: 120 },
  { key: 'ship_manager', kind: 'text', group: 'commercial', maxLen: 120 },
  { key: 'pi_club', kind: 'text', group: 'commercial', maxLen: 80 },
  { key: 'notes', kind: 'text', group: 'commercial', maxLen: 2000 },
];

export type FieldSource = 'manual' | 'official';

export type ShipRecord = Record<string, string | number | null> & {
  id: string;
  company_id: string;
  imo: string;
  name: string;
};

/** IMO ship number check digit (7 digits, weights 7..2). */
export function isValidImo(raw: string): boolean {
  if (!/^\d{7}$/.test(raw)) return false;
  let sum = 0;
  for (let i = 0; i < 6; i++) sum += Number(raw[i]) * (7 - i);
  return sum % 10 === Number(raw[6]);
}

export type ShipValidation =
  | { ok: true; values: Record<string, string | number | null> }
  | { ok: false; errors: Record<string, string> };

/**
 * Validate a (partial) ship payload. With `partial` false, imo and name are required.
 * Empty strings become null, so a member can clear a field.
 */
export function validateShipInput(input: Record<string, unknown>, partial: boolean): ShipValidation {
  const values: Record<string, string | number | null> = {};
  const errors: Record<string, string> = {};
  for (const f of SHIP_FIELDS) {
    if (!(f.key in input)) continue;
    const raw = input[f.key];
    if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) {
      values[f.key] = null;
      continue;
    }
    const s = String(raw).trim();
    switch (f.kind) {
      case 'imo': {
        const d = s.replace(/^IMO\s*/i, '');
        if (!isValidImo(d)) errors[f.key] = 'INVALID_IMO';
        else values[f.key] = d;
        break;
      }
      case 'mmsi':
        if (!/^\d{9}$/.test(s)) errors[f.key] = 'INVALID_MMSI';
        else values[f.key] = s;
        break;
      case 'iso2':
        if (!/^[A-Za-z]{2}$/.test(s)) errors[f.key] = 'INVALID_COUNTRY_CODE';
        else values[f.key] = s.toUpperCase();
        break;
      case 'status':
        if (!(SHIP_STATUSES as readonly string[]).includes(s)) errors[f.key] = 'INVALID_STATUS';
        else values[f.key] = s;
        break;
      case 'int':
      case 'real': {
        const n = Number(s.replace(',', '.'));
        if (!Number.isFinite(n)) {
          errors[f.key] = 'NOT_A_NUMBER';
          break;
        }
        const v = f.kind === 'int' ? Math.round(n) : Math.round(n * 100) / 100;
        if ((f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)) {
          errors[f.key] = 'OUT_OF_RANGE';
          break;
        }
        values[f.key] = v;
        break;
      }
      default:
        if (f.maxLen && s.length > f.maxLen) errors[f.key] = 'TOO_LONG';
        else values[f.key] = s;
    }
  }
  if (!partial) {
    if (!values.imo && !errors.imo) errors.imo = 'REQUIRED';
    if (!values.name && !errors.name) errors.name = 'REQUIRED';
  } else {
    if ('imo' in values && values.imo === null) errors.imo = 'REQUIRED';
    if ('name' in values && values.name === null) errors.name = 'REQUIRED';
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values };
}

export const COMPANY_FIELDS = [
  { key: 'legal_name', maxLen: 160 },
  { key: 'short_code', maxLen: 12 },
  { key: 'country_iso2', maxLen: 2 },
  { key: 'city', maxLen: 80 },
  { key: 'address', maxLen: 300 },
  { key: 'home_port_unlocode', maxLen: 5 },
  { key: 'imo_company_number', maxLen: 7 },
  { key: 'tax_number', maxLen: 40 },
  { key: 'website', maxLen: 200 },
  { key: 'email', maxLen: 160 },
  { key: 'phone', maxLen: 40 },
  { key: 'brand_color', maxLen: 7 },
  { key: 'accent_color', maxLen: 7 },
] as const;

export type CompanyValidation =
  | { ok: true; values: Record<string, string | null> }
  | { ok: false; errors: Record<string, string> };

export function validateCompanyInput(input: Record<string, unknown>, partial: boolean): CompanyValidation {
  const values: Record<string, string | null> = {};
  const errors: Record<string, string> = {};
  for (const f of COMPANY_FIELDS) {
    if (!(f.key in input)) continue;
    const raw = input[f.key];
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      values[f.key] = null;
      continue;
    }
    const s = String(raw).trim();
    if (s.length > f.maxLen) {
      errors[f.key] = 'TOO_LONG';
      continue;
    }
    if (f.key === 'country_iso2' && !/^[A-Za-z]{2}$/.test(s)) errors[f.key] = 'INVALID_COUNTRY_CODE';
    else if (f.key === 'home_port_unlocode' && !/^[A-Za-z]{2}[A-Za-z0-9]{3}$/.test(s)) errors[f.key] = 'INVALID_UNLOCODE';
    else if (f.key === 'imo_company_number' && !/^\d{7}$/.test(s)) errors[f.key] = 'INVALID_IMO_COMPANY_NUMBER';
    else if ((f.key === 'brand_color' || f.key === 'accent_color') && !/^#[0-9a-fA-F]{6}$/.test(s)) errors[f.key] = 'INVALID_COLOR';
    else if (f.key === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) errors[f.key] = 'INVALID_EMAIL';
    else if (f.key === 'website' && !/^https?:\/\/\S+$/i.test(s)) errors[f.key] = 'INVALID_URL';
    else
      values[f.key] =
        f.key === 'country_iso2' || f.key === 'home_port_unlocode' || f.key === 'short_code' || f.key.endsWith('color')
          ? s.toUpperCase()
          : s;
  }
  if (!partial && !values.legal_name && !errors.legal_name) errors.legal_name = 'REQUIRED';
  if (partial && 'legal_name' in values && values.legal_name === null) errors.legal_name = 'REQUIRED';
  if (values.legal_name && values.legal_name.length < 2) errors.legal_name = 'TOO_SHORT';
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values };
}
