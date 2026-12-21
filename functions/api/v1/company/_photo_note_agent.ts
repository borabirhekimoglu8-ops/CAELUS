/**
 * Prompt 27 (Part A.8): draft a damage or rust note from one ship photo with Gemma 4 on Workers AI
 * (`@cf/google/gemma-4-26b-a4b-it`; its Workers AI model card lists vision input). The answer is a
 * draft for a member to confirm or rewrite; nothing here is stored.
 */
import type { CloudflareAiBinding } from '../../_shared';
import { MAX_PHOTO_NOTE_CHARS, PhotoNoteDraftSchema, type PhotoNoteDraft } from '../../../../src/contracts/photoNote';

export const PHOTO_NOTE_MODEL = '@cf/google/gemma-4-26b-a4b-it';

const LANGUAGE: Record<string, string> = { tr: 'Turkish', en: 'English', el: 'Greek', fr: 'French' };

export function photoNotePrompt(locale: string): string {
  return [
    'You look at one photo of a ship and describe only visible hull or deck damage and rust, as JSON.',
    'Fields:',
    '"kind": one of "damage", "rust", "damage_and_rust", "none".',
    `"note": at most three short sentences in ${LANGUAGE[locale] ?? 'English'}: where on the ship, what you see, how large it looks.`,
    'Say only what is visible. If the photo is unclear, say so in the note and use "none". Do not guess causes, costs or class rules.',
    'Answer with the JSON object only.',
  ].join('\n');
}

/** Pulls `{kind, note}` out of whatever the model returned. Null when there is no usable answer. */
export function parsePhotoNoteAnswer(raw: unknown): PhotoNoteDraft | null {
  const fromText = (text: string): unknown => {
    const m = /\{[\s\S]*\}/.exec(text);
    if (!m) return null;
    try {
      return JSON.parse(m[0]) as unknown;
    } catch {
      return null;
    }
  };
  let obj: unknown = null;
  if (typeof raw === 'string') obj = fromText(raw);
  else if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    const choices = r.choices as Array<{ message?: { content?: unknown } }> | undefined;
    const inner = r.response ?? r.result ?? choices?.[0]?.message?.content ?? r;
    obj = typeof inner === 'string' ? fromText(inner) : inner;
  }
  if (!obj || typeof obj !== 'object') return null;
  const o = obj as Record<string, unknown>;
  const kind = String(o.kind ?? '').toLowerCase().replace(/[\s-]+/g, '_');
  const note = typeof o.note === 'string' ? o.note.trim().slice(0, MAX_PHOTO_NOTE_CHARS) : '';
  const parsed = PhotoNoteDraftSchema.safeParse({ kind, note });
  return parsed.success ? parsed.data : null;
}

export async function runPhotoNoteAgent(ai: CloudflareAiBinding, imageDataUrl: string, locale: string): Promise<PhotoNoteDraft | null> {
  const raw = await ai.run(PHOTO_NOTE_MODEL, {
    messages: [
      { role: 'system', content: photoNotePrompt(locale) },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Describe visible damage and rust on this ship photo.' },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ],
      },
    ],
    max_tokens: 300,
    temperature: 0,
  });
  return parsePhotoNoteAnswer(raw);
}
