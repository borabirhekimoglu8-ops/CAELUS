import { z } from 'zod';
import { isValidImoCheckDigit } from './vessel';

export const MAX_GLB_BYTES_LIMIT = 3 * 1024 * 1024; // 3 MB kesin tavan

export const GlbSourceEngineSchema = z.enum([
  'trellis2',
  'hunyuan3d2',
  'triposr',
  'local_upload',
]);

export const GlbCalibrationSpecSchema = z.object({
  imo: z.string().refine(isValidImoCheckDigit, {
    message: 'Geçersiz IMO numarası.',
  }),
  targetLoaMeters: z.number().positive().max(460),
  targetDraftMeters: z.number().positive().max(30),
  forwardAxis: z.enum(['+Z', '+X']).default('+Z'),
  waterlineY: z.literal(0).default(0),
  maxBytes: z.number().int().positive().max(MAX_GLB_BYTES_LIMIT).default(MAX_GLB_BYTES_LIMIT),
});

export const GlbCalibrationReportSchema = z.object({
  imo: z.string(),
  measuredLoaMeters: z.number().positive(),
  measuredBeamMeters: z.number().positive(),
  measuredHeightMeters: z.number().positive(),
  keelMinY: z.number(),
  waterlinePivotY: z.literal(0),
  forwardAxis: z.enum(['+Z', '+X']),
  byteLength: z.number().int().positive().max(MAX_GLB_BYTES_LIMIT),
  withinThreeMbBudget: z.literal(true),
  compressionFlags: z.tuple([
    z.literal('-cc'),
    z.literal('-tw'),
    z.literal('-si'),
    z.literal('0.35'),
  ]),
  sourceEngine: GlbSourceEngineSchema,
});

export type GlbSourceEngine = z.infer<typeof GlbSourceEngineSchema>;
export type GlbCalibrationSpec = z.infer<typeof GlbCalibrationSpecSchema>;
export type GlbCalibrationReport = z.infer<typeof GlbCalibrationReportSchema>;
