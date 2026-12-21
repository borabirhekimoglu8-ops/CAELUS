/**
 * Prompt 18.2: the request contract of POST /api/v1/core/chat, shared by the Worker
 * (functions/api/v1/core/chat.ts) and the browser client (src/voice/dualBrainAssistant.ts).
 * The client builds its body against this type; the Worker rejects a body that does not match
 * with 400 INVALID_CHAT_REQUEST instead of guessing what was meant.
 */
import { z } from 'zod';

export const CoreChatTurnSchema = z.looseObject({
  role: z.enum(['user', 'assistant']),
  text: z.string().optional(),
  content: z.string().optional(),
});

export const CoreChatRequestSchema = z.looseObject({
  query: z.string().optional(),
  stream: z.boolean().optional(),
  language: z.string().max(16).optional(),
  model: z.string().max(120).optional(),
  contextSummary: z.string().optional(),
  history: z.array(CoreChatTurnSchema).max(64).optional(),
  clientData: z.looseObject({}).optional(),
});

export type CoreChatRequest = z.infer<typeof CoreChatRequestSchema>;
