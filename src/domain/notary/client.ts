/**
 * Browser client for `/api/v1/notary/*`.
 *
 * Notice: `NotaryVerifyPage` never uploads any file here; it uses `fetchPublishedNotaryKeys` (an
 * accountless GET with zero file data, falling back to bundled `NOTARY_PUBLISHED_KEYS` offline)
 * and runs `checkSealedFile` 100% locally in the browser.
 */
import {
  NotaryKeysReplySchema,
  NotarySealsReplySchema,
  SealReplySchema,
  type NotaryKeysReply,
  type NotarySealSummary,
  type SealReply,
  type SealRequest,
} from './api';
import { NOTARY_PUBLISHED_KEYS } from './publishedKeys';
import type { NotaryPublicKey } from './seal';

export class NotaryApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code);
  }
}

export interface LoadedKeys {
  readonly keys: readonly NotaryPublicKey[];
  readonly sealingAvailable: boolean;
  readonly source: 'live' | 'bundled';
}

export async function fetchPublishedNotaryKeys(fetchFn: typeof fetch = fetch): Promise<LoadedKeys> {
  try {
    const res = await fetchFn('/api/v1/notary/keys', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return { keys: NOTARY_PUBLISHED_KEYS, sealingAvailable: false, source: 'bundled' };
    }
    const parsed = NotaryKeysReplySchema.safeParse(await res.json());
    if (!parsed.success) {
      return { keys: NOTARY_PUBLISHED_KEYS, sealingAvailable: false, source: 'bundled' };
    }
    const mergedMap = new Map<string, NotaryPublicKey>();
    for (const k of NOTARY_PUBLISHED_KEYS) mergedMap.set(k.key_id, k);
    for (const k of parsed.data.keys) mergedMap.set(k.key_id, k);
    return {
      keys: [...mergedMap.values()],
      sealingAvailable: parsed.data.sealing_available,
      source: 'live',
    };
  } catch {
    return { keys: NOTARY_PUBLISHED_KEYS, sealingAvailable: false, source: 'bundled' };
  }
}

export async function listCompanyNotarySeals(companyId: string, fetchFn: typeof fetch = fetch): Promise<NotarySealSummary[]> {
  const res = await fetchFn(`/api/v1/notary/companies/${encodeURIComponent(companyId)}/seals`, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new NotaryApiError(res.status, String(body.error ?? `HTTP_${res.status}`));
  const parsed = NotarySealsReplySchema.safeParse(body);
  if (!parsed.success) throw new NotaryApiError(0, 'CONTRACT_MISMATCH');
  return parsed.data.seals;
}

export async function sealCompanyNotaryRecord(
  companyId: string,
  request: SealRequest,
  fetchFn: typeof fetch = fetch,
): Promise<SealReply> {
  const res = await fetchFn(`/api/v1/notary/companies/${encodeURIComponent(companyId)}/seals`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(request),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new NotaryApiError(res.status, String(body.error ?? `HTTP_${res.status}`));
  const parsed = SealReplySchema.safeParse(body);
  if (!parsed.success) throw new NotaryApiError(0, 'CONTRACT_MISMATCH');
  return parsed.data;
}

export async function fetchCompanySealedBytes(
  companyId: string,
  sealId: string,
  fetchFn: typeof fetch = fetch,
): Promise<Uint8Array> {
  const res = await fetchFn(
    `/api/v1/notary/companies/${encodeURIComponent(companyId)}/seals/${encodeURIComponent(sealId)}`,
    {
      method: 'GET',
      credentials: 'same-origin',
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new NotaryApiError(res.status, String(body.error ?? `HTTP_${res.status}`));
  }
  return new Uint8Array(await res.arrayBuffer());
}

export type { NotaryKeysReply };
