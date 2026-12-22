/**
 * Prompt 18.2 / 26.5: shared Zod contracts for CAELUS Fleet endpoints (`/api/v1/fleet/*`),
 * complementing `src/contracts/vesselIdentity.ts` (PR #170).
 *
 * Workers validate inputs via `.safeParse(...)` and check replies with `satisfies`;
 * browser clients parse replies via `assertContract(...)` and throw `CONTRACT_MISMATCH`.
 */
import { z } from 'zod';
import { assertContract, ContractMismatchError, Imo7Schema } from './agencies';

export { assertContract, ContractMismatchError };

// ---------------------------------------------------------------------------
// 1. `/api/v1/fleet/ship3d/*`
// ---------------------------------------------------------------------------

export const Ship3dStageSchema = z.enum(['blender', 'pixal3d']);
export const Ship3dStatusSchema = z.enum(['queued', 'running', 'done', 'failed']);
export const Ship3dProvenanceSchema = z.enum(['in-browser', 'blender-base', 'pixal3d']);

export const Ship3dJobSummarySchema = z.object({
  id: z.string().min(1),
  imo: Imo7Schema,
  stage: Ship3dStageSchema,
  status: Ship3dStatusSchema,
  result_key: z.string().nullable(),
  error: z.string().nullable(),
  attempts: z.number().int().nonnegative(),
  created_utc: z.string().min(1),
  updated_utc: z.string().min(1),
});

export const EnqueueShip3dJobBodySchema = z.looseObject({
  imo: z.union([z.string(), z.number()]),
  company_id: z.string().nullable().optional(),
  vessel_name: z.string().max(120).nullable().optional(),
  ship_type: z.string().max(80).nullable().optional(),
  loa_m: z.union([z.number(), z.string()]).nullable().optional(),
  beam_m: z.union([z.number(), z.string()]).nullable().optional(),
  draft_m: z.union([z.number(), z.string()]).nullable().optional(),
  bow_side: z.enum(['auto', 'left', 'right']).optional(),
  photo_view: z.enum(['starboard', 'port']).optional(),
  photo_keys: z.array(z.string()).max(8).optional(),
  photo_base64: z.string().optional(),
  other_photo_base64: z.string().optional(),
  stages: z.array(z.string()).optional(),
});

export const EnqueueShip3dJobReplySchema = z.object({
  ok: z.literal(true),
  idempotent: z.boolean(),
  imo: Imo7Schema,
  photo_hash: z.string().regex(/^[a-f0-9]{64}$/),
  jobs: z.object({
    blender: Ship3dJobSummarySchema.nullable(),
    pixal3d: Ship3dJobSummarySchema.nullable(),
  }),
});

export const Ship3dModelStatusReplySchema = z.object({
  ok: z.literal(true),
  imo: Imo7Schema,
  available: z.boolean(),
  provenance: Ship3dProvenanceSchema,
  stage: Ship3dStageSchema.nullable(),
  job_id: z.string().nullable(),
  created_utc: z.string().nullable(),
  bytes: z.number().int().nonnegative().nullable(),
  glb_url: z.string().nullable(),
  storage_configured: z.boolean().optional(),
  jobs: z.object({
    blender: Ship3dJobSummarySchema.nullable(),
    pixal3d: Ship3dJobSummarySchema.nullable(),
  }),
});

export const RejectShip3dJobBodySchema = z.object({
  reason: z.string().max(500).optional(),
});

export const RejectShip3dJobReplySchema = z.object({
  ok: z.literal(true),
  id: z.string().min(1),
  imo: Imo7Schema,
  stage: Ship3dStageSchema,
  status: z.literal('failed'),
  error: z.string().min(1),
  updated_utc: z.string().min(1),
});

// ---------------------------------------------------------------------------
// 2. `GET /api/v1/fleet/public-live-preview`
// ---------------------------------------------------------------------------

export const PublicLiveAisShipSchema = z.object({
  imo: Imo7Schema,
  mmsi: z.string().min(1),
  name: z.string().min(1),
  shipType: z.number().nullable(),
  lat: z.number(),
  lon: z.number(),
  sogKn: z.number().nullable(),
  headingDeg: z.number().nullable(),
  destination: z.string().nullable(),
  reportedAtUtc: z.string().min(1),
  aisSource: z.string().min(1),
  aisSourceUrl: z.string().min(1),
  photoUrl: z.string().min(1),
  photoArtist: z.string().min(1),
  photoLicense: z.string().min(1),
  photoPageUrl: z.string().nullable(),
});

export const PublicLivePreviewReplySchema = z.object({
  ok: z.literal(true),
  ships: z.array(PublicLiveAisShipSchema),
  offline: z.boolean(),
  source: z.string().min(1),
  fetchedAtUtc: z.string().min(1),
});

// ---------------------------------------------------------------------------
// 3. `GET /api/v1/fleet/imo/:imo/onboard`
// ---------------------------------------------------------------------------

export const ImoOnboardPhotoSchema = z.object({
  url: z.string().min(1),
  artist: z.string().min(1),
  license: z.string().min(1),
  sourceRegistry: z.string().min(1),
  pageUrl: z.string().nullable(),
});

export const ImoOnboardLivePositionSchema = z.object({
  lat: z.number(),
  lon: z.number(),
  sogKn: z.number().nullable(),
  cogDeg: z.number().nullable(),
  headingDeg: z.number().nullable(),
  reportedAtUtc: z.string().nullable(),
  source: z.string(),
  sourceUrl: z.string().nullable(),
});

export const ImoOnboardReplySchema = z.object({
  ok: z.literal(true),
  imo: Imo7Schema,
  found: z.boolean(),
  fields: z.object({
    name: z.string().nullable(),
    flagIso2: z.string().nullable(),
    grossTonnage: z.number().nullable(),
    buildYear: z.number().nullable(),
    loaMeters: z.number().nullable(),
    beamMeters: z.number().nullable(),
    draftMeters: z.number().nullable(),
    mmsi: z.string().nullable(),
    shipType: z.string().nullable(),
  }),
  fieldSources: z.record(z.string(), z.string().nullable()),
  photo: ImoOnboardPhotoSchema.nullable(),
  lastPosition: ImoOnboardLivePositionSchema.nullable(),
  sources: z.array(z.object({ id: z.string(), url: z.string() })),
  unavailableSources: z.array(z.string()).optional(),
  elapsedMs: z.number().nonnegative(),
  fetchedAtUtc: z.string().min(1),
});

// ---------------------------------------------------------------------------
// 4. `GET|POST /api/v1/fleet/vessel-photo-agent`
// ---------------------------------------------------------------------------

export const VesselPhotoAgentInputSchema = z.object({
  imo: z.string().trim().max(24).optional(),
  mmsi: z.string().trim().max(24).optional(),
  name: z.string().trim().max(120).optional(),
  type: z.string().trim().max(80).optional(),
  openverse: z.string().trim().max(16).optional(),
});

export const VesselPhotoAgentVerifiedSchema = z.looseObject({
  proxiedUrl: z.string().min(1),
  evidence: z.array(z.string()),
  directUrl: z.string().optional(),
  pageUrl: z.string().nullable().optional(),
  artist: z.string().nullable().optional(),
  licenseHint: z.string().nullable().optional(),
  sourceRegistry: z.string().optional(),
});

export const VesselPhotoAgentReplySchema = z.looseObject({
  ok: z.literal(true),
  verified: z.array(VesselPhotoAgentVerifiedSchema),
});

export const VesselPhotoAgentWorkerReplySchema = VesselPhotoAgentReplySchema.extend({
  query: z.object({
    imo: z.string().nullable(),
    mmsi: z.string().nullable(),
    name: z.string().nullable(),
    shipType: z.string().nullable(),
  }),
  wikidata: z
    .object({
      entityUrl: z.string(),
      label: z.string().nullable(),
      imo: z.string().nullable(),
      mmsi: z.string().nullable(),
      commonsCategory: z.string().nullable(),
      imageUrls: z.array(z.string()),
    })
    .nullable(),
  rejected: z.array(
    z.object({
      title: z.string(),
      directUrl: z.string(),
      sourceRegistry: z.string(),
      reason: z.string(),
    })
  ),
  steps: z.array(
    z.object({
      step: z.string(),
      status: z.enum(['ok', 'empty', 'skipped', 'error']),
      detail: z.string(),
    })
  ),
  visionChecked: z.boolean(),
  notices: z.array(z.string()),
  generatedAtUtc: z.string().min(1),
});

// ---------------------------------------------------------------------------
// 5. `POST /api/v1/fleet/photo-view`
// ---------------------------------------------------------------------------

export const PhotoViewClassSchema = z.enum(['side', 'bow-quarter', 'stern-quarter', 'bow-on', 'stern-on']);

export const PhotoViewInputSchema = z.object({
  image: z.string().regex(/^data:image\/(jpeg|png|webp);base64,/, 'IMAGE_DATA_URL_REQUIRED'),
});

export const PhotoViewReplySchema = z.object({
  ok: z.literal(true),
  agent: z.string().min(1),
  model: z.string().min(1),
  bowSide: z.enum(['left', 'right']).nullable(),
  view: PhotoViewClassSchema.nullable(),
  yawDeg: z.number().min(-90).max(90).nullable(),
  confidence: z.number().min(0).max(1),
});

export type Ship3dJobSummaryContract = z.infer<typeof Ship3dJobSummarySchema>;
export type EnqueueShip3dJobReply = z.infer<typeof EnqueueShip3dJobReplySchema>;
export type Ship3dModelStatusReply = z.infer<typeof Ship3dModelStatusReplySchema>;
export type RejectShip3dJobReply = z.infer<typeof RejectShip3dJobReplySchema>;
export type PublicLivePreviewReply = z.infer<typeof PublicLivePreviewReplySchema>;
export type ImoOnboardReply = z.infer<typeof ImoOnboardReplySchema>;
export type VesselPhotoAgentReply = z.infer<typeof VesselPhotoAgentReplySchema>;
export type VesselPhotoAgentWorkerReply = z.infer<typeof VesselPhotoAgentWorkerReplySchema>;
export type PhotoViewReply = z.infer<typeof PhotoViewReplySchema>;
