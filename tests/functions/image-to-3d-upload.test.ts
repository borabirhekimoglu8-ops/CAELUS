import { describe, expect, it, vi } from 'vitest';
import { onRequestPost } from '../../functions/api/v1/fleet/image-to-3d';

const post = (body: unknown, env: Record<string, string> = {}) =>
  onRequestPost({
    request: new Request('https://x/api/v1/fleet/image-to-3d', { method: 'POST', body: JSON.stringify(body) }),
    env,
    params: {},
  } as never);

describe('image-to-3d with a user-uploaded photo', () => {
  it('rejects a data URL that is not a jpeg/png/webp image', async () => {
    const res = await post({ imageDataUrl: 'data:text/html;base64,AAAA', imo: '9753193' });
    expect(res.status).toBe(400);
  });

  it('rejects an upload that is too small to be a photo', async () => {
    const res = await post({ imageDataUrl: 'data:image/jpeg;base64,AAAA', imo: '9753193' });
    expect(res.status).toBe(413);
  });

  it('sends the uploaded bytes (not a looked-up photo) to fal.ai and returns the mesh', async () => {
    const photo = new Uint8Array(400).fill(7);
    const b64 = btoa(String.fromCharCode(...photo));
    const glb = new Uint8Array(200);
    glb.set([0x67, 0x6c, 0x54, 0x46]);
    let sentDataUri = '';
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).includes('fal.run') || String(url).includes('fal.ai')) {
        if (init?.body) sentDataUri = String(init.body);
        return new Response(JSON.stringify({ model_mesh: { url: 'https://fal.media/m.glb' } }), { status: 200 });
      }
      return new Response(glb, { status: 200 });
    });
    const res = await post({ imageDataUrl: `data:image/jpeg;base64,${b64}`, imo: '9753193' }, { FAL_KEY: 'k' });
    vi.unstubAllGlobals();
    expect(sentDataUri).toContain(b64);
    expect(res.status).toBe(200);
  });
});
