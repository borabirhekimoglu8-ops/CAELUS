// src/contracts/worldData.ts : shared by the world screen (prompt 31) and the data jobs (prompt 32).
import { z } from 'zod';

/** Every world reply carries this. `unknown` is a real state and is never the same as zero. */
export const WorldSourceSchema = z.object({
  id: z.string(),
  label: z.string(),
  url: z.string().url(),
  licence: z.string(),
  observed_utc: z.string().nullable(), // when the source says the data was observed or valid
  fetched_utc: z.string().nullable(),  // when CAELUS last fetched it successfully
  stale: z.boolean(),
  status: z.enum(['ok', 'stale', 'unknown']),
  reason: z.string().nullable(),       // short machine code, e.g. 'RATE_LIMITED', 'UPSTREAM_DOWN'
});

export const WorldShipSchema = z.object({
  mmsi: z.string(),
  imo: z.string().nullable(),
  name: z.string().nullable(),
  lat: z.number(),
  lon: z.number(),
  sog_kn: z.number().nullable(),
  cog_deg: z.number().nullable(),
  heading_deg: z.number().nullable(),
  nav_status: z.number().nullable(),
  ship_type: z.number().nullable(),
  length_m: z.number().nullable(),
  beam_m: z.number().nullable(),
  draught_m: z.number().nullable(),
  destination: z.string().nullable(),
  reported_utc: z.string(),
  freshness: z.enum(['live', 'stale']),
  source_id: z.string(),
});

/** One fixed 10° x 10° cell: `cell` is "<south>_<west>", e.g. "40_20" or "-10_100". */
export const WorldCellSchema = z.object({
  cell: z.string(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]), // west, south, east, north
  // seen = ships reported; no_reports = source answered with none (no traffic OR no receiver);
  // not_asked = over the cell or call budget; error = source failed.
  status: z.enum(['seen', 'no_reports', 'not_asked', 'error']),
  ship_count: z.number().int().nullable(), // null unless status is seen or no_reports
  truncated: z.boolean(),
});

/** GET /api/v1/world/ships?bbox=west,south,east,north */
export const WorldShipsReplySchema = z.object({
  ok: z.boolean(),
  ships: z.array(WorldShipSchema),
  cells: z.array(WorldCellSchema),
  sources: z.array(WorldSourceSchema),
  fetched_at_utc: z.string(),
});
export type WorldShipsReply = z.infer<typeof WorldShipsReplySchema>;
export type WorldShip = z.infer<typeof WorldShipSchema>;
export type WorldCell = z.infer<typeof WorldCellSchema>;
export type WorldSource = z.infer<typeof WorldSourceSchema>;
