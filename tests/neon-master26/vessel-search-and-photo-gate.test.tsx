import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { CompactVesselSelector } from '../../src/components/CompactVesselSelector';
import {
  clearRuntimeVesselCache,
  formatVesselMetric,
  mapApiVesselToVerifiedImoVessel,
  validateImoNumber,
  type VerifiedImoVessel,
} from '../../src/data/imoVesselsRegistry';
import {
  extractRegistryImageCandidates,
  isForbiddenPhotoUrl,
  validateImageBufferAntiJunk,
} from '../../src/server/imoPhotoHarvester';

describe('NEON Kural #1 — Sıfır Örnek Gemi, Gerçek /api/vessels Araması & Otonom IMO Anti-Junk Kapısı', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearRuntimeVesselCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('1. imoVesselsRegistry.ts ve CompactVesselSelector.tsx içinde sabit/örnek katalog gemisi ve VERIFIED_IMO_VESSELS dizisi bulunmaz', () => {
    const repoRoot = process.cwd();
    const regSrc = fs.readFileSync(path.join(repoRoot, 'src/data/imoVesselsRegistry.ts'), 'utf-8');
    const selSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/CompactVesselSelector.tsx'),
      'utf-8'
    );

    expect(regSrc).not.toMatch(/VERIFIED_IMO_VESSELS/);
    expect(selSrc).not.toMatch(/VERIFIED_IMO_VESSELS/);
    expect(regSrc).not.toContain('BLUE STAR MYCONOS');
    expect(regSrc).not.toContain('CHAMPION JET 1');
    expect(regSrc).not.toContain('DODEKANISOS EXPRESS');
  });

  it('2. CompactVesselSelector boş başlar, yalnızca /api/vessels sorgular, eksik ölçülerde — ve teknik silüet gösterir, seçimde otonom fotoğraf taramasını tetikler', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/vessels?q=')) {
        return new Response(
          JSON.stringify({
            vessels: [
              {
                imo: '9003304',
                name: 'MSC Anafi',
                flag: 'LR',
                mmsi: '636013397',
                callsign: '',
                shipType: null,
                loaMeters: null,
                beamMeters: null,
                draftMeters: null,
                photoUrl: null,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url === '/api/vessel-photo/9003304/resolve') {
        return new Response(
          JSON.stringify({
            ok: true,
            status: 'harvested',
            imo: '9003304',
            localUrl: '/assets/ships/IMO_9003304.webp?v=1234abcd',
            sha256: 'a'.repeat(64),
            width: 800,
            height: 533,
            sourceRegistry: 'VesselFinder',
            sourceUrl: 'https://www.vesselfinder.com/vessels/details/9003304',
            reason: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const selectedCalls: Array<VerifiedImoVessel | null> = [];
    render(
      <CompactVesselSelector
        selectedVessel={null}
        onSelectVessel={(v) => selectedCalls.push(v)}
      />
    );

    // Açıldığında sıfır örnek gemi: yalnızca arama çağrısı görünür
    fireEvent.click(screen.getByText('Gemi Seçin (IMO Sicilli)'));
    expect(screen.getByTestId('vessel-search-prompt')).toBeInTheDocument();
    expect(screen.queryByTestId('vessel-option-8607933')).not.toBeInTheDocument();

    // Kullanıcı gerçek /api/vessels veritabanında arama yapar
    fireEvent.change(screen.getByTestId('vessel-search-input'), {
      target: { value: '9003304' },
    });

    await waitFor(() => {
      expect(screen.getByTestId('vessel-option-9003304')).toBeInTheDocument();
    });

    const opt = screen.getByTestId('vessel-option-9003304');
    // Gerçek verisi olmayan ölçüler kesin olarak '—' gösterir, sahte sayı yok
    expect(opt.textContent).toContain('LOA —');
    expect(opt.textContent).toContain('B —');
    expect(opt.textContent).toContain('D —');
    // Fotoğraf yoksa gemi tipine özel teknik silüet (SVG role="img") gösterilir
    expect(opt.querySelector('svg[role="img"]')).toBeTruthy();

    // Gemi seçilince arka planda otonom IMO fotoğraf çözümü tetiklenir ve fotoğraf güncellenir
    fireEvent.click(opt);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/vessel-photo/9003304/resolve',
        expect.objectContaining({ method: 'POST' })
      );
    });
    await waitFor(() => {
      expect(selectedCalls.some((v) => v?.imo === '9003304' && v.photoUrl.includes('IMO_9003304.webp'))).toBe(true);
    });
  });

  it('3. Gerçek verisi olmayan teknik ölçülerde formatVesselMetric her zaman — döndürür', () => {
    const mapped = mapApiVesselToVerifiedImoVessel({
      imo: '9003304',
      name: 'MSC Anafi',
      flag: 'LR',
      mmsi: '636013397',
      loaMeters: null,
      beamMeters: null,
      draftMeters: null,
      grossTonnage: null,
    });
    expect(mapped).not.toBeNull();
    expect(mapped!.hasVerifiedParticulars).toBe(false);
    expect(formatVesselMetric(mapped!, mapped!.loaMeters, 1, 'm')).toBe('—');
    expect(formatVesselMetric(mapped!, mapped!.beamMeters, 1, 'm')).toBe('—');
    expect(formatVesselMetric(mapped!, mapped!.draftMeters, 2, 'm')).toBe('—');
    expect(formatVesselMetric(mapped!, mapped!.grossTonnage, 0, 'GT')).toBe('—');
    expect(validateImoNumber('9003304')).toBe(true);
    expect(validateImoNumber('9003305')).toBe(false);
  });

  it('4. Anti-Junk Kapısı Wikimedia/Wikidata, düşük çözünürlük, dikey ve düz yer tutucu görselleri reddeder; gerçek manzara gemi fotoğrafını WebP+SHA256 olarak geçirir', async () => {
    // Yasaklı alan adları ve çöp URL'ler reddedilir
    expect(isForbiddenPhotoUrl('https://upload.wikimedia.org/wikipedia/commons/ship.jpg')).toBe(true);
    expect(isForbiddenPhotoUrl('https://www.wikidata.org/wiki/Q12345')).toBe(true);
    expect(isForbiddenPhotoUrl('https://static.vesselfinder.net/images/no-photo.jpg')).toBe(true);
    expect(isForbiddenPhotoUrl('https://static.vesselfinder.net/ship-photo/9003304-12345/1?v1')).toBe(false);

    const vfCandidates = extractRegistryImageCandidates(
      'VesselFinder',
      '9003304',
      '<img src="https://upload.wikimedia.org/a.jpg"><img src="https://static.vesselfinder.net/ship-photo/9003304-636013397-abc/1?v1">'
    );
    expect(vfCandidates).toEqual([
      'https://static.vesselfinder.net/ship-photo/9003304-636013397-abc/1?v1',
    ]);

    // 1) Düşük çözünürlüklü (320x200) görsel reddedilmeli
    const smallBuf = await sharp({
      create: { width: 320, height: 200, channels: 3, background: { r: 20, g: 50, b: 100 } },
    })
      .jpeg()
      .toBuffer();
    const resSmall = await validateImageBufferAntiJunk(
      smallBuf,
      'https://static.vesselfinder.net/ship-photo/9003304-test/1'
    );
    expect(resSmall.passed).toBe(false);

    // 2) Yüksek çözünürlüklü ama tek renk düz yer tutucu (düşük entropi) reddedilmeli
    const flatBuf = await sharp({
      create: { width: 800, height: 500, channels: 3, background: { r: 240, g: 242, b: 245 } },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    const resFlat = await validateImageBufferAntiJunk(
      flatBuf,
      'https://static.vesselfinder.net/ship-photo/9003304-flat/1'
    );
    expect(resFlat.passed).toBe(false);

    // 3) Gerçekçi yüksek entropili manzara (800x500) fotoğraf WebP + SHA-256 ile geçmeli
    const width = 800;
    const height = 500;
    const rawRgb = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 3;
        rawRgb[idx] = (x * 7 + y * 13 + ((x ^ y) & 0xff)) % 256;
        rawRgb[idx + 1] = (x * 11 + y * 5 + ((x * y) & 0xff)) % 256;
        rawRgb[idx + 2] = (x * 3 + y * 17 + ((x + y * 3) & 0xff)) % 256;
      }
    }
    const richBuf = await sharp(rawRgb, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 92 })
      .toBuffer();
    const resRich = await validateImageBufferAntiJunk(
      richBuf,
      'https://static.vesselfinder.net/ship-photo/9003304-real/1'
    );
    expect(resRich.passed).toBe(true);
    expect(resRich.width).toBe(800);
    expect(resRich.height).toBe(500);
    expect(resRich.aspectRatio).toBeGreaterThanOrEqual(1.15);
    expect(resRich.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(resRich.webpBuffer).not.toBeNull();
  });
});
