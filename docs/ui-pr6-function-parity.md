# CAELUS Task 11 PR 6 — Önce → Sonra İşlev Denkliği ve Eski → Yeni Konum Tablosu

> Kapsam (`new_menu` bayrağı): Mobil-öncelikli alt sekme çubuğu (**Filo / Sefer / Çekirdek / Şirket** + aynı canlı rozetler + kart yığını + kaydırma eylemleri), tek yeniden kullanılabilir **Köprü Gece Modu** bileşeni (Görev 12 Tauri masaüstü/mobil ve Görev 24 Kaptan Ses Modu yuvası dahil) ve tüm ekranlarda kullanıcıyı izleyen **Dil, Birimler, Saat Dilimi ve Para Birimi** tercihleri (%100 i18n denkliği, sıfır sahte döviz kuru).

## 1. Önce → Sonra İşlev Listesi ve Eski → Yeni Konum Tablosu (Sıfır Silme)

| Kimlik | Önce (PR 1–PR 5 / Eski Yüzey) | Eski Rota / Test ID | Sonra (PR 6 Yeni Konum) | Azami Tık | Hızlı git (`Ctrl+K`) |
| --- | --- | --- | --- | :---: | :---: |
| `mobile-bottom-tabs` | Mobilde daraltılmış sol menü çubuğu (`<= 760px`) | `primary-rail-*` | Alt sekme çubuğu (`mobile-bottom-tab-bar`): **Filo / Sefer / Çekirdek / Şirket** + canlı rozetler (`computeMenuBadges`) + 2-dokunuş alt ekran şeridi (`mobile-heading-subbar`) | 2 | Evet |
| `mobile-card-stack` | Bugün durum kartları masaüstü 2 sütunlu ızgara | `bugun-situation-stack` | Masaüstünde geniş 2 sütunlu aynı kartlar; mobilde (`<= 900px`) tek sütun kart yığını + yatay kaydırma (`SwipeableSituationCard`: sağa kaydır → aç, sola kaydır → okundu/geri al; `prefers-reduced-motion` uyumlu) | 1 | Evet |
| `bridge-night-mode` | Standart gece teması (koyu safir) | `lighting-mode-night` | **Köprü Gece Modu** (`BridgeNightModeView` + `html[data-bridge-night="true"]`): `#000000` zemin, kırmızı gece görüşü paleti, `>= 56px` dokunma hedefleri, parlaklık sürgüsü + otomatik boşta karartma, tam ekran, açık **IACS UR E26/E27** hava boşluğu bildirimi (ECDIS/NMEA/OT bağlantısı yoktur) | 2 (`Ayarlar › Köprü Gece`) | Evet (`BRIDGE · NIGHT`) |
| `regional-language` | Sadece geçici oturum dil seçimi | `topbar-locale-switcher-btn` | Kalıcı kullanıcı dili (`localStorage['caelus.user.locale.v1']`): Üst bar + `Ayarlar › Dil` (`settings-language-select`), yenileme ve ekran geçişlerinde korunur | 1–2 | Evet (`I18N · LANG`) |
| `regional-units` | Yalnızca Liman görünümündeki birim seçicisi | `PortGlobalIntelSection` (`caelus_unit_prefs_v1`) | `userRegionalPrefs.ts` ile tüm ekranlarda birleşik birimler (`settings-units-select`): Denizcilik (`NM · kn · m · °C`), Metrik (`km · km/h · m · °C`), Ayak/°F (`NM · kn · ft · °F`) — Üst bar, Bugün, Gemi, Sefer, Liman ve Köprü Gece Modu senkronize | 2 | Evet |
| `regional-timezone` | Sabit UTC zaman damgaları | `formatDateTimeUtc` | `Ayarlar › Saat Dilimi` (`settings-timezone-select`): `UTC`, `Cihaz Yerel`, `Gemi / Liman Yerel` (çevrimdışı `tz-lookup` IANA + denizcilik boylam dilimi yedeği) | 2 | Evet |
| `regional-currency` | Sabit EUR gösterimi | `BugunRoleHome` / `SeferWorkspaceHeader` | `Ayarlar › Para Birimi` (`settings-currency-select`): `EUR / USD / GBP / TRY` — yalnızca aynı kaynaktan `/api/v1/market/gazette` gerçek AMB kurları ile dönüştürülür; kur yoksa orijinal EUR gösterilir (**sıfır uydurma kur**) | 2 | Evet |
| `legacy-domains` | 9 ana alan, 15 modül (`M01–M15`), 18 çekmece, tüm dışa aktarmalar | `/#/passage`, `/#/fleet`, `/#/worldmonitor`, `/#/agencies`, `/#/manifests`, `/#/executive`, `/#/market`, `/#/vault`, `/#/assistant` | Tümü eksiksiz korundu; masaüstünde 3-başlık sol menü, mobilde 4 alt sekme + 2-dokunuş alt şeridi, her yerde `Hızlı git` (`Ctrl+K`) | <= 2 | Evet |

## 2. Görev 12 (Tauri 2) ve Görev 24 (Kaptan Ses Modu) Ortak Bileşen Sözleşmesi

- **`src/components/bridge/BridgeNightModeView.tsx`:**
  - Tek başına dışa aktarılan yeniden kullanılabilir bileşendir; Görev 12 (`apps/desktop/`) aynı bileşeni doğrudan içe aktarır.
  - Görev 12 native pencere kancaları hazır: `isNativeDesktop`, `alwaysOnTop`, `onToggleAlwaysOnTop`.
  - Görev 24 Kaptan Ses Modu yuvası hazır: `captainVoiceSlot` (`data-testid="bridge-night-voice-slot"`).
  - `BRIDGE_NIGHT_AIRGAP_INVARIANT` (`src/theme/bridgeNightMode.ts`): `connectsToEcdis: false`, `connectsToShipNmeaNetwork: false`, `connectsToOtNetwork: false`, `standard: 'IACS UR E26/E27'`.
- **`src/components/navigation/MobileBottomTabBar.tsx`:**
  - Görev 12 Android/mobil derlemesi aynı 4-sekme bileşenini (`Filo / Sefer / Çekirdek / Şirket`) ve aynı `computeMenuBadges` rozet motorunu doğrudan yeniden kullanır.

## 3. Korunan Değişmezler

- `public/brand/caelus-logo.svg` bayt-özdeş kaldı (`SHA-256`: `fa306955bd197c650ff1a8714579b8866f62b961c21b9998db68f629b378c416`).
- `readAccessibilityPrefs()` dönüş şekli geriye uyumlu korundu (`{ colorBlindSafe, largeText }`).
- Ana giriş paketi `dist/assets/index-*.js <= 250.00 KB` gzip bütçesi içinde kalır (`CommandPaletteOS`, `UniversalDropOverlay`, `BulletinMiniPlayer`, `MobileBottomTabBar`, `BridgeNightModeView` ve `tz-lookup` ayrı gecikmeli parçalardadır).
- Tüm yeni arayüz metinleri 4 dilde (`tr`, `en`, `el`, `fr`) %100 denktir; İngilizce ekranlarda sıfır Türkçe karakter sızıntısı ve sıfır yasaklı ifade vardır.
