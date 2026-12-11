/**
 * CAELUS Core vision agent for ship photos: reads where the camera stood (side-on, bow or stern
 * quarter, roughly how many degrees off the beam) and which way the bow points, using a Cloudflare
 * Workers AI vision model through the account's `AI` binding (no API key). The in-app modelling
 * engine uses the answer as a hint next to what it measures itself; it never replaces a measurement.
 */
import type { CloudflareAiBinding } from '../../_shared';

export const PHOTO_VIEW_AGENT = 'caelus-core-vision';
export const PHOTO_VIEW_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';

export type PhotoViewClass = 'side' | 'bow-quarter' | 'stern-quarter' | 'bow-on' | 'stern-on';

export interface PhotoViewReading {
  /** Which edge of the photo the bow points to. */
  bowSide: 'left' | 'right' | null;
  view: PhotoViewClass | null;
  /** Degrees off the beam: + bow quarter, − stern quarter, 0 side-on. */
  yawDeg: number | null;
  /** 0..1, the model's own confidence, lowered when its answer is inconsistent. */
  confidence: number;
}

export const PHOTO_VIEW_PROMPT = [
  'You look at one photo of a ship and report only the camera geometry, as JSON.',
  'Fields:',
  '"bow_side": "left" or "right" - the edge of the image the ship\'s bow (front, stem) points to.',
  '"view": one of "side" (broadside, the hull side seen almost flat), "bow-quarter" (the bow is nearer the camera than the stern; the bow front and one side are both visible), "stern-quarter" (the stern is nearer the camera; the transom and one side are visible), "bow-on", "stern-on".',
  '"angle_deg": degrees between the camera direction and the ship\'s beam: 0 for a perfect side view, 90 for straight at the bow or stern.',
  '"confidence": 0 to 1.',
  'Answer with the JSON object only.',
].join('\n');

const VIEWS: PhotoViewClass[] = ['side', 'bow-quarter', 'stern-quarter', 'bow-on', 'stern-on'];

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number.parseFloat(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

/** Pulls the reading out of whatever the model returned (an object, or text with a JSON object in it). */
export function parsePhotoViewAnswer(raw: unknown): PhotoViewReading | null {
  let obj: Record<string, unknown> | null = null;
  const fromText = (text: string): Record<string, unknown> | null => {
    const m = /\{[\s\S]*\}/.exec(text);
    if (!m) return null;
    try {
      const v = JSON.parse(m[0]) as unknown;
      return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    const inner = r.response ?? r.result ?? r;
    if (typeof inner === 'string') obj = fromText(inner);
    else if (inner && typeof inner === 'object') obj = inner as Record<string, unknown>;
  } else if (typeof raw === 'string') {
    obj = fromText(raw);
  }
  if (!obj) return null;
  const bowRaw = String(obj.bow_side ?? obj.bowSide ?? '').toLowerCase();
  const bowSide = bowRaw === 'left' || bowRaw === 'right' ? bowRaw : null;
  const viewRaw = String(obj.view ?? '').toLowerCase().replace(/[\s_]+/g, '-') as PhotoViewClass;
  const view = VIEWS.includes(viewRaw) ? viewRaw : null;
  const angle = num(obj.angle_deg ?? obj.angle ?? obj.yaw_deg);
  let confidence = Math.max(0, Math.min(1, num(obj.confidence) ?? 0.5));
  if (!view && !bowSide) return null;
  let yawDeg: number | null = null;
  if (view === 'side') yawDeg = 0;
  else if (view) {
    const a = angle === null ? (view.endsWith('-on') ? 75 : 40) : Math.max(0, Math.min(90, Math.abs(angle)));
    // a quarter view at under 8° is a contradiction: trust it less
    if (a < 8 && !view.endsWith('-on')) confidence *= 0.5;
    yawDeg = (view.startsWith('bow') ? 1 : -1) * a;
  }
  return { bowSide, view, yawDeg, confidence };
}

export async function runPhotoViewAgent(ai: CloudflareAiBinding, imageDataUrl: string): Promise<PhotoViewReading | null> {
  const raw = await ai.run(PHOTO_VIEW_MODEL, {
    messages: [
      { role: 'system', content: PHOTO_VIEW_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Report the camera geometry of this ship photo.' },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ],
      },
    ],
    max_tokens: 120,
    temperature: 0,
  });
  return parsePhotoViewAnswer(raw);
}
