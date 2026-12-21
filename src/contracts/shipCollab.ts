/**
 * Prompt 27 (Part A.9): per-ship chat, tasks and the activity feed for company members.
 * Shared by the Worker (functions/api/v1/company/router.ts) and the browser client.
 */
import { z } from 'zod';

export const MAX_SHIP_MESSAGE_CHARS = 2000;
export const MAX_SHIP_TASK_TITLE_CHARS = 200;
export const SHIP_MESSAGES_PAGE = 50;
export const SHIP_TASK_STATUSES = ['open', 'done'] as const;
export type ShipTaskStatus = (typeof SHIP_TASK_STATUSES)[number];

const trimmed = (max: number) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1).max(max));

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Id = z.string().regex(/^[A-Za-z0-9_-]{4,64}$/);

export const PostShipMessageBodySchema = z.object({ body: trimmed(MAX_SHIP_MESSAGE_CHARS) });

export const ShipMessageSchema = z.object({
  id: z.string(),
  author_id: z.string(),
  author_name: z.string().nullable(),
  body: z.string(),
  created_at: z.string(),
});
export type ShipMessage = z.infer<typeof ShipMessageSchema>;

export const ShipMessagesReplySchema = z.object({ ok: z.literal(true), messages: z.array(ShipMessageSchema) });
export type ShipMessagesReply = z.infer<typeof ShipMessagesReplySchema>;

export const CreateShipTaskBodySchema = z.object({
  title: trimmed(MAX_SHIP_TASK_TITLE_CHARS),
  assignee_id: Id.nullable().default(null),
  due_date: DateOnly.nullable().default(null),
});

export const PatchShipTaskBodySchema = z
  .object({
    title: trimmed(MAX_SHIP_TASK_TITLE_CHARS).optional(),
    assignee_id: Id.nullable().optional(),
    due_date: DateOnly.nullable().optional(),
    status: z.enum(SHIP_TASK_STATUSES).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: 'EMPTY_PATCH' });

export const ShipTaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  assignee_id: z.string().nullable(),
  assignee_name: z.string().nullable(),
  due_date: z.string().nullable(),
  status: z.enum(SHIP_TASK_STATUSES),
  created_by: z.string(),
  created_by_name: z.string().nullable(),
  created_at: z.string(),
  done_at: z.string().nullable(),
});
export type ShipTask = z.infer<typeof ShipTaskSchema>;

export const ShipTasksReplySchema = z.object({ ok: z.literal(true), tasks: z.array(ShipTaskSchema) });
export type ShipTasksReply = z.infer<typeof ShipTasksReplySchema>;

/** Audit actions members may see in the feed. Invites, roles and logos stay in the admin audit log. */
export const FEED_ACTIONS = [
  'ship.create',
  'ship.update',
  'photo.upload',
  'photo.update',
  'photo.delete',
  'photo.note',
  'message.post',
  'message.delete',
  'task.create',
  'task.update',
  'task.done',
  'task.reopen',
  'task.delete',
] as const;

export const ActivityEntrySchema = z.object({
  action: z.string(),
  target: z.string().nullable(),
  at: z.string(),
  display_name: z.string().nullable(),
});
export type ActivityEntry = z.infer<typeof ActivityEntrySchema>;

export const ActivityReplySchema = z.object({ ok: z.literal(true), entries: z.array(ActivityEntrySchema) });
export type ActivityReply = z.infer<typeof ActivityReplySchema>;
