// @vitest-environment node
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  GEMINI_AYARLARI,
  al,
  birak,
  bosDurum,
  ekle,
  geminiIcinSec,
  gizliBul,
  istemYaz,
  limitDurumu,
  limitOku,
  limitYaz,
  nabiz,
  planLimitiMi,
  sinirIhlalleri,
} from '../../scripts/devir/cekirdek.mjs';
import { temizOrtam } from '../../scripts/devir/gemini.mjs';

const execFileAsync = promisify(execFile);
const T0 = Date.UTC(2026, 11, 26, 3, 0);
const DK = 60_000;
const NOT = { yapildi: 'a', kalan: 'b', kabul: ['c'] };

function kur(...idler: string[]) {
  const d = bosDurum();
  for (const id of idler) ekle(d, { id, baslik: id, not: NOT }, T0);
  return d;
}

function kod(f: () => unknown): number | undefined {
  try {
    f();
  } catch (e) {
    return (e as { kod?: number }).kod;
  }
  return 0;
}

describe('limit devri: iş sahipliği', () => {
  it('canlı bir işi ikinci oturuma vermez, süresi dolunca verir', () => {
    const d = kur('is-a');
    al(d, { id: 'is-a', kim: 'claude', oturum: 'c1' }, T0);
    expect(kod(() => al(d, { id: 'is-a', kim: 'gemini', oturum: 'g1' }, T0 + 179 * DK))).toBe(3);
    expect(al(d, { id: 'is-a', kim: 'gemini', oturum: 'g1' }, T0 + 181 * DK).sahip.kim).toBe('gemini');
    // Eski sahip artık ne notu tazeleyebilir ne de işi kapatabilir.
    expect(kod(() => nabiz(d, { id: 'is-a', kim: 'claude', oturum: 'c1' }, T0 + 182 * DK))).toBe(3);
    expect(kod(() => birak(d, { id: 'is-a', kim: 'claude', oturum: 'c1', sonuc: 'bitti' }, T0 + 182 * DK))).toBe(3);
  });

  it('dalına yeni commit gelen iş, nabzı eski olsa da sahibinde kalır', () => {
    const d = kur('is-a');
    al(d, { id: 'is-a', kim: 'claude', oturum: 'c1' }, T0);
    const simdi = T0 + 200 * DK;
    expect(kod(() => al(d, { id: 'is-a', kim: 'gemini', oturum: 'g1', sonCommitMs: T0 + 190 * DK }, simdi))).toBe(3);
    expect(geminiIcinSec(d, simdi, { 'is-a': T0 + 190 * DK })).toBeNull();
    expect(geminiIcinSec(d, simdi, {})?.id).toBe('is-a');
  });

  it('not eksikse iş alınamaz', () => {
    const d = bosDurum();
    ekle(d, { id: 'is-a', baslik: 'x' }, T0);
    expect(kod(() => al(d, { id: 'is-a', kim: 'claude', oturum: 'c1' }, T0))).toBe(2);
  });

  it('Gemini yalnız devredileni, limit dolu işaretliyken de sırada bekleyeni alır', () => {
    const d = kur('is-a', 'is-b');
    ekle(d, { id: 'is-kapali', baslik: 'x', not: NOT, geminiOlur: false }, T0);
    expect(geminiIcinSec(d, T0)).toBeNull();
    limitYaz(d, { doldu: true, sifirlanma: T0 + 60 * DK });
    expect(geminiIcinSec(d, T0)?.id).toBe('is-a');
    expect(geminiIcinSec(d, T0 + 61 * DK)).toBeNull();
    al(d, { id: 'is-b', kim: 'claude', oturum: 'c1' }, T0);
    birak(d, { id: 'is-b', kim: 'claude', oturum: 'c1' }, T0);
    expect(geminiIcinSec(d, T0)?.id).toBe('is-b');
    expect(kod(() => al(d, { id: 'is-kapali', kim: 'gemini', oturum: 'g1' }, T0))).toBe(3);
  });

  it('biten iş yeniden alınamaz, incelemedeki işi Gemini yeniden başlatamaz', () => {
    const d = kur('is-a');
    al(d, { id: 'is-a', kim: 'gemini', oturum: 'g1' }, T0);
    birak(d, { id: 'is-a', kim: 'gemini', oturum: 'g1', sonuc: 'pr', pr: 7 }, T0);
    expect(kod(() => al(d, { id: 'is-a', kim: 'gemini', oturum: 'g2' }, T0))).toBe(3);
    expect(al(d, { id: 'is-a', kim: 'claude', oturum: 'c1' }, T0).pr).toBe(7);
    birak(d, { id: 'is-a', kim: 'claude', oturum: 'c1', sonuc: 'bitti' }, T0);
    expect(kod(() => al(d, { id: 'is-a', kim: 'claude', oturum: 'c2', zorla: true }, T0))).toBe(3);
  });
});

describe('limit devri: limit okuma', () => {
  const girdi = (bes: number, hafta: number) => ({
    rate_limits: { five_hour: { used_percentage: bes, resets_at: (T0 + 60 * DK) / 1000 }, seven_day: { used_percentage: hafta, resets_at: (T0 + 9999 * DK) / 1000 } },
  });

  it('en dolu pencereyi seçer; alan yoksa ya da ölçüm eskiyse bilinmiyor der', () => {
    expect(limitDurumu(limitOku(girdi(40, 90), T0), T0, 85)).toMatchObject({ seviye: 'yakin', ad: 'haftalık' });
    expect(limitDurumu(limitOku(girdi(99, 10), T0), T0, 85).seviye).toBe('son');
    expect(limitDurumu(limitOku(girdi(40, 10), T0), T0, 85).seviye).toBe('iyi');
    expect(limitOku({}, T0)).toBeNull();
    expect(limitDurumu(limitOku(girdi(99, 10), T0), T0 + 31 * DK, 85).seviye).toBe('bilinmiyor');
  });

  it('geçici yavaşlatmayı plan limiti sanmaz', () => {
    expect(planLimitiMi({ error: 'rate_limit', error_details: '429 temporarily limiting requests' }, { seviye: 'iyi' })).toBe(false);
    expect(planLimitiMi({ error: 'rate_limit', last_assistant_message: "You've hit your weekly limit" }, { seviye: 'bilinmiyor' })).toBe(true);
    expect(planLimitiMi({ error: 'rate_limit' }, { seviye: 'son' })).toBe(true);
  });
});

describe("limit devri: Gemini'nin sınırları", () => {
  it('kuralları, iş akışlarını, bağımlılıkları ve test silmeyi durdurur', () => {
    const m = (yol: string, tur = 'M', baglanti = false) => sinirIhlalleri([{ yol, tur, baglanti }]).length;
    for (const yol of ['.github/workflows/a.yml', 'AGENTS.md', 'package.json', 'crates/x/Cargo.toml', 'crates/x/build.rs', 'mcp/.env.local', 'scripts/devir/gemini.mjs', 'vite.config.ts', 'deploy/a']) {
      expect(m(yol), yol).toBe(1);
    }
    expect(m('tests/a.test.ts', 'D')).toBe(1);
    expect(m('src/a.ts', 'A', true)).toBe(1);
    expect(m('src/a.ts')).toBe(0);
    expect(m('tests/a.test.ts')).toBe(0);
  });

  it('SPARK çekirdeğini, tüm logo dosyalarını, MANIFEST.sha256 ve knip.json dosyalarını korur', () => {
    const m = (yol: string, tur = 'M') => sinirIhlalleri([{ yol, tur }]).length;
    for (const yol of [
      'crates/caelus_spark_gate/src/lib.rs',
      'design-canon/symbols/caelus_symbols_sprite.svg',
      'public/brand/caelus-logo.svg',
      'public/brand/caelus-logo-day.svg',
      'MANIFEST.sha256',
      'knip.json',
    ]) {
      expect(m(yol), yol).toBe(1);
    }
    expect(m('src/components/route/RouteMapTools.tsx')).toBe(0);
    expect(m('crates/caelus_core/src/lib.rs')).toBe(0);
  });

  it('komut, ağ ve MCP kapalı; ücretli kredi kapalı; anahtarlar geçmez', () => {
    expect(GEMINI_AYARLARI.permissions).toEqual({ allow: [], ask: [], deny: ['command(*)', 'read_url(*)', 'mcp(*)'] });
    expect(GEMINI_AYARLARI.useG1Credits).toBe(false);
    expect(Object.keys(temizOrtam({ PATH: 'a', GH_TOKEN: 'x', AWS_SECRET_ACCESS_KEY: 'x', GEMINI_API_KEY: 'x' }))).toEqual(['PATH']);
  });

  it('gizli bilgiyi yakalar, sıradan kodu ve metni yakalamaz', () => {
    expect(gizliBul(`x ${['gh', 'p_'].join('')}${'a1B2'.repeat(9)}`)).toContain('GitHub belirteci');
    expect(gizliBul(`API_KEY = "${'q7'.repeat(12)}"`)).toContain('Anahtar ataması');
    expect(gizliBul('const token: string = readToken(); // max_tokens = 4096')).toEqual([]);
    expect(kod(() => ekle(bosDurum(), { id: 'is-a', baslik: 'x', not: { kalan: 'biri@ornek.com yaz' } }, T0))).toBe(2);
  });

  it('istem işi, kabul ölçütünü ve sınırları taşır', () => {
    const d = kur('is-a');
    const metin = istemYaz(d.isler[0]!);
    expect(metin).toContain('- c');
    expect(metin).toContain('AGENTS.md');
  });
});

describe('limit devri: uçtan uca', () => {
  it('tatbikat sahte limit ve sahte Gemini ile geçer', async () => {
    const { stdout } = await execFileAsync(process.execPath, [path.join(process.cwd(), 'scripts/devir/devir.mjs'), 'tatbikat'], { encoding: 'utf8' });
    expect(stdout).toContain('Tatbikat geçti');
  }, process.platform === 'win32' ? 240_000 : 120_000);

  it('kancaları depoya gömmez: yalnız kullanıcı kurar', () => {
    const ortak = path.join(process.cwd(), '.claude/settings.json');
    expect(fs.existsSync(ortak) ? fs.readFileSync(ortak, 'utf8') : '').not.toContain('devir.mjs');
  });
});
