import { z } from 'zod';

export const LonLatTupleSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);

export const GlobalPortSchema = z.object({
  unlocode: z.string().regex(/^[A-Z]{2}[A-Z0-9]{3}$/),
  name: z.string().min(1),
  country: z.string().length(2),
  continentLabel: z.string().min(2),
  regionLabel: z.string().min(2),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  maxDepthMeters: z.number().positive().nullable(),
  maxLoaMeters: z.number().positive().nullable(),
  schengenGate: z.boolean(),
  customs24h: z.boolean().nullable(),
  ecaZone: z.boolean().nullable(),
  breakwaterExit: LonLatTupleSchema,
  ownLimits: z.boolean().optional(),
});

export type ValidatedGlobalPort = z.infer<typeof GlobalPortSchema>;
