/**
 * `POST /api/v1/port-entry/decide` — Cloudflare Worker Port-Entry Situation Pre-Check Endpoint.
 *
 * The Cloudflare Worker NEVER imports or executes `z3-solver` (which is ~41 MB raw WASM).
 * Instead, it enriches any omitted public facts from live official sources (Wikidata/Digitraffic
 * ship particulars, UN/LOCODE port metadata, ECA boundary, Open-Meteo marine weather at port),
 * never guessing unknown fields, runs the deterministic TS pre-check, and returns either:
 *  - `status: 'UNKNOWN_INPUT'` (`needs_solver: false`) with exact `missing_facts`, or
 *  - `status: 'NEEDS_SOLVER'` (`needs_solver: true`) with `normalized_input` + `precheck` so the
 *    client runs the real Z3 solver (native Rust `caelus_daemon` or lazy-loaded Browser Z3 WASM).
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { onRequestGet as requirementsGet } from './requirements';
import { onRequestGet as seaStateGet } from '../sea-state';
import {
  evaluatePortEntryPrecheck,
  type EnteredCertificateFact,
  type PortEntrySituationInput,
} from '../../../../src/domain/portEntry/portEntryPrecheck';
import { getPortEntryRuleCatalog } from '../../../../src/domain/portEntry/ruleCatalog';
import type { PortEntryDecideReply } from '../../../../src/contracts/portEntry';

function finiteNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function cleanStr(v: unknown, max = 80): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
}

function parseCertificates(raw: unknown): EnteredCertificateFact[] | null {
  if (!Array.isArray(raw)) return null;
  const out: EnteredCertificateFact[] = [];
  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const kind = cleanStr(rec.kind, 40);
    if (!kind) continue;
    out.push({
      kind,
      present: rec.present !== false,
      expires_on: cleanStr(rec.expires_on ?? rec.expiresOn, 16),
    });
  }
  return out;
}

async function fetchPublicContext(
  context: PagesContext,
  imo: string | null,
  unlocode: string | null
): Promise<{
  loaM: number | null;
  gt: number | null;
  flagIso2: string | null;
  shipType: string | null;
  vesselName: string | null;
  portName: string | null;
  portCountry: string | null;
  inEca: boolean | null;
  hsM: number | null;
  windKn: number | null;
  sources: Array<{ label: string; url: string }>;
}> {
  const out = {
    loaM: null as number | null,
    gt: null as number | null,
    flagIso2: null as string | null,
    shipType: null as string | null,
    vesselName: null as string | null,
    portName: null as string | null,
    portCountry: null as string | null,
    inEca: null as boolean | null,
    hsM: null as number | null,
    windKn: null as number | null,
    sources: [] as Array<{ label: string; url: string }>,
  };

  if (!imo || !/^\d{7}$/.test(imo) || !unlocode || !/^[A-Z]{2}[A-Z0-9]{3}$/.test(unlocode)) {
    return out;
  }

  const origin = new URL(context.request.url).origin;
  try {
    const reqUrl = `${origin}/api/v1/port-entry/requirements?imo=${encodeURIComponent(imo)}&unlocode=${encodeURIComponent(unlocode)}`;
    const reqResp = await requirementsGet({
      ...context,
      request: new Request(reqUrl, { method: 'GET' }),
      params: {},
    });
    if (reqResp.ok) {
      const body = (await reqResp.json()) as {
        vessel?: {
          name?: { value?: string | null };
          lengthMeters?: { value?: number | null };
          grossTonnage?: { value?: number | null };
          flagIso2?: { value?: string | null };
          category?: { value?: string | null };
          sources?: Array<{ id: string; url: string }>;
        };
        port?: {
          name?: string | null;
          countryIso2?: string | null;
          lat?: number | null;
          lon?: number | null;
        };
        eca?: { inside?: boolean | null };
      };
      out.vesselName = body.vessel?.name?.value ?? null;
      out.loaM = body.vessel?.lengthMeters?.value ?? null;
      out.gt = body.vessel?.grossTonnage?.value ?? null;
      out.flagIso2 = body.vessel?.flagIso2?.value ?? null;
      out.shipType =
        body.vessel?.category?.value && body.vessel.category.value !== 'unknown'
          ? body.vessel.category.value
          : null;
      out.portName = body.port?.name ?? null;
      out.portCountry = body.port?.countryIso2 ?? null;
      out.inEca = typeof body.eca?.inside === 'boolean' ? body.eca.inside : null;
      for (const s of body.vessel?.sources ?? []) {
        out.sources.push({ label: s.id, url: s.url });
      }

      if (typeof body.port?.lat === 'number' && typeof body.port?.lon === 'number') {
        try {
          const seaUrl = `${origin}/api/v1/sea-state?lat=${body.port.lat}&lon=${body.port.lon}`;
          const seaResp = await seaStateGet({
            ...context,
            request: new Request(seaUrl, { method: 'GET' }),
            params: {},
          });
          if (seaResp.ok) {
            const sea = (await seaResp.json()) as {
              current?: {
                waveHeightM?: number | null;
                windKn?: number | null;
              } | null;
              waveHeightM?: number | null;
              windSpeedKn?: number | null;
              sourceUrl?: string;
            };
            const hsVal = sea.current?.waveHeightM ?? sea.waveHeightM ?? null;
            const windVal = sea.current?.windKn ?? sea.windSpeedKn ?? null;
            if (typeof hsVal === 'number' && Number.isFinite(hsVal)) {
              out.hsM = hsVal;
            }
            if (typeof windVal === 'number' && Number.isFinite(windVal)) {
              out.windKn = windVal;
            }
            out.sources.push({
              label: 'Open-Meteo Marine & Forecast',
              url: sea.sourceUrl ?? 'https://open-meteo.com',
            });
          }
        } catch {
          // Leave forecast fields null (unknown) rather than guessing
        }
      }
    }
  } catch {
    // Public enrichment failed — explicit caller inputs still evaluated honestly
  }
  return out;
}

export async function onRequestGet(): Promise<Response> {
  const catalog = getPortEntryRuleCatalog();
  return jsonResponse({
    ok: true,
    schema_version: catalog.schemaVersion,
    updated_utc: catalog.updatedUtc,
    solver_mode: 'client_or_daemon_z3',
    rules: catalog.rules,
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  let raw: Record<string, unknown>;
  try {
    raw = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON_PAYLOAD' }, 400);
  }

  const vRaw = (raw.vessel && typeof raw.vessel === 'object' ? raw.vessel : {}) as Record<string, unknown>;
  const pRaw = (raw.port && typeof raw.port === 'object' ? raw.port : {}) as Record<string, unknown>;
  const fRaw = (
    raw.forecast_at_eta && typeof raw.forecast_at_eta === 'object' ? raw.forecast_at_eta : {}
  ) as Record<string, unknown>;

  const imo = cleanStr(vRaw.imo ?? raw.imo, 16)?.replace(/\D/g, '') || null;
  const unlocode = cleanStr(pRaw.unlocode ?? raw.unlocode, 10)?.toUpperCase() || null;

  const enrich = raw.skip_enrichment === true
    ? null
    : await fetchPublicContext(context, imo, unlocode);

  const normalizedInput: PortEntrySituationInput = {
    vessel: {
      imo,
      name: cleanStr(vRaw.name, 80) ?? enrich?.vesselName ?? null,
      loa_m: finiteNum(vRaw.loa_m) ?? enrich?.loaM ?? null,
      beam_m: finiteNum(vRaw.beam_m),
      draft_m: finiteNum(vRaw.draft_m),
      ship_type: cleanStr(vRaw.ship_type, 40) ?? enrich?.shipType ?? null,
      gross_tonnage: finiteNum(vRaw.gross_tonnage) ?? enrich?.gt ?? null,
      flag_iso2: cleanStr(vRaw.flag_iso2, 4)?.toUpperCase() ?? enrich?.flagIso2 ?? null,
      block_coeff: finiteNum(vRaw.block_coeff),
      approach_speed_kn: finiteNum(vRaw.approach_speed_kn),
      fuel_sulphur_pct: finiteNum(vRaw.fuel_sulphur_pct),
      certificates: parseCertificates(vRaw.certificates),
    },
    port: {
      unlocode,
      name: cleanStr(pRaw.name, 80) ?? enrich?.portName ?? null,
      country_iso2:
        cleanStr(pRaw.country_iso2, 4)?.toUpperCase() ??
        enrich?.portCountry ??
        (unlocode && unlocode.length >= 2 ? unlocode.slice(0, 2) : null),
      in_eca:
        typeof pRaw.in_eca === 'boolean'
          ? pRaw.in_eca
          : enrich?.inEca ?? null,
      berth_max_loa_m: finiteNum(pRaw.berth_max_loa_m),
      berth_max_beam_m: finiteNum(pRaw.berth_max_beam_m),
      depth_m: finiteNum(pRaw.depth_m),
      tide_m: finiteNum(pRaw.tide_m),
      required_min_ukc_m: finiteNum(pRaw.required_min_ukc_m),
    },
    eta_date: cleanStr(raw.eta_date, 16),
    eta_epoch_ms: finiteNum(raw.eta_epoch_ms),
    days_in_port: finiteNum(raw.days_in_port),
    forecast_at_eta: {
      hs_m: finiteNum(fRaw.hs_m) ?? enrich?.hsM ?? null,
      wind_kn: finiteNum(fRaw.wind_kn) ?? enrich?.windKn ?? null,
    },
  };

  const precheck = evaluatePortEntryPrecheck(normalizedInput);

  if (precheck.verdict === 'UNKNOWN_INPUT') {
    return jsonResponse({
      ok: true,
      status: 'UNKNOWN_INPUT',
      needs_solver: false,
      solver_ran: false,
      missing_facts: precheck.missingFacts,
      summary_en: precheck.summaryEn,
      summary_tr: precheck.summaryTr,
      normalized_input: normalizedInput,
      input_sha256: precheck.inputSha256,
      sources: enrich?.sources ?? [],
    } satisfies PortEntryDecideReply);
  }

  return jsonResponse({
    ok: true,
    status: 'NEEDS_SOLVER',
    needs_solver: true,
    solver_ran: false,
    solver_hint: 'Run native Rust daemon POST /api/v1/situation/port-entry or lazy Browser Z3 WASM solver.',
    precheck: {
      candidate_verdict: precheck.verdict,
      violated_rule_ids: precheck.violatedRuleIds,
      reasons: precheck.reasons,
      summary_en: precheck.summaryEn,
      summary_tr: precheck.summaryTr,
      assumptions: precheck.assumptions,
    },
    normalized_input: normalizedInput,
    input_sha256: precheck.inputSha256,
    sources: enrich?.sources ?? [],
  } satisfies PortEntryDecideReply);
}
