import type { PagesContext } from '../../_shared';
import { guardStraitHistoryRequest, queryStraitHistory } from '../_strait_history_store';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const blocked = await guardStraitHistoryRequest(context);
  if (blocked) return blocked;
  return queryStraitHistory(context);
}
