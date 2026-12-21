/**
 * Prompt 27 (Part B.5 / 24.7): contract for the public fleet showcase, shared by the Worker
 * (functions/api/v1/company/_public_showcase.ts) and the browser (src/data/companyApi.ts).
 */
import { z } from 'zod';
import { PUBLIC_SHIP_FIELDS, SHOWCASE_SLUG_RE } from '../domain/company/publicShowcase';

export const ShowcaseSlugSchema = z.string().regex(SHOWCASE_SLUG_RE).refine((s) => !s.includes('--'));

export const PublicPageSettingsSchema = z.object({
  enabled: z.boolean(),
  slug: ShowcaseSlugSchema.nullable(),
  ship_fields: z.array(z.enum(PUBLIC_SHIP_FIELDS as [string, ...string[]])).max(PUBLIC_SHIP_FIELDS.length),
  updated_at: z.string().nullable(),
});
export type PublicPageSettings = z.infer<typeof PublicPageSettingsSchema>;

export const SavePublicPageBodySchema = z.object({
  enabled: z.boolean(),
  slug: ShowcaseSlugSchema,
  ship_fields: z.array(z.enum(PUBLIC_SHIP_FIELDS as [string, ...string[]])).max(PUBLIC_SHIP_FIELDS.length),
});
export type SavePublicPageBody = z.infer<typeof SavePublicPageBodySchema>;

export const PublicPageSettingsReplySchema = z.object({ ok: z.literal(true), page: PublicPageSettingsSchema });

export const PublicShowcaseReplySchema = z.object({
  ok: z.literal(true),
  showcase: z.object({
    companyName: z.string().min(1),
    ships: z.array(
      z.object({
        imo: z.string().regex(/^\d{7}$/),
        fields: z.record(z.string(), z.union([z.string(), z.number()])),
      })
    ),
    figures: z.object({
      shipCount: z.number().int().nonnegative(),
      totalGrossTonnage: z.number().nullable(),
      grossTonnageKnownFor: z.number().int().nonnegative(),
      averageAgeYears: z.number().nullable(),
      ageKnownFor: z.number().int().nonnegative(),
      flags: z.array(z.object({ iso2: z.string(), count: z.number().int().positive() })),
      shipTypes: z.array(z.object({ name: z.string(), count: z.number().int().positive() })),
    }),
    lastUpdatedUtc: z.string().min(10),
  }),
});
export type PublicShowcaseReply = z.infer<typeof PublicShowcaseReplySchema>;
