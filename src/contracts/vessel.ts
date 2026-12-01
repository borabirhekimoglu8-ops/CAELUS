import { z } from 'zod';

export function isValidImoCheckDigit(imo: string): boolean {
  const clean = imo.replace(/^IMO\s*/i, '').trim();
  if (!/^\d{7}$/.test(clean)) return false;
  const d = clean.split('').map(Number);
  const sum = d[0] * 7 + d[1] * 6 + d[2] * 5 + d[3] * 4 + d[4] * 3 + d[5] * 2;
  return sum % 10 === d[6];
}

export const ClassificationSocietyCodeSchema = z.enum([
  'TURK_LOYDU',
  'DNV',
  'BUREAU_VERITAS',
  'LLOYDS_REGISTER',
  'RINA',
  'ABS',
  'CLASS_NK',
]);

export const VesselHullCategorySchema = z.enum([
  'catamaran_hsc',
  'monohull_ropax',
  'container_ulcv',
  'lng_carrier',
  'product_tanker',
  'bulk_carrier',
]);

export const VesselSpecSchema = z.object({
  imo: z.string().refine(isValidImoCheckDigit, {
    message: 'Geçersiz IMO kontrol basamağı (IMO Karar A.600(15)).',
  }),
  mmsi: z.string().regex(/^\d{9}$/),
  name: z.string().min(2),
  operator: z.string().min(1),
  flag: z.string().min(2).max(3),
  vesselClassLabel: z.string().min(2),
  hullType: VesselHullCategorySchema,
  yearBuilt: z.number().int().min(1950).max(2035),
  builder: z.string().min(1),
  loaMeters: z.number().positive().max(460),
  beamMeters: z.number().positive().max(75),
  draftMeters: z.number().positive().max(30),
  airDraftMeters: z.number().positive().max(95),
  grossTonnage: z.number().positive(),
  serviceSpeedKnots: z.number().positive().max(60),
  maxSpeedKnots: z.number().positive().max(65),
  paxCapacity: z.number().int().min(0),
  carCapacity: z.number().int().min(0),
  teuCapacity: z.number().int().min(0).optional(),
  bowThrusterKw: z.number().min(0).optional(),
  lateralWindAreaM2: z.number().positive().optional(),
  propulsionSummary: z.string().min(2),
  mainEngineKw: z.number().positive(),
  fuelBurnKgPerHourAtService: z.number().nonnegative(),
  classificationSociety: ClassificationSocietyCodeSchema,
  photoUrl: z.string().min(1),
  photoAttribution: z.string().min(1),
});

export type ValidatedVesselSpec = z.infer<typeof VesselSpecSchema>;
