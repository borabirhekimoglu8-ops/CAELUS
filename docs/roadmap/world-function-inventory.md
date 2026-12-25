# Function inventory before the One World work (Phase 0.3)

Taken from `main` 89b3b99 on 21 December 2026. This is the acceptance list for "nothing was deleted": every row must still be reachable in at most 2 clicks or Ctrl+K at Phase 5.
It is read from the source code, not clicked through by hand. Cards and tabs inside each home screen (Bugün, fleet studio, marketplace, straits, market watch, vault, core) are covered by the test id list, not row by row. Every static and templated `data-testid` is listed in [world-testid-inventory.md](world-testid-inventory.md).

## 1. Menu and global surfaces (22 rows, from `menuModel.ts` MENU_PARITY_MAP)

| id | surface | route or test id | reached today | clicks |
|---|---|---|---|---|
| domain-globe | Planla › Sefer ve Harita | `/#/passage · primary-rail-globe` | Filo › Harita & Deniz Sahnesi | 1 |
| domain-fleet | Planla › Filo Stüdyosu (3B İkiz / GLB / USDZ) | `/#/fleet · primary-rail-fleet` | Filo › Gemiler & 3B İkiz | 1 |
| domain-worldmonitor | İzle › Boğazlar & Küresel İzleme / CAELUS Ağı | `/#/worldmonitor · primary-rail-worldmonitor` | Filo › Boğazlar & Deniz İzleme | 1 |
| domain-ports | Limanlar › Liman, Acente & Otoriteler / RFQ Pazaryeri / Gelen Kutusu | `/#/agencies · primary-rail-ports_authorities` | Sefer › Liman, Acente & Otoriteler | 1 |
| domain-manifests | Limanlar › Manifesto ve Ticaret | `/#/manifests · primary-rail-manifests_commercial` | Sefer › Yük, Manifesto & Sefer Akışı | 1 |
| domain-executive | Raporlar › Yönetici ve Finans | `/#/executive · primary-rail-executive_finance` | Şirket › Yönetim & Finans + Her ekranda Dışa aktar | 1 |
| domain-market | İzle › Piyasa ve Navlun | `/#/market · primary-rail-market_watch` | Şirket › Piyasa & Navlun | 1 |
| domain-vault | Raporlar › Kurumsal Hafıza & Yerel Kasa | `/#/vault · primary-rail-local_vault` | Şirket › Belgeler & Kasa (arka planda Çekirdek belleği) | 1 |
| domain-core | Laboratuvar (LAB) › CAELUS Çekirdek & v7 | `/#/assistant · primary-rail-assistant` | Menü Üstü CAELUS Çekirdek Arama + Doğrudan Giriş | 1 |
| exports-all | Raporlar Bölümü (A4 PDF, Otorite Çıktısı, 5 Satır, GLB/USDZ, SBOM) | `screen-export-btn` | Her Ekranda Üst Bar "Dışa aktar" Menüsü | 2 |
| quick-jump | CTRL+K Komut Paleti | `topbar-cmd-os-btn · Ctrl+K` | Üst Bar & Menü Üstü "Hızlı git" (Ctrl+K) | 1 |
| settings-theme | Araçlar › Gündüz/Alacakaranlık/Gece & Siyah-Beyaz | `topbar-tools-drawer-btn · topbar-lighting-selector` | Ayarlar › Görünüm & Erişilebilirlik (+ Renk Körü / Büyük Metin) | 2 |
| settings-diagnostics | Üst Bar Local Mode / LAB / VRAM-FPS / Airgap / Forensic HUD / Z3 | `settings-diagnostics-section · topbar-vram-fps-pill` | Ayarlar › Tanılama | 2 |
| modules-m01-m15 | 15 Operasyonel Modül (M01–M15) ve 18 Sefer Çekmecesi | `v6-module-card-M01..M15 · PassageDrawerId` | Filo/Sefer/Şirket Çalışma Alanları + Hızlı git | 2 |
| ship-shortcuts | Seçili Gemi Sertifika / Rota / İkiz Geçişleri | `rail-selected-ship-context` | Menü Üstü Seçili Gemi Bağlam Bloğu (Sertifikalar / Rota / İkiz) | 1 |
| mobile-bottom-tabs | Mobil Gezinme (Filo / Sefer / Çekirdek / Şirket) | `mobile-bottom-tab-bar · mobile-heading-subbar` | Alt Sekme Çubuğu (Filo / Sefer / Çekirdek / Şirket) + 2-Dokunuş Alt Şeridi | 2 |
| bridge-night-mode | Köprüüstü Gece Görüşü (Kırmızı Işık / Otomatik Karartma / Tam Ekran) | `settings-bridge-night-btn · bridge-night-mode-overlay` | Ayarlar › Köprü Gece + Hızlı git (Ctrl+K) — ECDIS/OT bağlantısız ortak bileşen | 2 |
| regional-user-prefs | Dil, Birimler, Saat Dilimi & Para Birimi Tercihleri | `settings-regional-prefs · port-units` | Ayarlar › Bölge & Birimler (Tüm ekranlarda senkronize, sahte kur yok) | 2 |
| k7-notary | K7 Faz 6 › Deniz Noteri (Liman Uğrağı Zaman Çizelgesi & Mühür) | `#/notary · primary-rail-notary` | Sefer › Deniz Noteri + Hızlı git (Ctrl+K) | 2 |
| k7-notary-verify | K7 Faz 6 › Hesapsız Mühür Doğrulama (Çevrimdışı Ed25519) | `#/notary/verify · primary-rail-notary_verify` | Şirket › Mühür Doğrulama + Hızlı git (Ctrl+K) | 2 |
| k7-wait-killer | K7 Faz 7 › Bekleme Katili (Demirde Bekleme & Hız Penceresi) | `#/wait-killer · primary-rail-wait_killer` | Sefer › Bekleme Katili + Hızlı git (Ctrl+K) | 2 |
| k7-negotiation-room | K7 Faz 9 › İki Taraf, Tek Oda (İkili Müzakere Odası) | `#/agencies?tab=negotiation · primary-rail-negotiation_room` | Sefer › İki Taraf, Tek Oda + Hızlı git (Ctrl+K) | 2 |

## 2. Hash routes (15 in the table, plus `/#/passage`, `/#/dossier`, `/#/demo`, `/#/vitrin/<address>`, `/#/notary`, `/#/notary/verify`, `/#/wait-killer`, `/#/agencies?tab=negotiation`)

| route | home tab |
|---|---|
| `/#/` | passage |
| `/#/fleet` | fleet_studio |
| `/#/agencies` | agencies |
| `/#/marketplace` | agencies |
| `/#/inbox` | agencies |
| `/#/manifests` | manifests |
| `/#/executive` | executive |
| `/#/worldmonitor` | worldmonitor |
| `/#/straits` | worldmonitor |
| `/#/network` | worldmonitor |
| `/#/market` | market_watch |
| `/#/vault` | gbrain |
| `/#/assistant` | assistant |
| `/#/core` | assistant |
| `/#/v7` | assistant |

## 3. Operational modules and passage drawers (15 + wave 2 hub, correspondence, deck logbook)

Reached from the home hub module cards, the passage left rail (`rail-btn-*`), the module rail buttons and Ctrl+K.

| code | drawer id | title |
|---|---|---|
| M01 | route_safety | Rota, UKC ve What-If Senaryoları |
| M02 | commercial_class | Ticari Satış, Fiyatlama ve 6 Kanal |
| M03 | agents_competitors | Liman Acenteleri ve Rakip Analizi |
| M04 | operations_ports | Liman Operasyonu ve Rıhtım |
| M05 | port_dossier | Liman Ziyareti Dosyası (FAL 1–7) |
| M06 | class_fleet | Klas, Sertifika ve Filo Uyumu |
| M07 | suppliers_legal | Tedarikçi, Otorite ve Hukuk Masası |
| M08 | finance_cash | 52 Haftalık Nakit Akışı ve NPV/IRR |
| M09 | crew_stcw | Mürettebat STCW ve Dinlenme Saatleri |
| M10 | season_calendar | Sezonluk Doluluk ve Ek Sefer |
| M11 | fleet_investment | Filo Yatırımı ve Dönüşüm Analizi |
| M12 | network_strategy | Hat Ağı ve Filo Stratejisi |
| M13 | emergency_cards | Köprüüstü Acil Durum Kartları |
| M14 | notebook | Yerel Bilgi Defteri ve Kaynaklar |
| M15 | executive_report | Yönetici Raporu ve Kurul Paketi |
| — | deck_logbook | Güverte jurnali |
| — | correspondence | Yazışma ve çeviri |
| — | autonomous_wave2 | Otonom operasyonlar merkezi |

## 4. Module sub-screens (36)

| module | screen id | title | file |
|---|---|---|---|
| class_fleet | iacs | IACS Klas Kuruluşları | `src/screens/classFleet/index.ts` |
| class_fleet | certs | Sertifika Takvimi (90/60/30) | `src/screens/classFleet/index.ts` |
| class_fleet | pi | P&I Teminat Panosu | `src/screens/classFleet/index.ts` |
| class_fleet | drydock | Havuzlama ve Bakım Bütçesi | `src/screens/classFleet/index.ts` |
| class_fleet | fit | Gemi–Liman Uyum Matrisi | `src/screens/classFleet/index.ts` |
| commercial_class | pricing | Dinamik Bilet ve Navlun Fiyatlama (3–5 Kademe) | `src/screens/commercial/index.ts` |
| commercial_class | campaign | Kampanya ve İndirim Simülatörü | `src/screens/commercial/index.ts` |
| commercial_class | allotment | Acente ve OTA Kontenjan Yönetimi | `src/screens/commercial/index.ts` |
| commercial_class | segments | Yolcu Segmentasyon Panosu | `src/screens/commercial/index.ts` |
| commercial_class | onboard | Gemi İçi Yan Gelir (RevPAX) Optimizatörü | `src/screens/commercial/index.ts` |
| route_safety | whatif | Canlı What-If Kaydırıcıları | `src/screens/commercial/index.ts` |
| route_safety | split | Yan Yana Senaryo Kıyaslama (A/B) | `src/screens/commercial/index.ts` |
| agents_competitors | goldenslot | Rakip Tarife ve Altın Slot Matrisi | `src/screens/commercial/index.ts` |
| executive_report | board_pack | CAELUS Logolu Kurul Sunumu Paketi (PDF + HTML + .xlsx) | `src/screens/executive/index.ts` |
| finance_cash | cashflow | 52 Haftalık Nakit Akışı ve İşletme Sermayesi Şelalesi | `src/screens/financeCrewSeason/index.ts` |
| crew_stcw | matrix | Mürettebat STCW Sertifika ve Denizde Hizmet Matrisi | `src/screens/financeCrewSeason/index.ts` |
| season_calendar | heatmap | 365 Günlük Sezonluk Doluluk ve Ek Sefer Isı Haritası | `src/screens/financeCrewSeason/index.ts` |
| operations_ports | turnaround | Liman Dönüş ve Pasaport / Kapıda Vize Kuyruğu | `src/screens/operations/index.ts` |
| operations_ports | schedule | Çakışmasız Sefer Tarifesi | `src/screens/operations/index.ts` |
| operations_ports | pda_fda | Proforma / Final Liman Masrafı (PDA/FDA) | `src/screens/operations/index.ts` |
| operations_ports | diversion | Kriz ve Alternatif Liman (Diversion) | `src/screens/operations/index.ts` |
| operations_ports | laytime | Laytime ve Sürastarya (Demurrage) Masası | `src/screens/operations/index.ts` |
| operations_ports | nmea_bridge | Köprüüstü NMEA 0183 / 2000 ve AIS Anomali Denetimi | `src/screens/operations/index.ts` |
| port_dossier | dossier | Liman Ziyareti Dosyası (FAL 1–7 + PDA) | `src/screens/operations/index.ts` |
| suppliers_legal | quotes | Tedarikçi Teklif Kıyaslama ve Performans Karnesi | `src/screens/suppliersLegal/index.ts` |
| suppliers_legal | authorities | Liman Otoriteleri Dizini (TR / GR) | `src/screens/suppliersLegal/index.ts` |
| suppliers_legal | desk | 4 Dilde Resmi Yazışma ve Hukuki Yanıt Masası | `src/screens/suppliersLegal/index.ts` |
| emergency_cards | cards | SOPEP, SAR ve LOF Acil Eylem Kartları | `src/screens/wave2Emergency/index.ts` |
| executive_report | nato_dataroom | Veri Odası | `src/screens/wave2Exports/index.ts` |
| finance_cash | hedge | Çoklu Kur (EUR / USD / TRY) Duyarlılığı ve Doğal Hedge | `src/screens/wave2FinanceRisk/index.ts` |
| finance_cash | autopsy | Sefer Sonrası Kâr-Zarar Otopsisi (Varyans Şelalesi) | `src/screens/wave2FinanceRisk/index.ts` |
| fleet_investment | studio | 10 Yıllık Alım / Kiralama / Yeni İnşa (NPV–IRR) | `src/screens/wave2FinanceStudio/index.ts` |
| fleet_investment | valuation | S&P İkinci El Değerleme (Charter-Free / Attached) | `src/screens/wave2FinanceStudio/index.ts` |
| fleet_investment | shock | Bileşik Şok, Monte Carlo (P10/P50/P90) ve CII 2026–2035 | `src/screens/wave2FinanceStudio/index.ts` |
| network_strategy | hub | Hub-and-Spoke Aktarma Ağı Tasarımcısı | `src/screens/wave2Strategy/index.ts` |
| network_strategy | nash | Nash Dengesi Rekabet Matrisi | `src/screens/wave2Strategy/index.ts` |

## 5. Vision modules (50, from `src/modules/registry.ts`)

| id | code | title | slot |
|---|---|---|---|
| M41 | WRK-FOLDER | Senaryo Klasörü ve Aktif Plan Seçici | global_chrome |
| M48 | WRK-LOCK | Plan Kilidi Koruması | global_chrome |
| M47 | WRK-ROLE | Operasyonel Rol Profili Seçici | global_chrome |
| M46 | WRK-SHARE5 | Tek Tıkla 5 Satırlık Yönetici Özeti | global_chrome |
| M44 | WRK-VOICE | Yerel Çevrimdışı Sesli Güverte Notu | global_chrome |
| M42 | WRK-NOTES | Ekip Karar Notları Çekmecesi | global_chrome |
| M43 | WRK-60S | Sabah 60 Saniye Operasyon Özeti | global_chrome |
| M49 | WRK-GUIDE | 4 Adımlı Hızlı Başlangıç Rehberi | global_chrome |
| M50 | WRK-CALM | Sakin Durum Onay Bandı | global_chrome |
| M11 | BRG-STCW | STCW Mürettebat Yorgunluk ve Vardiya Dengesi | globe_bridge_inspector |
| M12 | BRG-WIND | Liman Rüzgârı Yanaşma Zorluk Riski | globe_bridge_inspector |
| M13 | BRG-FOG | Görüş Mesafesi ve COLREG Kural 19 Şeridi | globe_bridge_inspector |
| M14 | BRG-BUNKER | Yakıt İkmal Zamanlayıcısı | globe_bridge_inspector |
| M15 | BRG-MEMO | Kaptan Liman Hafıza Defteri | globe_bridge_inspector |
| M16 | BRG-SAR | Dinamik MRCC & VHF Kanal 16 Acil Kartı | globe_bridge_inspector |
| M17 | BRG-ALT | Ağır Hava Emniyet Hızı ve Alternatif Plan | globe_bridge_inspector |
| M18 | BRG-DOCK | Klas Sörvey ve Yıllık Havuzlama Bütçesi | globe_bridge_inspector |
| M19 | BRG-NIGHT | Gece Seyri Etkin UKC Emniyet Marjı | globe_bridge_inspector |
| M20 | BRG-DOCS | Liman Başkanlığı IMO FAL 1–7 Evrak Paketi | globe_bridge_inspector |
| M31 | AUTH-SHARE | Liman Paylaşım Dosyası (Gizlenmiş Çıktı) | ports_authorities |
| M32 | AUTH-AGENCY | Acente Performans Karnesi | ports_authorities |
| M33 | AUTH-BORDER | Gümrük ve Pasaport Gişe Kuyruk Tahmini | ports_authorities |
| M34 | AUTH-TZ | İki Ülke Arası Saat ve Tatil Takvimi | ports_authorities |
| M35 | AUTH-DUES | Liman Harçları Karşılaştırma Tablosu | ports_authorities |
| M36 | AUTH-EVENTS | Bölgesel Etkinlik ve Festival İşaretçisi | ports_authorities |
| M37 | AUTH-MUNI | Belediye ve Yerel Yönetim PAX Brifingi | ports_authorities |
| M38 | AUTH-CONTRACT | Acente Sözleşme Bitiş Takipçisi | ports_authorities |
| M39 | AUTH-LANG | Dört Dilli Yolcu Tarifesi Çıktısı | ports_authorities |
| M40 | AUTH-SUPPLY | Liman İkmal ve Asgari Su Derinliği Notları | ports_authorities |
| M05 | PAX-WALK | Liman İçi Yürüme ve Dönüş Süresi | ports_authorities |
| M01 | PAX-VIEW | Gemi İçi Yolcu Konfor Endeksi | manifests_commercial |
| M02 | PAX-SENIOR | Aile ve Yaşlı Yolcu Konfor Notu | manifests_commercial |
| M03 | PAX-VALUE | Bilet Fiyatı Değer Kartı | manifests_commercial |
| M04 | PAX-SUN | Sefer Saati Güneş ve Manzara Profili | manifests_commercial |
| M06 | PAX-GROUP | Grup ve Tur Operatörü Teklif Kartı | manifests_commercial |
| M07 | PAX-HEAT | Koltuk Doluluk Isı Haritası | manifests_commercial |
| M08 | PAX-REFUND | Yolcu İptal ve İade Duyarlılığı | manifests_commercial |
| M09 | PAX-LOAD | Bagaj ve Araç Yükleme Süresi | manifests_commercial |
| M10 | PAX-SEASON | Sezon Açılış ve Kapanış Geri Sayımı | manifests_commercial |
| M21 | EXEC-LOAN | Banka Kredisi ve Yatırım Ödeme Planı | executive_finance |
| M22 | EXEC-SPLIT | Ortaklık Paylaşım Simülatörü | executive_finance |
| M23 | EXEC-90D | İlk 90 Gün Nakit İhtiyacı Kartı | executive_finance |
| M24 | EXEC-BEP | Kira vs Satın Alma Başabaş Noktası | executive_finance |
| M25 | EXEC-A4 | Yatırımcı Tek Sayfalık Özet (White A4) | executive_finance |
| M26 | EXEC-FX | %15 Yakıt / Kur Şoku FAVÖK Kalkanı | executive_finance |
| M27 | EXEC-LAUNCH | Yeni Hat Açılış Maliyeti Listesi | executive_finance |
| M28 | EXEC-FLEET | Filo Büyütme Yol Haritası | executive_finance |
| M29 | EXEC-PI | H&M + P&I Sigorta Maliyet Referansı | executive_finance |
| M30 | EXEC-GOAL | Yıl Sonu Net Gelir Hedef Takipçisi | executive_finance |
| M45 | WRK-DIFF | Planlanan vs Gerçekleşen Sefer CSV Sapması | executive_finance |

## 6. Ctrl+K palette

Searches ports, registry ships, vision modules and local vault records. Quick actions (11): `open_trsef_grsmi`, `toggle_plan_lock`, `copy_5line_summary`, `print_white_a4`, `print_redacted_authority`, `cycle_language`, `lighting_auto`, `lighting_day`, `lighting_dusk`, `lighting_night`, `toggle_bridge_night_mode`.

## 7. Top bar controls (43)

`caelus-header-brand`, `diagnostics-flags-summary`, `diagnostics-z3-status`, `header-caelus-logo`, `header-hierarchy-breadcrumb`, `header-sacred-logo-halo`, `lighting-mode-*`, `module-slot-global_chrome`, `neon-top-telemetry-bar`, `offline-mode-toggle`, `settings-bridge-night-btn`, `settings-colorblind-toggle`, `settings-currency-select`, `settings-diagnostics-section`, `settings-language-select`, `settings-large-text-toggle`, `settings-persona-*`, `settings-persona-selector`, `settings-regional-prefs`, `settings-ship-bell-toggle`, `settings-timezone-select`, `settings-units-select`, `theme-mode-color`, `theme-mode-mono-dark`, `theme-mode-mono-light`, `topbar-airgap-badge`, `topbar-board-mode-btn`, `topbar-cmd-os-btn`, `topbar-compare-btn`, `topbar-corridor-code`, `topbar-crisis-btn`, `topbar-daemon-status-btn`, `topbar-forensic-hud-btn`, `topbar-freshness-badge`, `topbar-fuel-emissions-btn`, `topbar-lighting-selector`, `topbar-locale-switcher-btn`, `topbar-redaction-btn`, `topbar-route-alternatives-btn`, `topbar-secondary-workspace-bar`, `topbar-theme-selector`, `topbar-tools-drawer-btn`, `topbar-vram-fps-pill`

## 8. Exports, downloads and printing (24 files)

| file | test ids |
|---|---|
| `src/App.tsx` | — |
| `src/components/DeckLogbookDrawer.tsx` | `export-signed-logbook-btn` |
| `src/components/ExecutiveFeasibilityReportView.tsx` | — |
| `src/components/PassageSimulatorShell.tsx` | — |
| `src/components/VesselTechnicalGaCard.tsx` | `vessel-photo-downloading` |
| `src/components/agency/BimcoSofTallyView.tsx` | `sof-export-csv-btn`, `sof-export-json-btn` |
| `src/components/core/LocalModelCard.tsx` | `local-model-download` |
| `src/components/hud/SpatialAssistantOverlay.tsx` | `crisis-export-briefing-btn`, `executive-briefing-export-btn`, `executive-briefing-export-pdf-btn`, `spatial-export-menu`, `spatial-export-menu-btn` |
| `src/components/security/SystemSecurityAuditPanel.tsx` | `security-sbom-count-badge`, `security-sbom-download-cdx`, `security-sbom-download-sig`, `security-sbom-ed25519-badge`, `security-sbom-filter-input`, `security-sbom-gpl-badge`, `security-sbom-section` |
| `src/components/ui/ScreenExportMenu.tsx` | `export-action-a4`, `export-action-authority`, `export-action-sbom`, `export-action-studio3d`, `export-action-summary`, `screen-export-btn`, `screen-export-menu` |
| `src/contracts/fleetStudioIpc.ts` | — |
| `src/exports/download.ts` | — |
| `src/modules/authorities/index.tsx` | — |
| `src/modules/executive/index.tsx` | — |
| `src/naval/glbVaultStore.ts` | — |
| `src/screens/executive/BoardPackScreen.tsx` | `download-board-html`, `download-board-pdf`, `download-board-xlsx` |
| `src/screens/operations/DossierScreen.tsx` | `dossier-download-pdf`, `dossier-download-zip` |
| `src/screens/operations/shared.tsx` | — |
| `src/three/ShipStudio360.tsx` | `ship360-blueprint-btn`, `studio-glb-provenance` |
| `src/ui/exports/NatoQuadChartPdf.tsx` | `download-dataroom-btn`, `download-pitch-btn`, `download-quad-chart-btn` |
| `src/ui/marketing/B2BProposalKit.tsx` | `b2b-export-btn` |
| `src/ui/marketing/CampaignPosterBuilder.tsx` | `poster-export-pdf-btn`, `poster-export-svg-btn` |
| `src/ui/operations/LaytimeDemurrageDesk.tsx` | `laytime-pdf-download`, `laytime-pdf-msg`, `laytime-pdf-print` |
| `src/views/FleetStudio/FleetStudio3DRoom.tsx` | `studio-btn-download-usda-file`, `studio-btn-export-glb`, `studio-btn-export-usd`, `studio-btn-photo-glb-bridge`, `studio-glb-bridge-status`, `studio-glb-pack-btn`, `studio-glb-pack-input`, `studio-photo-glb-bridge-panel` |

## 9. Feature flags

Surfaces behind an off flag still count: they must survive. `new_menu` on, `ocean_intro` on, `core_model_next` on, `doc_drop_review` on, `sea_twin_beta` on, `sea_layers` off, `compare_mode` on, `saved_filters` on, `night_city_lights` on, `company_white_label` on, `route_alternatives` on, `public_showcase` on, `fleet_drafts` on, `ship_voice` on, `fuel_emissions` on, `ship_collab` on, `crisis_room` on, `agency_one_click` on, `photo_damage_note` off, `captain_voice` on, `ar_table` on, `scenario_simulator` on, `world_stage` on, `kahin` on, `horizon_frame` on, `horizon_next` on, `sentinel1_ghost_lights` off (merged in PR #378; stays `false` until owner sample/false-alarm review), `gnss_safety_warning` off (merged in PR #377; stays `false` until owner rollout approval). `weather_selfhost` is on in code. Default startup landing page stays `/` until owner real-phone speed check and written approval.

## 10. K6 World Screen Row-by-Row Parity & Day/Night Audit Matrix (25 December 2026)

Merged in `PR #378` (with K7 product surface menu & `Ctrl+K` wiring completed in Paket J) across `360×640`, `390×844`, and `1440×900` in both **day** and **bridge night (red/black)** modes. **Default startup landing page (`/`) was NOT changed to `#/world`** (gated on owner physical-phone speed check and written approval).

### 10.1 Global surfaces & menu parity (22 / 22 rows verified)

| id | inventory surface | reached from world screen (`#/world`) | clicks / shortcut | Back returns to world | K6 status |
|---|---|---|---|---|---|
| `domain-globe` | Planla › Sefer ve Harita | `Sefer` › `Rota planlayıcı` (`#/passage`) | 2 / `Ctrl+K` | Yes | Verified |
| `domain-fleet` | Planla › Filo Stüdyosu (3B İkiz / GLB / USDZ) | `Filo` › `Gemiler & 3B İkiz` (`#/fleet`) | 2 / `Ctrl+K` | Yes | Verified |
| `domain-worldmonitor` | İzle › Boğazlar & Küresel İzleme / CAELUS Ağı | `Filo` › `Boğazlar & Deniz İzleme` (`#/worldmonitor`) | 2 / `Ctrl+K` | Yes | Verified |
| `domain-ports` | Limanlar › Liman, Acente & Otoriteler / RFQ / Gelen Kutusu | `Sefer` › `Liman, Acente & Otoriteler` (`#/agencies`) + `PortSheet` tools | 2 / `Ctrl+K` | Yes | Verified |
| `domain-manifests` | Limanlar › Manifesto ve Ticaret | `Sefer` › `Yük, Manifesto & Sefer Akışı` (`#/manifests`) | 2 / `Ctrl+K` | Yes | Verified |
| `domain-executive` | Raporlar › Yönetici ve Finans | `Şirket` › `Yönetim & Finans` (`#/executive`) | 2 / `Ctrl+K` | Yes | Verified |
| `domain-market` | İzle › Piyasa ve Navlun | `Şirket` › `Piyasa & Navlun` (`#/market`) | 2 / `Ctrl+K` | Yes | Verified |
| `domain-vault` | Raporlar › Kurumsal Hafıza & Yerel Kasa | `Şirket` › `Belgeler & Kasa` (`#/vault`) | 2 / `Ctrl+K` | Yes | Verified |
| `domain-core` | CAELUS Çekirdek & v7 | Top bar `CAELUS Çekirdek` (`#/assistant`) / `Ask CAELUS` (`CoreSea`) | 1 / `Ctrl+K` | Yes / `Esc` | Verified |
| `exports-all` | Raporlar (A4 PDF, Otorite, 5 Satır, GLB/USDZ, SBOM) | `Şirket` › `Dışa aktar` (`#/work/exports`) (added in K6) | 2 / `Ctrl+K` | Yes | Fixed & Verified |
| `quick-jump` | CTRL+K Komut Paleti | `Ara / Search` button (`world-menu-search`) & `Ctrl+K` | 1 / `Ctrl+K` | `Esc` restores focus | Fixed & Verified |
| `settings-theme` | Görünüm & Erişilebilirlik (Gündüz/Alacakaranlık/Gece/SB) | `Şirket` › `Ayarlar` (`#/work/settings`) + in-world `world-stage-light` + `Ctrl+K` | 2 / `Ctrl+K` | Yes | Fixed & Verified |
| `settings-diagnostics` | Tanılama (Local Mode / LAB / Airgap / Z3 / SBOM) | `Şirket` › `Ayarlar` (`#/work/settings`) & `Ctrl+K` (`verification`, `data_status`) | 2 / `Ctrl+K` | Yes | Fixed & Verified |
| `modules-m01-m15` | 15 Operasyonel Modül (`M01`–`M15`) & 3 Ek Çekmece | `Ctrl+K` (`M01`..`M15`, `deck_logbook`, `correspondence`, `autonomous_wave2`) | `Ctrl+K` (1) | Yes | Verified |
| `ship-shortcuts` | Seçili Gemi Sertifika / Rota / İkiz Geçişleri | `ShipSheet` (`world-stage-ship-certificates`, `ShipRoute`, `world-stage-ship-page`) | 1 on ship stop | Yes (`goBack`) | Verified |
| `mobile-bottom-tabs` | Mobil Gezinme (`360×640`, `390×844`) | Slim top menu (`Filo`/`Sefer`/`Şirket`/`Search`, all `>= 44 px`, `<= 360 px` width) + bottom actions | 1–2 | Yes | Fixed & Verified |
| `bridge-night-mode` | Köprüüstü Gece Görüşü (Kırmızı / Siyah) | `world-stage-light` (`bridge`) + `Ctrl+K` (`toggle_bridge_night_mode`) + `Şirket` › `Ayarlar` | 1–2 / `Ctrl+K` | Yes | Fixed & Verified |
| `regional-user-prefs` | Dil, Birimler, Saat Dilimi & Para Birimi | `Şirket` › `Ayarlar` (`#/work/settings`) | 2 / `Ctrl+K` | Yes | Fixed & Verified |
| `k7-notary` | K7 Faz 6 › Deniz Noteri (`#/notary`) | `Sefer` › `Deniz Noteri` (`world-menu-notary`) + `Ctrl+K` & `HorizonFrame` `Sefer` menu | 2 / `Ctrl+K` | Yes | Wired & Verified |
| `k7-notary-verify` | K7 Faz 6 › Mühür Doğrulama (`#/notary/verify`) | `Şirket` › `Mühür Doğrulama` (`world-menu-notary_verify`) + `Ctrl+K` & `HorizonFrame` `Şirket` menu | 2 / `Ctrl+K` | Yes | Wired & Verified |
| `k7-wait-killer` | K7 Faz 7 › Bekleme Katili (`#/wait-killer`) | `Sefer` › `Bekleme Katili` (`world-menu-wait_killer`) + `Ctrl+K` & `HorizonFrame` `Sefer` menu | 2 / `Ctrl+K` | Yes | Wired & Verified |
| `k7-negotiation-room` | K7 Faz 9 › İki Taraf, Tek Oda (`#/agencies?tab=negotiation`) | `Sefer` › `İki Taraf, Tek Oda` (`world-menu-negotiation_room`) + `Ctrl+K` & `HorizonFrame` `Sefer` menu | 2 / `Ctrl+K` | Yes | Wired & Verified |

### 10.2 Remaining inventory sections (2–9) parity summary

- **Section 2 (15 hash routes + `#/work/*`):** All 15 hash routes and promoted Horizon `#/work/<id>` screens remain intact; `WorldMenu` `Ctrl+K` indexes all 9 primary domains, all 15 `M01`–`M15` modules, 3 extra drawers, 17 promoted work/parity links (including `settings`, `exports`, `verification`, `data_status`, `fuel_emissions`, `route_alternatives`, `compare`, `gauges`, `port_agents`, `marketplace`, `voyage_start`, `company_team`, `field_mode`, `guided_demo`, `how_it_works`, `design_system`, and `open_trsef_grsmi` without making it default).
- **Sections 3 & 4 (18 operational modules/drawers & 36 sub-screens):** Every module opens directly via `Ctrl+K` (`#/passage?module=<id>` → promoted Horizon `ModulePage`) with all 36 sub-screens preserved and browser Back returning cleanly to `#/world`.
- **Section 5 (50 vision modules `M01`–`M50`):** Reachable via `Ctrl+K` (`gauges` → `#/work/gauges`, `port_agents` → `#/work/port_agents`, `executive`, `manifests`).
- **Section 6 (Ctrl+K quick actions):** Ships, ports, screens, modules, `open_trsef_grsmi`, and in-world lighting switches (`lighting_auto`, `lighting_day`, `lighting_dusk`, `lighting_night`, `toggle_bridge_night_mode`) all work directly from `Ctrl+K`; export & print actions are 1 click inside `#/work/exports` (`Ctrl+K` → `exports`).
- **Sections 7 & 8 (43 top-bar controls & 24 export surfaces):** All Horizon frame/work-page controls and all 24 export files remain untouched and reachable from the world via `Şirket` › `Ayarlar` / `Dışa aktar` or `Ctrl+K` (`<= 2 clicks`).
- **Section 9 (Feature flags):** All existing flags survive intact; `sentinel1_ghost_lights` added off-by-default (`false`).

### 10.3 Defects found & fixed during K6 audit

1. **Broken Back / emblem popstate (`src/world/camera/history.ts`):** Navigating or pressing Back to bare `#/world` previously returned `null` from `stopFromHash`, leaving users stuck on the ship/port stop. Fixed `onPop` to map bare `#/world` / `#/world/` back to the `planet` stop.
2. **Typography `< 14px` floor (`src/world/ui/TimeLever.tsx`, `src/world/ui/stage.css`):** Fixed `11px` labels in `TimeLever` and mobile `.ws-credit` to `14px`.
3. **Day & bridge night contrast (`src/world/ui/stage.css`, `src/world/light.ts`, `src/world/ui/ShipRoute.tsx`, `src/world/ui/HeightScale.tsx`, `src/world/layers/waves.ts`):** Hardened day `--sea-quiet` (`#2a3e4d`), `--sea-live` (`#00554f`), and bridge `--sea-quiet` (`#e86246`) to `>= 4.5:1`; repainted ship `hull`/`hull-line`/`hull-mark`/`mist`/`wakes` and `GhostLightPanel` layer for pure bridge red/black; initialized `createWaveLayer` with stored light so bridge mode never flashes a blue wave frame; switched `ShipRoute` Kâhin CTA to `--sea-act`/`--sea-on-act`; made `.ws-find` and `.ws-sea` respect bridge night mode.
4. **Keyboard focus traps & restoration (`src/world/ui/FindShip.tsx`, `src/world/ui/CoreSea.tsx`, `src/world/ui/WorldMenu.tsx`):** Added `Tab`/`Shift+Tab` focus trap inside `aria-modal="true"` dialogs and focus restoration on `Escape`/close.
5. **Short mobile viewport (`360×640`) clipping (`src/world/ui/stage.css`):** Increased mobile `.ws-panel` height cap (`min(56vh, calc(100vh - 116px))`) and bottom clearance (`44px`) so bottom action controls and `14px` attribution never clip or overlap on `360×640`.
