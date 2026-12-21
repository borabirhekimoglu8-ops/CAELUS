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
