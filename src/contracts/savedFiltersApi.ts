/**
 * Prompt 27 (Part A.3): shared Zod contract for per-user saved filters in D1 (`saved_filters`).
 * Enforced on both the Worker router (`functions/api/v1/saved-filters/router.ts`) and browser
 * client (`src/data/savedFiltersApi.ts`).
 */
import { z } from 'zod';

export const MAX_SAVED_FILTERS_PER_USER = 20;
export const MAX_SAVED_FILTER_QUERY_BYTES = 4096;
export const SAVED_FILTER_SCREENS = ['fleet', 'straits', 'ports', 'market'] as const;

export type SavedFilterScreen = (typeof SAVED_FILTER_SCREENS)[number];

const FilterIdSchema = z.string().regex(/^[A-Za-z0-9_-]{4,64}$/);
const QueryPrimitiveSchema = z.union([z.string().max(256), z.number().finite(), z.boolean(), z.null()]);
const QueryValueSchema = z.union([QueryPrimitiveSchema, z.array(QueryPrimitiveSchema).max(32)]);

export const SavedFilterScreenSchema = z.enum(SAVED_FILTER_SCREENS);

export function utf8ByteLength(input: string): number {
  return new TextEncoder().encode(input).byteLength;
}

export const SavedFilterQuerySchema = z
  .record(z.string().min(1).max(64), QueryValueSchema)
  .refine((obj) => Object.keys(obj).length <= 32, {
    message: 'SAVED_FILTER_TOO_MANY_KEYS',
  })
  .refine((obj) => utf8ByteLength(JSON.stringify(obj)) <= MAX_SAVED_FILTER_QUERY_BYTES, {
    message: 'SAVED_FILTER_QUERY_TOO_LARGE',
  });

export type SavedFilterQuery = z.infer<typeof SavedFilterQuerySchema>;

export const CreateSavedFilterBodySchema = z.object({
  screen: SavedFilterScreenSchema,
  name: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1).max(80)),
  query: SavedFilterQuerySchema,
});

export type CreateSavedFilterBody = z.infer<typeof CreateSavedFilterBodySchema>;

export const SavedFilterRecordSchema = z.object({
  id: FilterIdSchema,
  user_id: FilterIdSchema,
  screen: SavedFilterScreenSchema,
  name: z.string().min(1).max(80),
  query: SavedFilterQuerySchema,
  created_utc: z.string().min(10),
});

export type SavedFilterRecord = z.infer<typeof SavedFilterRecordSchema>;

export const SavedFiltersListResponseSchema = z.object({
  ok: z.literal(true),
  filters: z.array(SavedFilterRecordSchema),
  limit: z.number().int().positive(),
  totalCount: z.number().int().nonnegative(),
});

export type SavedFiltersListResponse = z.infer<typeof SavedFiltersListResponseSchema>;

export const CreateSavedFilterResponseSchema = z.object({
  ok: z.literal(true),
  filter: SavedFilterRecordSchema,
  limit: z.number().int().positive(),
  totalCount: z.number().int().nonnegative(),
});

export type CreateSavedFilterResponse = z.infer<typeof CreateSavedFilterResponseSchema>;

export const DeleteSavedFilterResponseSchema = z.object({
  ok: z.literal(true),
  deletedId: FilterIdSchema,
  totalCount: z.number().int().nonnegative(),
});

export type DeleteSavedFilterResponse = z.infer<typeof DeleteSavedFilterResponseSchema>;
