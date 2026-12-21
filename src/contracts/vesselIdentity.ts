/**
 * Prompt 18.2: the reply contract of GET /api/v1/fleet/imo/:imo/identity, shared by the Worker
 * and the ship form (FleetRegistry.tsx), which copies these fields into a ship by each field's
 * `officialKey` (src/domain/company/shipFields.ts). A field renamed on one side and not the other
 * now fails the type check and the test, instead of leaving the form silently empty.
 */
import { z } from 'zod';

const n = z.number().nullable();
const s = z.string().nullable();

export const VesselIdentityReplySchema = z.object({
  ok: z.literal(true),
  imo: z.number().int(),
  found: z.boolean(),
  name: s,
  mmsi: z.union([z.number(), z.string()]).nullable(),
  callSign: s,
  flagIso2: s,
  flagName: s,
  builder: s,
  buildYear: n,
  grossTonnage: n,
  shipClass: s,
  loaMm: n,
  beamMm: n,
  draftMm: n,
  sources: z.array(z.object({ id: z.string(), url: z.string() })),
  fetchedAtUtc: z.string(),
});

export type VesselIdentityReply = z.infer<typeof VesselIdentityReplySchema>;
