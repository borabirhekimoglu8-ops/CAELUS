import { CAELUS_EDGE_UA } from '../_live_maritime_edge';
import { isAllowedImageHost } from '../_gazette_edge';
import { jsonResponse, type PagesContext } from '../../_shared';

const MAX_BYTES = 2_500_000;

/**
 * Gazete görselleri için güvenli vekil: yalnızca https ve yalnızca bilinen yayıncı/CDN alan adları.
 * Açık vekil (open proxy) olmaması için başka hiçbir ana makine kabul edilmez.
 */
export async function onRequestGet(context: PagesContext): Promise<Response> {
  const raw = new URL(context.request.url).searchParams.get('u') ?? '';
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return jsonResponse({ ok: false, error: 'geçersiz adres' }, 400);
  }
  if (target.protocol !== 'https:' || !isAllowedImageHost(target.hostname)) {
    return jsonResponse({ ok: false, error: 'kaynak izinli değil' }, 403);
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const upstream = await fetch(target.toString(), {
      signal: ctl.signal,
      headers: { 'User-Agent': CAELUS_EDGE_UA, Accept: 'image/avif,image/webp,image/jpeg,image/png,*/*;q=0.5' },
      redirect: 'follow',
    });
    const type = upstream.headers.get('content-type') ?? '';
    if (!upstream.ok || !/^image\/(jpeg|png|webp|avif)/i.test(type)) {
      return jsonResponse({ ok: false, error: 'görsel alınamadı' }, 502);
    }
    // After redirects the final address must still be https on an allowed publisher/CDN host.
    if (upstream.url) {
      let finalUrl: URL | null = null;
      try {
        finalUrl = new URL(upstream.url);
      } catch {
        finalUrl = null;
      }
      if (!finalUrl || finalUrl.protocol !== 'https:' || !isAllowedImageHost(finalUrl.hostname)) {
        return jsonResponse({ ok: false, error: 'kaynak izinli değil' }, 403);
      }
    }
    if (Number(upstream.headers.get('content-length') ?? '0') > MAX_BYTES) {
      return jsonResponse({ ok: false, error: 'görsel çok büyük' }, 413);
    }
    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return jsonResponse({ ok: false, error: 'görsel çok büyük' }, 413);
    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': type,
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    });
  } catch {
    return jsonResponse({ ok: false, error: 'zaman aşımı' }, 504);
  } finally {
    clearTimeout(timer);
  }
}
