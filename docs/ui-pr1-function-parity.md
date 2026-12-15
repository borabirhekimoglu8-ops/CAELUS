# Task 11 PR 1 (`new_menu`) — Before → After Function Parity & Location Table

Zero functions, routes, drawers, forms, or exports were deleted. Every legacy capability remains reachable in **<= 2 clicks** or via **"Hızlı git"** (`Ctrl+K`).

| Legacy Surface (Before) | Legacy Route / Test ID | New Location (After — `Filo / Sefer / Şirket`) | Clicks | Hızlı git (`Ctrl+K`) |
|---|---|---|---:|---|
| Planla › Sefer ve Harita | `/#/passage` · `primary-rail-globe` | **Filo** › Harita & Deniz Sahnesi | 1 | Yes |
| Planla › Filo Stüdyosu (3B İkiz / GLB / USDZ) | `/#/fleet` · `primary-rail-fleet` | **Filo** › Gemiler & 3B İkiz | 1 | Yes |
| İzle › Boğazlar & Küresel İzleme / CAELUS Ağı | `/#/worldmonitor`, `/#/straits`, `/#/network` · `primary-rail-worldmonitor` | **Filo** › Boğazlar & Deniz İzleme | 1 | Yes |
| Limanlar › Liman, Acente & Otoriteler / RFQ Pazaryeri / Gelen Kutusu | `/#/agencies`, `/#/marketplace`, `/#/inbox` · `primary-rail-ports_authorities` | **Sefer** › Liman, Acente & Otoriteler | 1 | Yes |
| Limanlar › Manifesto ve Ticaret | `/#/manifests` · `primary-rail-manifests_commercial` | **Sefer** › Yük, Manifesto & Sefer Akışı | 1 | Yes |
| Raporlar › Yönetici ve Finans | `/#/executive` · `primary-rail-executive_finance` | **Şirket** › Yönetim & Finans + Her ekranda **Dışa aktar** | 1 | Yes |
| İzle › Piyasa ve Navlun Bülteni | `/#/market` · `primary-rail-market_watch` | **Şirket** › Piyasa & Navlun | 1 | Yes |
| Raporlar › Kurumsal Hafıza & Yerel Kasa | `/#/vault` · `primary-rail-local_vault` | **Şirket** › Belgeler & Kasa (arka planda CAELUS Çekirdek belleği) | 1 | Yes |
| Laboratuvar (LAB) › CAELUS Çekirdek & v7 | `/#/assistant`, `/#/core`, `/#/v7` · `primary-rail-assistant` | Menü üstü **CAELUS Çekirdek** arama kutusu + tek tık giriş | 1 | Yes |
| Raporlar Bölümü (Beyaz A4 PDF, Otorite Gizli Çıktısı, 5 Satır Özet, GLB/USDZ, İmzalı SBOM) | `screen-export-btn` | Her ekranda üst bar **"Dışa aktar"** menüsü | 2 | Yes |
| `CTRL+K` Komut Paleti | `topbar-cmd-os-btn` · `Ctrl+K` | Üst bar & menü üstü **"Hızlı git"** (`Ctrl+K`) | 1 | Yes |
| Araçlar › Gündüz / Alacakaranlık / Gece & Siyah-Beyaz | `topbar-tools-drawer-btn` · `topbar-lighting-selector` | **Ayarlar** › Görünüm & Erişilebilirlik (+ Renk Körü Dostu & Büyük Metin) | 2 | Yes |
| Üst Bar `Local Mode` / `LAB` / VRAM-FPS / Airgap / Forensic HUD / Z3 | `settings-diagnostics-section` · `topbar-vram-fps-pill` | **Ayarlar › Tanılama** | 2 | Yes |
| 15 Operasyonel Modül (`M01–M15`) ve 18 Sefer Çekmecesi (`PassageDrawerId`) | `v6-module-card-M01..M15` | Filo / Sefer / Şirket çalışma alanları + **Hızlı git** | 2 | Yes |
| Seçili Gemi Sertifika / Rota / 3B İkiz geçişleri | `rail-selected-ship-context` | Menü üstü Seçili Gemi bağlam bloğu (`Sertifikalar / Rota / İkiz`) | 1 | Yes |
