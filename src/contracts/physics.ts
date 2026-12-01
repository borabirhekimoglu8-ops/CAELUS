import { z } from 'zod';

export const Seakeeping6DofInputSchema = z.object({
  loaMeters: z.number().positive(),
  beamMeters: z.number().positive(),
  draftMeters: z.number().positive(),
  gmMeters: z.number().positive(),
  shipSpeedKnots: z.number().nonnegative(),
  shipHeadingDeg: z.number().min(0).max(360),
  waveHeightHm0Meters: z.number().min(0).max(20),
  wavePeakPeriodSeconds: z.number().min(2).max(25),
  waveFromDirectionDeg: z.number().min(0).max(360),
  exposureDurationHours: z.number().positive().default(2.0),
});

export const Seakeeping6DofOutputSchema = z.object({
  encounterFrequencyHz: z.number().nonnegative(),
  encounterAngleDeg: z.number().min(0).max(180),
  heaveAmplitudeMeters: z.number().nonnegative(),
  pitchAmplitudeDeg: z.number().nonnegative(),
  rollAmplitudeDeg: z.number().nonnegative(),
  verticalRmsAccelMs2: z.number().nonnegative(),
  msiTwoHourPct: z.number().min(0).max(100),
  comfortBand: z.enum(['comfortable', 'moderate_discomfort', 'severe_seasickness']),
  recommendedHeadingAdjustmentDeg: z.number(),
  recommendedSpeedKnots: z.number().positive(),
  advisoryTr: z.string(),
});

export const BerthingForceInputSchema = z.object({
  loaMeters: z.number().positive(),
  beamMeters: z.number().positive(),
  draftMeters: z.number().positive(),
  freeboardMeters: z.number().positive(),
  lateralWindAreaM2: z.number().positive().optional(),
  windSpeedKnots: z.number().min(0).max(100),
  windRelativeBeamAngleDeg: z.number().min(0).max(180), // 90 = tam bordadan rıhtımdan açığa/rıhtıma
  currentSpeedKnots: z.number().min(0).max(12),
  currentRelativeBeamAngleDeg: z.number().min(0).max(180),
  bowThrusterPowerKw: z.number().nonnegative(),
  sternThrusterPowerKw: z.number().nonnegative().default(0),
  singleTugBollardPullTons: z.number().positive().default(45),
});

export const BerthingForceOutputSchema = z.object({
  windLateralForceKn: z.number().nonnegative(),
  currentLateralForceKn: z.number().nonnegative(),
  totalEnvironmentalDemandKn: z.number().nonnegative(),
  totalEnvironmentalDemandTons: z.number().nonnegative(),
  thrusterAvailableKn: z.number().nonnegative(),
  thrusterAvailableTons: z.number().nonnegative(),
  selfBerthingSufficient: z.boolean(),
  netDeficitTons: z.number().nonnegative(),
  requiredTugCount: z.number().int().min(0),
  recommendedTugBollardPullTonsEach: z.number().nonnegative(),
  advisoryTr: z.string(),
});

export const CrossSectionPlaneSpecSchema = z.object({
  enabled: z.boolean(),
  axis: z.enum(['longitudinal', 'transverse', 'waterline']),
  normalizedOffset: z.number().min(-1).max(1),
});

export type Seakeeping6DofInput = z.infer<typeof Seakeeping6DofInputSchema>;
export type Seakeeping6DofOutput = z.infer<typeof Seakeeping6DofOutputSchema>;
export type BerthingForceInput = z.infer<typeof BerthingForceInputSchema>;
export type BerthingForceOutput = z.infer<typeof BerthingForceOutputSchema>;
export type CrossSectionPlaneSpec = z.infer<typeof CrossSectionPlaneSpecSchema>;
