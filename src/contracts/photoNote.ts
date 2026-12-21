/**
 * Prompt 27 (Part A.8): damage or rust note on a ship photo.
 * The model's draft (`PhotoNoteDraftReplySchema`) is never stored; only the text a member
 * confirms (`SavePhotoNoteBodySchema`) is.
 */
import { z } from 'zod';

export const PHOTO_NOTE_KINDS = ['damage', 'rust', 'damage_and_rust', 'none'] as const;
export type PhotoNoteKind = (typeof PHOTO_NOTE_KINDS)[number];
export const MAX_PHOTO_NOTE_CHARS = 1000;
export const PHOTO_NOTE_LOCALES = ['tr', 'en', 'el', 'fr'] as const;

export const PhotoNoteKindSchema = z.enum(PHOTO_NOTE_KINDS);

/** The browser sends a downscaled copy of the stored photo (data URL), so the request stays small. */
export const MAX_PHOTO_NOTE_IMAGE_DATA_URL = 1_500_000;

export const PhotoNoteDraftBodySchema = z.object({
  locale: z.enum(PHOTO_NOTE_LOCALES).default('en'),
  image: z
    .string()
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)
    .max(MAX_PHOTO_NOTE_IMAGE_DATA_URL),
});

export const PhotoNoteDraftSchema = z.object({
  kind: PhotoNoteKindSchema,
  note: z.string().min(1).max(MAX_PHOTO_NOTE_CHARS),
});
export type PhotoNoteDraft = z.infer<typeof PhotoNoteDraftSchema>;

export const PhotoNoteDraftReplySchema = z.object({
  ok: z.literal(true),
  draft: PhotoNoteDraftSchema,
  model: z.string(),
  stored: z.literal(false),
});
export type PhotoNoteDraftReply = z.infer<typeof PhotoNoteDraftReplySchema>;

export const SavePhotoNoteBodySchema = z.object({
  kind: PhotoNoteKindSchema,
  note: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1).max(MAX_PHOTO_NOTE_CHARS)),
  /** The model name when the member started from a draft; null when they wrote it themselves. */
  drafted_by_model: z.string().max(120).nullable().default(null),
});
export type SavePhotoNoteBody = z.infer<typeof SavePhotoNoteBodySchema>;

export const PhotoNoteRecordSchema = z.object({
  photo_id: z.string(),
  kind: PhotoNoteKindSchema,
  note: z.string(),
  drafted_by_model: z.string().nullable(),
  confirmed_by: z.string(),
  confirmed_by_name: z.string().nullable().optional(),
  confirmed_at: z.string(),
});
export type PhotoNoteRecord = z.infer<typeof PhotoNoteRecordSchema>;

export const PhotoNoteReplySchema = z.object({
  ok: z.literal(true),
  note: PhotoNoteRecordSchema.nullable(),
});
export type PhotoNoteReply = z.infer<typeof PhotoNoteReplySchema>;
