import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import {
  ANSWERED_BY_HEADER,
  LIVE_API_ORIGIN,
  answerModeOf,
  createDataAccessFetch,
  createLiveDataLoader,
  createOnDemandLoader,
  isTauriRuntime,
  planRequest,
  routeKey,
  type OnDemandAsset,
} from '../src/platform/dataAccess';

const root = path.resolve(__dirname, '..');
const desktopDir = path.join(root, 'apps', 'desktop', 'src-tauri');
const SACRED_LOGO_SHA256 = 'fa306955bd197c650ff1a8714579b8866f62b961c21b9998db68f629b378c416';
const APP = 'tauri://localhost/';
const LOCAL = new Set([routeKey('GET', '/api/v1/vault/crypto-status'), routeKey('POST', '/api/v1/vault/self-test')]);

function sha256(buf: Buffer | ArrayBuffer): string {
  return crypto.createHash('sha256').update(Buffer.from(buf as ArrayBuffer)).digest('hex');
}

describe('Masaüstü kabuğu (Tauri 2) yapılandırması', () => {
  const conf = JSON.parse(fs.readFileSync(path.join(desktopDir, 'tauri.conf.json'), 'utf8'));

  it('uygulama simgeleri kutsal logodan, değiştirilmeden üretilir', () => {
    const logo = fs.readFileSync(path.join(root, 'public', 'brand', 'caelus-logo.svg'));
    expect(sha256(logo)).toBe(SACRED_LOGO_SHA256);
    const stamp = fs.readFileSync(path.join(desktopDir, 'icons', 'SOURCE.sha256'), 'utf8');
    expect(stamp.split(/\s+/)[0]).toBe(SACRED_LOGO_SHA256);
    for (const icon of conf.bundle.icon as string[]) {
      expect(fs.existsSync(path.join(desktopDir, icon))).toBe(true);
    }
  });

  it('aynı React arayüzünü (web derlemesinin masaüstü kopyası) yükler', () => {
    expect(conf.build.frontendDist).toBe('../../../dist-desktop');
    expect(conf.build.devUrl).toBe('http://localhost:5173');
    expect(conf.build.beforeBuildCommand.script).toBe('npm run desktop:dist');
  });

  it('web güvenlik başlıklarını korur ve canlı API dışında ağ izni vermez', () => {
    expect(conf.app.security.headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(conf.app.security.headers['Cross-Origin-Embedder-Policy']).toBe('require-corp');
    const cap = JSON.parse(fs.readFileSync(path.join(desktopDir, 'capabilities', 'main.json'), 'utf8'));
    const http = cap.permissions.find((p: { identifier?: string }) => p.identifier === 'http:default');
    expect(http.allow).toEqual([{ url: `${LIVE_API_ORIGIN}/*` }]);
  });

  it('kurulum paketi Windows, Linux için hazırlanır ve yerel model içermez', () => {
    expect(conf.bundle.targets).toEqual(expect.arrayContaining(['nsis', 'msi', 'deb', 'appimage']));
    expect(JSON.stringify(conf.bundle.resources ?? [])).not.toMatch(/gguf|onnx/i);
  });

  it('"Asistan" adı masaüstü kodunda geçmez', () => {
    const files = ['src/lib.rs', 'src/local_api.rs', 'src/main.rs', 'tauri.conf.json'];
    for (const f of files) {
      expect(fs.readFileSync(path.join(desktopDir, f), 'utf8')).not.toMatch(/asistan/i);
    }
  });
});

describe('Tek veri erişim modülü', () => {
  it('web tarayıcısında Tauri sanılmaz (web davranışı değişmez)', () => {
    expect(isTauriRuntime()).toBe(false);
  });

  it('yerel uçları cihazda, diğer /api isteklerini canlı API\'de, statikleri tarayıcıda yanıtlar', () => {
    expect(planRequest('/api/v1/vault/crypto-status', undefined, APP, LOCAL).target).toBe('local');
    expect(planRequest('/api/v1/vault/self-test?x=1', { method: 'POST' }, APP, LOCAL).target).toBe('local');
    expect(planRequest('/api/v1/vault/crypto-status', { method: 'DELETE' }, APP, LOCAL).target).toBe('live');
    const live = planRequest('/api/v1/fleet?imo=1', undefined, APP, LOCAL);
    expect(live).toMatchObject({ target: 'live', liveUrl: `${LIVE_API_ORIGIN}/api/v1/fleet?imo=1` });
    expect(planRequest('/wasm/z3-built.js', undefined, APP, LOCAL).target).toBe('native');
    expect(planRequest('http://127.0.0.1:8787/api/v1/x', undefined, APP, LOCAL).target).toBe('native');
    expect(planRequest('/api/v1/x', undefined, 'http://tauri.localhost/', LOCAL).target).toBe('live');
    expect(planRequest('/models/u2netp.onnx', undefined, APP, LOCAL, new Set(['/models/u2netp.onnx'])).target).toBe(
      'on-demand'
    );
  });

  it('yanıtın kaynağını (cihazda / çevrimiçi) başlıkla bildirir', async () => {
    const invokeLocal = vi.fn(async () => ({ status: 200, body: { ok: true } }));
    const liveFetch = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    const nativeFetch = vi.fn(async () => new Response('static'));
    const f = createDataAccessFetch({ invokeLocal, liveFetch, nativeFetch, appBaseUrl: APP }, LOCAL);

    const local = await f('/api/v1/vault/crypto-status');
    expect(answerModeOf(local)).toBe('cihazda');
    expect(await local.json()).toEqual({ ok: true });

    const live = await f('/api/v1/fleet');
    expect(answerModeOf(live)).toBe('çevrimiçi');
    expect(liveFetch).toHaveBeenCalledWith(`${LIVE_API_ORIGIN}/api/v1/fleet`, undefined);

    const stat = await f('/index.html');
    expect(stat.headers.get(ANSWERED_BY_HEADER)).toBeNull();
    expect(nativeFetch).toHaveBeenCalledTimes(1);
  });

  it('yerel karşılığı olmayan uç canlı API\'ye düşer', async () => {
    const f = createDataAccessFetch(
      {
        invokeLocal: async () => null,
        liveFetch: async () => new Response('{}'),
        nativeFetch: async () => new Response(''),
        appBaseUrl: APP,
      },
      LOCAL
    );
    expect(answerModeOf(await f('/api/v1/vault/crypto-status'))).toBe('çevrimiçi');
  });
});

describe('İlk kullanımda indirilen dosyalar', () => {
  const bytes = new TextEncoder().encode('onnx-model-bytes').buffer;
  const asset: OnDemandAsset = {
    path: '/models/u2netp.onnx',
    sha256: sha256(bytes),
    bytes: bytes.byteLength,
    contentType: 'application/octet-stream',
  };
  const sha256Hex = async (b: ArrayBuffer) => sha256(b);

  it('canlı siteden indirir, doğrular ve önbelleğe koyar; ikinci istekte ağa çıkmaz', async () => {
    const store = new Map<string, Response>();
    const cache = {
      match: async (k: RequestInfo | URL) => store.get(String(k))?.clone(),
      put: async (k: RequestInfo | URL, r: Response) => void store.set(String(k), r),
    } as unknown as Cache;
    const liveFetch = vi.fn(async () => new Response(bytes.slice(0)));
    const load = createOnDemandLoader({ liveFetch, openCache: async () => cache, sha256Hex });

    const first = await load(asset);
    expect(sha256(await first.arrayBuffer())).toBe(asset.sha256);
    expect(liveFetch).toHaveBeenCalledWith(`${LIVE_API_ORIGIN}/models/u2netp.onnx`);
    await load(asset);
    expect(liveFetch).toHaveBeenCalledTimes(1);
  });

  it('SHA-256 uyuşmazsa dosyayı kullanmaz', async () => {
    const load = createOnDemandLoader({
      liveFetch: async () => new Response('başka içerik'),
      openCache: async () => null,
      sha256Hex,
    });
    await expect(load(asset)).rejects.toThrow('ON_DEMAND_SHA256_MISMATCH');
  });

  it('veri erişimi kaydı olan yolu yükleyiciye yönlendirir', async () => {
    const onDemand = vi.fn(async () => new Response(bytes.slice(0)));
    const f = createDataAccessFetch(
      {
        invokeLocal: async () => null,
        liveFetch: async () => new Response(''),
        nativeFetch: async () => new Response('', { status: 404 }),
        appBaseUrl: APP,
        onDemand,
        onDemandAssets: new Map([[asset.path, asset]]),
      },
      LOCAL
    );
    const res = await f('/models/u2netp.onnx');
    expect(res.status).toBe(200);
    expect(onDemand).toHaveBeenCalledWith(asset);
  });

  it('kurulum paketine konmayan, aylık/yıllık yenilenen veri klasörlerini canlı siteden ister', () => {
    const live = ['/data/coastal-places/', '/data/holidays/'];
    const plan = planRequest('/data/coastal-places/index.json', undefined, APP, LOCAL, new Set(), live);
    expect(plan).toMatchObject({ target: 'live-data', liveUrl: `${LIVE_API_ORIGIN}/data/coastal-places/index.json` });
    expect(planRequest('/data/holidays/TR.json', undefined, APP, LOCAL, new Set(), live)).toMatchObject({
      target: 'live-data',
      liveUrl: `${LIVE_API_ORIGIN}/data/holidays/TR.json`,
    });
    expect(planRequest('/data/ports_index.json', undefined, APP, LOCAL, new Set(), live).target).toBe('native');
    const onDemandSet = new Set(['/assets/ibl/aegean_daylight.hdr', '/data/wpi_pub150_by_unlocode.json']);
    expect(planRequest('/assets/ibl/aegean_daylight.hdr', undefined, APP, LOCAL, onDemandSet, live).target).toBe(
      'on-demand'
    );
    expect(planRequest('/data/wpi_pub150_by_unlocode.json', undefined, APP, LOCAL, onDemandSet, live).target).toBe(
      'on-demand'
    );
  });

  it('canlı veriyi saklar, bağlantı yoksa son alınanı verir, hiç alınmadıysa hata bildirir', async () => {
    const kept = new Map<string, Response>();
    const cache = {
      match: async (key: RequestInfo | URL) => kept.get(String(key))?.clone(),
      put: async (key: RequestInfo | URL, res: Response) => void kept.set(String(key), res),
    };
    let online = true;
    const liveFetch = vi.fn(async () => {
      if (!online) throw new TypeError('offline');
      return new Response('[1]', { status: 200 });
    });
    const load = createLiveDataLoader({ liveFetch, openCache: async () => cache });
    const url = `${LIVE_API_ORIGIN}/data/coastal-places/index.json`;
    expect(await (await load(url)).text()).toBe('[1]');
    online = false;
    expect(await (await load(url)).text()).toBe('[1]');
    await expect(load(`${LIVE_API_ORIGIN}/data/coastal-places/other.json`)).rejects.toThrow('offline');
  });
});
