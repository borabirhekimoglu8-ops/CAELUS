/**
 * Prompt 26.1: shared Zod contract for the CAELUS AIS history endpoints.
 * Used by both the Cloudflare Worker handlers (`satisfies`) and browser clients (`safeParse`
 * throwing `CONTRACT_MISMATCH` on mismatch).
 */
import { z } from 'zod';

export const AIS_HISTORY_SOURCES = ['openwaters', 'digitraffic', 'caelus-network'] as const;
export type AisHistorySourceId = (typeof AIS_HISTORY_SOURCES)[number];

export const AisHistorySourceIdSchema = z.enum(AIS_HISTORY_SOURCES);

export const AisHistorySourceCoverageSchema = z.object({
  source: AisHistorySourceIdSchema,
  firstDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.number().int().nonnegative(),
  points: z.number().int().nonnegative(),
  ships: z.number().int().nonnegative(),
});

export const AisHistoryCoverageReplySchema = z.object({
  sources: z.array(AisHistorySourceCoverageSchema),
});

export type AisHistorySourceCoverage = z.infer<typeof AisHistorySourceCoverageSchema>;
export type AisHistoryCoverageReply = z.infer<typeof AisHistoryCoverageReplySchema>;

export const AisTrackPointSchema = z.object({
  bucketUtc: z.string().min(1),
  observedUtc: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  sogKn: z.number().nullable(),
  cogDeg: z.number().nullable(),
  navStatus: z.number().int().nullable(),
  source: AisHistorySourceIdSchema,
});

export const AisVesselTrackReplySchema = z.object({
  ok: z.literal(true),
  mmsi: z.string().regex(/^\d{9}$/),
  requestedHours: z.number().int().min(1).max(192),
  firstObservedUtc: z.string().nullable(),
  coverageHours: z.number().min(0),
  points: z.array(AisTrackPointSchema),
});

export type AisTrackPoint = z.infer<typeof AisTrackPointSchema>;
export type AisVesselTrackReply = z.infer<typeof AisVesselTrackReplySchema>;

export const AIS_REPLAY_WINDOW_MINUTES = 10 as const;
export const AIS_REPLAY_MAX_SHIPS = 2000 as const;
export const AIS_REPLAY_MAX_PAST_DAYS = 7 as const;

export const AisReplayShipSchema = z.object({
  mmsi: z.string().regex(/^\d{9}$/),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  sogKn: z.number().nullable(),
  cogDeg: z.number().nullable(),
  navStatus: z.number().int().nullable(),
  source: AisHistorySourceIdSchema,
  bucketUtc: z.string().min(1),
  observedUtc: z.string().min(1),
});

export const AisReplayCoverageMetaSchema = z.object({
  firstRecordedUtc: z.string().nullable(),
  firstDay: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  recordedDays: z.number().int().nonnegative(),
});

export const AisReplayReplySchema = z.object({
  ok: z.literal(true),
  atUtc: z.string().min(1),
  windowMinutes: z.literal(AIS_REPLAY_WINDOW_MINUTES),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  maxShips: z.literal(AIS_REPLAY_MAX_SHIPS),
  truncated: z.boolean(),
  coverage: AisReplayCoverageMetaSchema,
  weatherHistoryAvailable: z.literal(false),
  ships: z.array(AisReplayShipSchema).max(AIS_REPLAY_MAX_SHIPS),
});

export type AisReplayShip = z.infer<typeof AisReplayShipSchema>;
export type AisReplayCoverageMeta = z.infer<typeof AisReplayCoverageMetaSchema>;
export type AisReplayReply = z.infer<typeof AisReplayReplySchema>;

export class AisHistoryContractError extends Error {
  readonly code = 'CONTRACT_MISMATCH';
  readonly issues: ReadonlyArray<z.core.$ZodIssue>;

  constructor(issues: ReadonlyArray<z.core.$ZodIssue>) {
    super('CONTRACT_MISMATCH');
    this.name = 'AisHistoryContractError';
    this.issues = issues.slice(0, 5);
  }
}

export async function fetchAisHistoryCoverage(
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<AisHistoryCoverageReply> {
  const res = await fetchImpl('/api/v1/ais/history/coverage', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) {
    throw new Error(`AIS_HISTORY_COVERAGE_HTTP_${res.status}`);
  }
  const raw: unknown = await res.json();
  const parsed = AisHistoryCoverageReplySchema.safeParse(raw);
  if (!parsed.success) {
    throw new AisHistoryContractError(parsed.error.issues);
  }
  return parsed.data;
}

export async function fetchAisVesselTrack(
  mmsi: string,
  hours = 24,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<AisVesselTrackReply> {
  const cleanMmsi = mmsi.trim();
  const safeHours = Math.max(1, Math.min(192, Math.round(hours)));
  const res = await fetchImpl(
    `/api/v1/ais/track/${encodeURIComponent(cleanMmsi)}?hours=${safeHours}`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    }
  );
  if (!res.ok) {
    throw new Error(`AIS_VESSEL_TRACK_HTTP_${res.status}`);
  }
  const raw: unknown = await res.json();
  const parsed = AisVesselTrackReplySchema.safeParse(raw);
  if (!parsed.success) {
    throw new AisHistoryContractError(parsed.error.issues);
  }
  return parsed.data;
}

export async function fetchAisReplay(
  params: { bbox: readonly [number, number, number, number]; atUtc: string },
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal
): Promise<AisReplayReply> {
  const [west, south, east, north] = params.bbox;
  const bboxParam = `${west},${south},${east},${north}`;
  const res = await fetchImpl(
    `/api/v1/ais/replay?bbox=${encodeURIComponent(bboxParam)}&at=${encodeURIComponent(params.atUtc)}`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    }
  );
  if (!res.ok) {
    throw new Error(`AIS_REPLAY_HTTP_${res.status}`);
  }
  const raw: unknown = await res.json();
  const parsed = AisReplayReplySchema.safeParse(raw);
  if (!parsed.success) {
    throw new AisHistoryContractError(parsed.error.issues);
  }
  return parsed.data;
}
