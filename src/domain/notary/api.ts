/** Contract of /api/v1/notary/*, shared by the Worker and the browser. */
import { z } from 'zod';
import { NotaryRecordSchema } from './schema';

/** Largest sealed file or request the server takes. */
export const NOTARY_MAX_BYTES = 256 * 1024;

export const NotaryPublicKeySchema = z.object({
  key_id: z.string(),
  public_key_hex: z.string().regex(/^[0-9a-f]{64}$/),
  valid_from_utc: z.string(),
  valid_until_utc: z.string().nullable(),
  compromised: z.boolean(),
});

/** GET /api/v1/notary/keys (no account needed) */
export const NotaryKeysReplySchema = z.object({
  ok: z.literal(true),
  /** False while no signing key is set up: records can be prepared but not sealed. */
  sealing_available: z.boolean(),
  keys: z.array(NotaryPublicKeySchema),
  /** Public half of a signing key that is set up but not in `keys` yet; nothing is sealed with it. */
  unpublished_key: NotaryPublicKeySchema.pick({ key_id: true, public_key_hex: true }).nullable(),
});
export type NotaryKeysReply = z.infer<typeof NotaryKeysReplySchema>;

/** POST /api/v1/notary/companies/:cid/seals (fleet_manager and above) */
export const SealRequestSchema = z.strictObject({
  record: NotaryRecordSchema,
  /** Hash of the record the person saw and confirmed. The server refuses to seal anything else. */
  confirmed_sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type SealRequest = z.infer<typeof SealRequestSchema>;

export const NotarySealSummarySchema = z.object({
  id: z.string(),
  record_sha256: z.string(),
  key_id: z.string(),
  vessel_name: z.string(),
  vessel_imo: z.string().nullable(),
  port_name: z.string(),
  port_unlocode: z.string().nullable(),
  corrects_sha256: z.string().nullable(),
  sealed_at_utc: z.string(),
  sealed_by_name: z.string().nullable(),
});
export type NotarySealSummary = z.infer<typeof NotarySealSummarySchema>;

/** GET /api/v1/notary/companies/:cid/seals (any member), newest 100 */
export const NotarySealsReplySchema = z.object({ ok: z.literal(true), seals: z.array(NotarySealSummarySchema) });
export type NotarySealsReply = z.infer<typeof NotarySealsReplySchema>;

/** Reply to the POST. `created` is false when this exact record was sealed before; the first seal stands. */
export const SealReplySchema = z.object({ ok: z.literal(true), created: z.boolean(), seal: NotarySealSummarySchema });
export type SealReply = z.infer<typeof SealReplySchema>;

// GET /api/v1/notary/companies/:cid/seals/:id answers with the sealed file itself, byte for byte.
