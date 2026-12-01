import { z } from 'zod';
import { LonLatTupleSchema } from './port';

export const OwnShipKinematicSchema = z.object({
  position: LonLatTupleSchema,
  cogDeg: z.number().min(0).max(360),
  sogKnots: z.number().min(0).max(65),
  loaMeters: z.number().positive(),
});

export const AisTargetSchema = z.object({
  mmsi: z.string().min(7).max(12),
  imo: z.string().optional(),
  name: z.string().min(1),
  position: LonLatTupleSchema,
  cogDeg: z.number().min(0).max(360),
  sogKnots: z.number().min(0).max(65),
  loaMeters: z.number().positive(),
  vesselTypeTr: z.string().min(1),
});

export const ColregsAssessmentSchema = z.object({
  rangeNm: z.number().nonnegative(),
  relativeBearingDeg: z.number().min(0).max(360),
  cpaNm: z.number().nonnegative(),
  tcpaMinutes: z.number(),
  riskLevel: z.enum(['critical', 'warning', 'safe']),
  situation: z.enum([
    'head_on',
    'crossing_starboard',
    'crossing_port',
    'overtaking',
    'overtaken',
    'safe_pass',
  ]),
  responsibility: z.enum(['give_way', 'stand_on', 'monitor']),
  ruleCitationTr: z.string(),
  maneuverAdviceTr: z.string(),
  recommendedTurnHeadingDeg: z.number().min(0).max(360),
});

export type ValidatedColregsAssessment = z.infer<typeof ColregsAssessmentSchema>;
