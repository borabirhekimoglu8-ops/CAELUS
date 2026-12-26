/**
 * Browser client for the company ecosystem API (functions/api/v1/company/router.ts).
 * Session is an HttpOnly cookie, so requests only need same-origin credentials.
 */
import type { z } from 'zod';
import {
  PhotoNoteDraftReplySchema,
  PhotoNoteReplySchema,
  type PhotoNoteDraftReply,
  type PhotoNoteKind,
  type PhotoNoteReply,
} from '../contracts/photoNote';
import {
  ActivityReplySchema,
  ShipMessagesReplySchema,
  ShipTasksReplySchema,
  type ActivityReply,
  type ShipMessagesReply,
  type ShipTasksReply,
} from '../contracts/shipCollab';
import type { CompanyRole, FieldSource, ShipPhotoView } from '../domain/company/shipFields';
import {
  CompetitorOverlapReplySchema,
  MembersResponseSchema,
  SessionResponseSchema,
  ShipsResponseSchema,
  type CompetitorOverlapItem,
  type CompetitorOverlapReply,
  type ShipTypeGroup,
} from '../contracts/companyApi';
import {
  PublicPageSettingsReplySchema,
  PublicShowcaseReplySchema,
  type PublicPageSettings,
  type PublicShowcaseReply,
  type SavePublicPageBody,
} from '../contracts/publicShowcase';
import { FleetDraftsReplySchema, PortCallsReplySchema, type FleetDraftCandidate, type FleetDraftsReply, type PortCallsReply } from '../contracts/fleetDrafts';

export type { CompetitorOverlapItem, CompetitorOverlapReply, ShipTypeGroup };

export interface ApiUser {
  id: string;
  email: string;
  display_name: string;
}

export interface MyCompany {
  id: string;
  legal_name: string;
  short_code: string | null;
  brand_color: string | null;
  home_port_unlocode: string | null;
  role: CompanyRole;
  ship_count: number;
}

export interface CompanyDetail {
  id: string;
  legal_name: string;
  short_code: string | null;
  country_iso2: string | null;
  city: string | null;
  address: string | null;
  home_port_unlocode: string | null;
  imo_company_number: string | null;
  tax_number: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  brand_color: string | null;
  accent_color: string | null;
  has_logo: boolean;
  created_at: string;
  updated_at: string;
}

export interface CompanyMember {
  user_id: string;
  email: string;
  display_name: string;
  role: CompanyRole;
  created_at: string;
  /** Ships this member looks after (prompt 22.7). */
  ships?: { id: string; name: string; imo: string }[];
}

export interface CompanyInvite {
  id: string;
  code?: string;
  role: CompanyRole;
  note: string | null;
  expires_at: string;
}

export type ApiShip = Record<string, string | number | null> & {
  id: string;
  company_id: string;
  imo: string;
  name: string;
  photo_count?: number;
  primary_photo_id?: string | null;
  field_sources: Record<string, FieldSource>;
};

export interface ApiShipPhoto {
  id: string;
  view: ShipPhotoView;
  caption: string | null;
  content_type: string;
  bytes: number;
  sha256: string;
  is_primary: number;
  created_at: string;
}

export class CompanyApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public body: Record<string, unknown>
  ) {
    super(code);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isBlob = typeof Blob !== 'undefined' && body instanceof Blob;
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : isBlob ? { 'Content-Type': (body as Blob).type || 'application/octet-stream' } : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : isBlob ? (body as Blob) : JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok || data.ok === false) throw new CompanyApiError(res.status, String(data.error ?? `HTTP_${res.status}`), data);
  return data as T;
}

/**
 * Prompt 18.2: checks a response against the shared contract (src/contracts/companyApi.ts). A reply
 * that does not match is an error, never shown as if it were valid data.
 */
async function checked<T>(schema: z.ZodType, p: Promise<T>): Promise<T> {
  const data = await p;
  const r = schema.safeParse(data);
  if (!r.success) throw new CompanyApiError(0, 'CONTRACT_MISMATCH', { issues: r.error.issues.slice(0, 5) });
  return data;
}

const c = (cid: string) => `/api/v1/companies/${encodeURIComponent(cid)}`;

export const companyApi = {
  me: () => checked(SessionResponseSchema, call<{ user: ApiUser | null; companies: MyCompany[] }>('GET', '/api/v1/auth/me')),
  register: (email: string, password: string, display_name: string) =>
    call<{ user: ApiUser; companies: MyCompany[] }>('POST', '/api/v1/auth/register', { email, password, display_name }),
  login: (email: string, password: string) =>
    call<{ user: ApiUser; companies: MyCompany[] }>('POST', '/api/v1/auth/login', { email, password }),
  logout: () => call<{ ok: true }>('POST', '/api/v1/auth/logout', {}),

  createCompany: (fields: Record<string, string>) =>
    call<{ company: CompanyDetail; role: CompanyRole }>('POST', '/api/v1/companies', fields),
  getCompany: (cid: string) => call<{ company: CompanyDetail; role: CompanyRole }>('GET', c(cid)),
  updateCompany: (cid: string, fields: Record<string, string | null>) =>
    call<{ company: CompanyDetail }>('PATCH', c(cid), fields),
  uploadLogo: (cid: string, file: Blob) => call<{ company: CompanyDetail }>('PUT', `${c(cid)}/logo`, file),
  logoUrl: (cid: string, version: string) => `${c(cid)}/logo?v=${encodeURIComponent(version)}`,

  members: (cid: string) => checked(MembersResponseSchema, call<{ members: CompanyMember[] }>('GET', `${c(cid)}/members`)),
  setRole: (cid: string, uid: string, role: CompanyRole) =>
    checked(MembersResponseSchema, call<{ members: CompanyMember[] }>('PATCH', `${c(cid)}/members/${encodeURIComponent(uid)}`, { role })),
  removeMember: (cid: string, uid: string) => call<{ ok: true }>('DELETE', `${c(cid)}/members/${encodeURIComponent(uid)}`),
  setMemberShips: (cid: string, uid: string, shipIds: string[]) =>
    checked(MembersResponseSchema, call<{ members: CompanyMember[] }>('PUT', `${c(cid)}/members/${encodeURIComponent(uid)}/ships`, { ship_ids: shipIds })),
  invites: (cid: string) => call<{ invites: CompanyInvite[] }>('GET', `${c(cid)}/invites`),
  createInvite: (cid: string, role: CompanyRole, note: string) =>
    call<{ invite: CompanyInvite }>('POST', `${c(cid)}/invites`, { role, note }),
  revokeInvite: (cid: string, id: string) => call<{ invites: CompanyInvite[] }>('DELETE', `${c(cid)}/invites/${id}`),
  acceptInvite: (code: string) => call<{ company: CompanyDetail; role: CompanyRole }>('POST', '/api/v1/invites/accept', { code }),

  ships: (cid: string) => checked(ShipsResponseSchema, call<{ ships: ApiShip[] }>('GET', `${c(cid)}/ships`)),
  competitorOverlap: (cid: string, locale?: string) =>
    checked(
      CompetitorOverlapReplySchema,
      call<CompetitorOverlapReply>(
        'GET',
        `${c(cid)}/competitors/overlap${locale ? `?locale=${encodeURIComponent(locale)}` : ''}`
      )
    ),
  ship: (cid: string, sid: string) => call<{ ship: ApiShip; photos: ApiShipPhoto[] }>('GET', `${c(cid)}/ships/${sid}`),
  createShip: (cid: string, fields: Record<string, unknown>) => call<{ ship: ApiShip }>('POST', `${c(cid)}/ships`, fields),
  updateShip: (cid: string, sid: string, fields: Record<string, unknown>) =>
    call<{ ship: ApiShip }>('PATCH', `${c(cid)}/ships/${sid}`, fields),
  deleteShip: (cid: string, sid: string) => call<{ ok: true }>('DELETE', `${c(cid)}/ships/${sid}`),
  uploadPhoto: (cid: string, sid: string, file: Blob, view: ShipPhotoView, caption = '') =>
    call<{ photos: ApiShipPhoto[]; photo_id: string }>(
      'POST',
      `${c(cid)}/ships/${sid}/photos?view=${view}${caption ? `&caption=${encodeURIComponent(caption)}` : ''}`,
      file
    ),
  updatePhoto: (cid: string, sid: string, pid: string, fields: { view?: ShipPhotoView; caption?: string; is_primary?: boolean }) =>
    call<{ photos: ApiShipPhoto[] }>('PATCH', `${c(cid)}/ships/${sid}/photos/${pid}`, fields),
  deletePhoto: (cid: string, sid: string, pid: string) =>
    call<{ photos: ApiShipPhoto[] }>('DELETE', `${c(cid)}/ships/${sid}/photos/${pid}`),
  photoUrl: (cid: string, sid: string, pid: string) => `${c(cid)}/ships/${sid}/photos/${pid}`,
  // Prompt 27 (Part A.8): damage or rust note on a photo. The draft is never stored.
  photoNote: (cid: string, sid: string, pid: string) =>
    checked(PhotoNoteReplySchema, call<PhotoNoteReply>('GET', `${c(cid)}/ships/${sid}/photos/${pid}/note`)),
  draftPhotoNote: (cid: string, sid: string, pid: string, image: string, locale: string) =>
    checked(PhotoNoteDraftReplySchema, call<PhotoNoteDraftReply>('POST', `${c(cid)}/ships/${sid}/photos/${pid}/note-draft`, { image, locale })),
  savePhotoNote: (cid: string, sid: string, pid: string, body: { kind: PhotoNoteKind; note: string; drafted_by_model: string | null }) =>
    checked(PhotoNoteReplySchema, call<PhotoNoteReply>('PUT', `${c(cid)}/ships/${sid}/photos/${pid}/note`, body)),
  // Prompt 27 (Part A.9): ship chat, tasks and the members' activity feed.
  shipMessages: (cid: string, sid: string) =>
    checked(ShipMessagesReplySchema, call<ShipMessagesReply>('GET', `${c(cid)}/ships/${sid}/messages`)),
  postShipMessage: (cid: string, sid: string, body: string) =>
    checked(ShipMessagesReplySchema, call<ShipMessagesReply>('POST', `${c(cid)}/ships/${sid}/messages`, { body })),
  deleteShipMessage: (cid: string, sid: string, mid: string) =>
    checked(ShipMessagesReplySchema, call<ShipMessagesReply>('DELETE', `${c(cid)}/ships/${sid}/messages/${mid}`)),
  shipTasks: (cid: string, sid: string) => checked(ShipTasksReplySchema, call<ShipTasksReply>('GET', `${c(cid)}/ships/${sid}/tasks`)),
  createShipTask: (cid: string, sid: string, body: { title: string; assignee_id: string | null; due_date: string | null }) =>
    checked(ShipTasksReplySchema, call<ShipTasksReply>('POST', `${c(cid)}/ships/${sid}/tasks`, body)),
  patchShipTask: (cid: string, sid: string, tid: string, body: Record<string, unknown>) =>
    checked(ShipTasksReplySchema, call<ShipTasksReply>('PATCH', `${c(cid)}/ships/${sid}/tasks/${tid}`, body)),
  activity: (cid: string, sid?: string) =>
    checked(ActivityReplySchema, call<ActivityReply>('GET', `${c(cid)}/activity${sid ? `?ship=${encodeURIComponent(sid)}` : ''}`)),
  async photoBlob(cid: string, sid: string, pid: string): Promise<Blob | null> {
    const res = await fetch(`${c(cid)}/ships/${sid}/photos/${pid}`, { credentials: 'same-origin' });
    return res.ok ? res.blob() : null;
  },

  // Prompt 27 (Part B.5 / 24.7): public verified fleet showcase.
  publicPage: (cid: string) => checked(PublicPageSettingsReplySchema, call<{ page: PublicPageSettings }>('GET', `${c(cid)}/public-page`)),
  savePublicPage: (cid: string, body: SavePublicPageBody) =>
    checked(PublicPageSettingsReplySchema, call<{ page: PublicPageSettings }>('PUT', `${c(cid)}/public-page`, body)),
  // Prompt 27 (Part B.2 / 24.2): drafts the app prepared, waiting for a member's decision.
  fleetDrafts: (cid: string) => checked(FleetDraftsReplySchema, call<FleetDraftsReply>('GET', `${c(cid)}/drafts`)),
  /** Recorded AIS port calls of the company's own ships. */
  portCalls: (cid: string) => checked(PortCallsReplySchema, call<PortCallsReply>('GET', `${c(cid)}/port-calls`)),
  submitFleetDrafts: (cid: string, drafts: FleetDraftCandidate[]) =>
    checked(FleetDraftsReplySchema, call<FleetDraftsReply>('POST', `${c(cid)}/drafts`, { drafts })),
  decideFleetDraft: (cid: string, did: string, decision: 'approve' | 'dismiss', taskTitle?: string) =>
    checked(
      FleetDraftsReplySchema,
      call<FleetDraftsReply>('POST', `${c(cid)}/drafts/${encodeURIComponent(did)}/${decision}`, taskTitle ? { task_title: taskTitle } : {})
    ),
  publicShowcase: (slug: string) =>
    checked(PublicShowcaseReplySchema, call<PublicShowcaseReply>('GET', `/api/v1/public/fleet/${encodeURIComponent(slug)}`)),
};
