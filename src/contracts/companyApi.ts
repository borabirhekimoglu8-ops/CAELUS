/**
 * Prompt 18.2: one Zod contract for the company API, shared by the server router
 * (functions/api/v1/company/router.ts) and the browser client (src/data/companyApi.ts).
 * The server validates request bodies with it; the client checks responses with it, so a change
 * on one side that the other does not know about fails loudly instead of showing wrong data.
 */
import { z } from 'zod';
import { COMPANY_ROLES } from '../domain/company/shipFields';

const Id = z.string().regex(/^[A-Za-z0-9_-]{4,64}$/);

export const CompanyRoleSchema = z.enum(COMPANY_ROLES);

export const ApiUserSchema = z.looseObject({
  id: Id,
  email: z.string().min(3),
  display_name: z.string(),
});

export const MyCompanySchema = z.looseObject({
  id: Id,
  legal_name: z.string().min(1),
  short_code: z.string().nullable(),
  brand_color: z.string().nullable(),
  home_port_unlocode: z.string().nullable(),
  role: CompanyRoleSchema,
  ship_count: z.number().int().nonnegative(),
});

export const SessionResponseSchema = z.looseObject({
  user: ApiUserSchema.nullable(),
  companies: z.array(MyCompanySchema),
});

/** Prompt 22.7: a ship a member looks after. */
export const MemberShipSchema = z.object({
  id: Id,
  name: z.string().min(1),
  imo: z.string().regex(/^\d{7}$/),
});

export const CompanyMemberSchema = z.looseObject({
  user_id: Id,
  email: z.string().min(3),
  display_name: z.string(),
  role: CompanyRoleSchema,
  created_at: z.string().min(1),
  ships: z.array(MemberShipSchema),
});

export const MembersResponseSchema = z.looseObject({
  members: z.array(CompanyMemberSchema),
});

export const MAX_RESPONSIBLE_SHIPS = 200;

/** Body of PUT /api/v1/companies/:cid/members/:uid/ships. */
export const SetMemberShipsBodySchema = z.object({
  ship_ids: z.array(Id).max(MAX_RESPONSIBLE_SHIPS),
});

export const ApiShipSchema = z.looseObject({
  id: Id,
  company_id: Id,
  imo: z.string().regex(/^\d{7}$/),
  name: z.string().min(1),
  photo_count: z.number().int().nonnegative().optional(),
  field_sources: z.record(z.string(), z.enum(['manual', 'official'])),
});

export const ShipsResponseSchema = z.looseObject({
  ships: z.array(ApiShipSchema),
});

/** Prompt 26.4 (22.2 / 22.K2): competitor overlap across shared port x ship-type x ISO-week cells. */
export const ShipTypeGroupSchema = z.enum([
  'roro',
  'hsc',
  'container',
  'bulk',
  'general_cargo',
  'tanker',
  'service',
  'other',
]);

export const CompetitorOverlapItemSchema = z.object({
  companyId: Id,
  legalName: z.string().min(1),
  shortCode: z.string().nullable(),
  overlapPct: z.number().min(0).max(100),
  matchedCompanyCalls: z.number().int().nonnegative(),
  sharedCells: z.number().int().positive(),
  sharedPorts: z.number().int().positive(),
  sharedWeeks: z.number().int().positive(),
  typeGroups: z.array(ShipTypeGroupSchema).min(1),
  reason: z.string().min(1),
});

export const CompetitorOverlapReplySchema = z.object({
  ok: z.literal(true),
  companyId: Id,
  windowDays: z.number().int().min(0).max(90),
  targetWindowDays: z.literal(90),
  early: z.boolean(),
  totalCompanyCalls: z.number().int().nonnegative(),
  competitors: z.array(CompetitorOverlapItemSchema),
});

export type ShipTypeGroup = z.infer<typeof ShipTypeGroupSchema>;
export type CompetitorOverlapItem = z.infer<typeof CompetitorOverlapItemSchema>;
export type CompetitorOverlapReply = z.infer<typeof CompetitorOverlapReplySchema>;

export type CompanyMemberContract = z.infer<typeof CompanyMemberSchema>;
