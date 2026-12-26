import { z } from 'zod';
import { GlobalPortSchema, LonLatTupleSchema } from './port';

export const BathymetrySampleSchema = z.object({
  distanceNmFromOrigin: z.number().nonnegative(),
  progressRatio: z.number().min(0).max(1),
  coord: LonLatTupleSchema,
  seabedDepthMeters: z.number().positive(),
  dynamicDraftWithSquatMeters: z.number().positive(),
  netUkcMeters: z.number(),
  shoalingRisk: z.enum(['safe', 'caution', 'critical']),
  estimated: z.boolean().optional(),
});

export const TurningBasinSpecSchema = z.object({
  portUnlocode: z.string().min(5),
  centerCoord: LonLatTupleSchema,
  diameterMeters: z.number().positive(),
  radiusMeters: z.number().positive(),
  polygonRing: z.array(LonLatTupleSchema).min(4),
  windDriftVector: z.object({
    fromCoord: LonLatTupleSchema,
    toCoord: LonLatTupleSchema,
    driftSpeedKnots: z.number().nonnegative(),
    driftHeadingDeg: z.number().min(0).max(360),
  }),
});

export const SeaRouteResultSchema = z.object({
  origin: GlobalPortSchema,
  destination: GlobalPortSchema,
  viaPoints: z.array(LonLatTupleSchema),
  pathCoords: z.array(LonLatTupleSchema).min(2),
  timestamps: z.array(z.number().nonnegative()).min(2),
  totalDistanceNm: z.number().nonnegative(),
  estimatedHours: z.number().nonnegative(),
  minChannelDepthMeters: z.number().positive().nullable(),
  chokepointsTransited: z.array(z.string()),
  bathymetryProfile: z.array(BathymetrySampleSchema),
  originTurningBasin: TurningBasinSpecSchema,
  destinationTurningBasin: TurningBasinSpecSchema,
  routingEngine: z.enum(['eurostat-marnet', 'marnet-coastal-hybrid']),
  crossesLand: z.literal(false),
});

export type ValidatedSeaRouteResult = z.infer<typeof SeaRouteResultSchema>;
