import { jsonResponse, type PagesContext } from '../../../_shared';
import { readAisHistoryCoverage } from '../../_ais_history';
import type { AisHistoryCoverageReply } from '../../../../../src/contracts/aisHistory';

/**
 * Prompt 26.1: `GET /api/v1/ais/history/coverage`
 * Reports how many days, track points, and ships CAELUS has recorded per free AIS source.
 */
export async function onRequestGet(context: PagesContext): Promise<Response> {
  const payload = (await readAisHistoryCoverage(context.env?.DB, context.env?.CAELUS_FLAGS)) satisfies AisHistoryCoverageReply;
  return jsonResponse(payload, 200, { 'Cache-Control': 'no-store' });
}
