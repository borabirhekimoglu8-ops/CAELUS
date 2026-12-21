/**
 * Prompt 27 (Part A.3): browser client for `/api/v1/saved-filters` (per-user D1 saved filters).
 * Every response is checked against the shared Zod contract in `src/contracts/savedFiltersApi.ts`.
 */
import type { z } from 'zod';
import {
  CreateSavedFilterResponseSchema,
  DeleteSavedFilterResponseSchema,
  SavedFiltersListResponseSchema,
  type CreateSavedFilterBody,
  type CreateSavedFilterResponse,
  type DeleteSavedFilterResponse,
  type SavedFilterScreen,
  type SavedFiltersListResponse,
} from '../contracts/savedFiltersApi';

export class SavedFiltersApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly body: Record<string, unknown> = {}
  ) {
    super(code);
  }
}

async function requestJson<T>(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  schema: z.ZodType<T>,
  body?: unknown
): Promise<T> {
  const init: RequestInit = {
    method,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
  };
  if (body !== undefined && method !== 'GET') {
    init.body = JSON.stringify(body);
  }
  const res = await fetch(path, init);

  const ct = res.headers.get('Content-Type') ?? '';
  const data = ct.includes('json') ? ((await res.json()) as Record<string, unknown>) : {};
  if (!res.ok) {
    throw new SavedFiltersApiError(
      res.status,
      typeof data.error === 'string' ? data.error : `HTTP_${res.status}`,
      data
    );
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new SavedFiltersApiError(502, 'SAVED_FILTERS_CONTRACT_MISMATCH');
  }
  return parsed.data;
}

export const savedFiltersApi = {
  list(screen?: SavedFilterScreen): Promise<SavedFiltersListResponse> {
    const qs = screen ? `?screen=${encodeURIComponent(screen)}` : '';
    return requestJson('GET', `/api/v1/saved-filters${qs}`, SavedFiltersListResponseSchema);
  },

  create(input: CreateSavedFilterBody): Promise<CreateSavedFilterResponse> {
    return requestJson('POST', '/api/v1/saved-filters', CreateSavedFilterResponseSchema, input);
  },

  remove(id: string): Promise<DeleteSavedFilterResponse> {
    return requestJson(
      'DELETE',
      `/api/v1/saved-filters/${encodeURIComponent(id)}`,
      DeleteSavedFilterResponseSchema
    );
  },
};
