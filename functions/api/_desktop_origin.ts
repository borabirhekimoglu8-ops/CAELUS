/**
 * CAELUS masaüstü uygulamasının (Tauri 2, `apps/desktop`) canlı API'ye gönderdiği `Origin` değerleri.
 *
 * Uygulama canlı isteklerini `@tauri-apps/plugin-http` ile yapar; eklenti her isteğe webview'in kökenini
 * koyar: Linux ve macOS'ta `tauri://localhost`, Windows'ta `http://tauri.localhost` (Android'de
 * `https://tauri.localhost` olabilir). Bu kökenler sitemizin kökeni değildir, bu yüzden aynı-köken
 * denetimleri masaüstünden gelen her yazma isteğini (giriş dahil) reddediyordu.
 *
 * Neden güvenli: bu denetimler CSRF içindir, yani başka bir sitenin tarayıcıda açık oturumla istek
 * atmasını engeller. Bir web sayfası tarayıcıda `tauri://` kökenini taşıyamaz; `tauri.localhost` ise
 * yalnızca kullanıcının kendi makinesindeki (loopback) bir sunucudan gelebilir, ki `localhost` zaten
 * `_ai_guard.ts` tarafından kabul ediliyor. Tarayıcı dışı bir istemci `Origin` başlığını zaten istediği
 * gibi koyabilir ya da hiç koymayabilir; oran sınırları ve bütçe denetimleri bu listeden etkilenmez.
 */
export const DESKTOP_APP_ORIGINS: ReadonlySet<string> = new Set([
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
]);

export function isDesktopAppOrigin(origin: string | null | undefined): boolean {
  return typeof origin === 'string' && DESKTOP_APP_ORIGINS.has(origin);
}
