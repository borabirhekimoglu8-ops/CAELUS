import { describe, expect, it } from 'vitest';
import { DESKTOP_APP_ORIGINS, isDesktopAppOrigin } from '../../functions/api/_desktop_origin';
import { isAllowedOrigin } from '../../functions/api/_ai_guard';
import { isCrossSiteBrowserRequest } from '../../functions/api/_paid_guard';
import { assertSameOrigin } from '../../functions/api/v1/company/_auth';

const APP = 'https://app.caelusmaritime.dev';
const req = (headers: Record<string, string> = {}) =>
  new Request(`${APP}/api/v1/auth/login`, { method: 'POST', headers });

describe('masaüstü uygulaması kökenleri', () => {
  it('yalnız Tauri webview kökenlerini tanır', () => {
    expect([...DESKTOP_APP_ORIGINS]).toEqual(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost']);
    expect(isDesktopAppOrigin('tauri://localhost')).toBe(true);
    expect(isDesktopAppOrigin('http://tauri.localhost')).toBe(true);
    for (const o of [null, undefined, '', 'null', 'https://evil.example', 'tauri://evil', 'http://tauri.localhost.evil.example', 'https://tauri.localhost:8443']) {
      expect(isDesktopAppOrigin(o)).toBe(false);
    }
  });

  it('şirket yazma isteklerinde masaüstü kökenini kabul eder, yabancı kökeni reddetmeye devam eder', () => {
    expect(() => assertSameOrigin(req({ Origin: 'tauri://localhost' }))).not.toThrow();
    expect(() => assertSameOrigin(req({ Origin: 'http://tauri.localhost' }))).not.toThrow();
    expect(() => assertSameOrigin(req({ Origin: APP }))).not.toThrow();
    expect(() => assertSameOrigin(req())).not.toThrow();
    expect(() => assertSameOrigin(req({ Origin: 'https://evil.example' }))).toThrow();
    expect(() => assertSameOrigin(req({ Origin: 'null' }))).toThrow();
  });

  it('ücretli ve yapay zekâ uçlarının köken denetimleri masaüstünü tarayıcıdan ayırır', () => {
    expect(isCrossSiteBrowserRequest(req({ Origin: 'tauri://localhost' }))).toBe(false);
    expect(isCrossSiteBrowserRequest(req({ Origin: 'http://tauri.localhost' }))).toBe(false);
    expect(isCrossSiteBrowserRequest(req({ Origin: 'https://evil.example' }))).toBe(true);
    expect(isAllowedOrigin(req({ Origin: 'tauri://localhost' }))).toBe(true);
    expect(isAllowedOrigin(req({ Origin: 'http://tauri.localhost' }))).toBe(true);
    expect(isAllowedOrigin(req({ Origin: 'https://evil.example' }))).toBe(false);
  });
});
