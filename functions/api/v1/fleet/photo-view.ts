/**
 * `POST /api/v1/fleet/photo-view` `{ image: "data:image/jpeg;base64,..." }`
 *
 * CAELUS Core vision agent: where the camera stood for one ship photo and which way the bow points.
 * The photo is read once and not stored. Answers `{ ok: false }` when the AI binding is missing or
 * the model gives no usable answer; the in-app engine then relies on its own measurements.
 */
import { jsonResponse, type PagesContext } from '../../_shared';
import { guardPaidEndpoint } from '../../_paid_guard';
import { PHOTO_VIEW_AGENT, PHOTO_VIEW_MODEL, runPhotoViewAgent } from './_photo_view_agent';

const MAX_DATA_URL = 1_500_000;

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const blocked = await guardPaidEndpoint(context, 'vision');
  if (blocked) return blocked;
  let image = '';
  try {
    const body = (await context.request.json()) as { image?: unknown };
    image = typeof body.image === 'string' ? body.image : '';
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
  }
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(image)) return jsonResponse({ ok: false, error: 'IMAGE_DATA_URL_REQUIRED' }, 400);
  if (image.length > MAX_DATA_URL) return jsonResponse({ ok: false, error: 'IMAGE_TOO_LARGE' }, 413);
  const ai = context.env.AI;
  if (!ai) return jsonResponse({ ok: false, error: 'AI_BINDING_MISSING', agent: PHOTO_VIEW_AGENT }, 503);
  try {
    const reading = await runPhotoViewAgent(ai, image);
    if (!reading) return jsonResponse({ ok: false, error: 'NO_READING', agent: PHOTO_VIEW_AGENT, model: PHOTO_VIEW_MODEL }, 502);
    return jsonResponse({ ok: true, agent: PHOTO_VIEW_AGENT, model: PHOTO_VIEW_MODEL, ...reading });
  } catch (err) {
    return jsonResponse({ ok: false, error: 'AI_RUN_FAILED', detail: String(err).slice(0, 200), agent: PHOTO_VIEW_AGENT }, 502);
  }
}
