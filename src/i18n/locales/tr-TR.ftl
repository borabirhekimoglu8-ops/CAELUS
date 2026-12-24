# CAELUS OS — Turkish (tr-TR) Project Fluent Localization Bundle
# Zero-Missing Parity | WCAG AAA Corporate Maritime Terminology

# --- Core Fail-Closed & Provenance ---
status-no-data = VERİ YOK
btn-provenance = KANIT
btn-close = KAPAT
btn-reset = SIFIRLA
btn-upload = DOSYA SEÇ
status-unselected = SEÇİLMEDİ
status-loading-module = MODÜL YÜKLENİYOR...
status-loading-drawer = ÇEKMECE YÜKLENİYOR...

# --- CARBON Typed Diagnostics (CaelusDiagnostic) ---
diag-fail-closed-data-missing = Henüz kontrol edilmiş yerel veri yok. Veri gelene kadar bir şey gösterilmez.
diag-z3-berth-loa-exceeded = Rıhtım boy limiti aşıldı ({ $port_unlocode }): IMO { $vessel_imo } ({ $vessel_loa_m } m > { $berth_max_loa_m } m).
diag-colreg-rule19-visibility = COLREG Kural 19 Sis Uyarısı: Görüş { $visibility_nm } NM (< { $threshold_nm } NM). Önerilen emniyet hızı: { $recommended_safe_speed_kn } kn.
diag-z3-ukc-insufficient = Karina altı açıklık (UKC) yetersiz ({ $corridor }): { $effective_ukc_m } m < { $required_ukc_m } m.
diag-z3-draft-exceeded = Su çekimi rıhtım derinliğini aşıyor ({ $port_unlocode }): { $vessel_draft_m } m > { $max_depth_m } m.
diag-z3-sat-cleared = Emniyet ve kıyı kısıtları doğrulandı ({ $corridor }).
diag-z3-unknown-rejected = Kısıt çözücü belirsiz yanıtı reddetti — güvenli kilit etkin.
diag-z3-ukc-below-minimum = { $port_unlocode } limanında etkin omurga altı açıklık ({ $effective_ukc_m } m), asgari emniyet sınırının ({ $required_min_ukc_m } m) altında.
diag-stcw-double-watch-required = STCW vardiya yorgunluk sınırı aşıldı ({ $daily_nav_hours } sa > { $stcw_limit_hours } sa): en az 2 köprüüstü vardiyası zorunludur.
diag-vault-hash-tamper-detected = KASA BÜTÜNLÜK İHLALİ ({ $record_id }): Beklenen özet { $expected_sha256 }, ölçülen { $actual_sha256 }. Sistem kilitlendi.
diag-lean4-proof-rejected = LEAN 4 KANIT REDDİ ({ $theorem_name }): Aday karar ({ $proposal_sha256 }) biçimsel çekirdek doğrulamasından geçemedi. Durum değişikliği engellendi.
diag-lean4-kernel-timeout = LEAN 4 ÇEKİRDEK ZAMAN AŞIMI ({ $theorem_name }): Kanıt denetimi { $timeout_ms } ms sınırını aştı. Fail-Closed kilidi devrede.
diag-crypto-signature-invalid = GEÇERSİZ KRİPTOGRAFİK İMZA ({ $record_id }): Merkle yüksekliği { $merkle_height } üzerinde F* Ed25519 doğrulaması başarısız oldu.
diag-tla-trace-invariant-breach = TLA+ İZ DEĞİŞMEZ İHLALİ ({ $invariant_name }): Adım { $state_step } biçimsel protokol belirtimini ihlal etti.
diag-spark-berth-ukc-rejected = ADA SPARK RIHTIM EMNİYET REDDİ (IMO { $vessel_imo }, { $port_unlocode }): Etkin UKC ({ $effective_ukc_mm } mm) veya boyutlar asgari sınırları ({ $min_ukc_mm } mm) sağlamıyor.
diag-spark-colreg19-rejected = ADA SPARK COLREG KURAL 19 REDDİ ({ $visibility_mnm } mNM): Sürat ({ $safe_speed_ckn } ckn), kısıtlı görüş sınırını (0.85 × { $rec_speed_ckn } ckn) aşıyor.
diag-spark-imo-checkdigit-invalid = ADA SPARK IMO KONTROL BASAMAĞI REDDİ ({ $imo_candidate }): Modulo-10 doğrulaması başarısız oldu.
diag-daemon-disconnected = YEREL MOTOR KAPALI
diag-daemon-connected = 127.0.0.1:8787 • { $transport } • { $count ->
    [one] 1 KAYIT
   *[other] { $count } KAYIT
}
diag-airgap-enforced = HAVA BOŞLUĞU
diag-airgap-open = AÇIK AĞ

# --- Persistent 48px Command Header & Breadcrumbs ---
header-region-aria = Üst Komuta ve Telemetri Şeridi
header-brand-wordmark = CAELUS
header-brand-tagline = DENİZCİLİK KOMUTA
header-corridor-label = KORİDOR
header-distance-label = MESAFE
header-imo-label = IMO
header-vram-title = GPU Bellek Hedefi: < { $target } MiB (Tavan { $budget } MiB) · Adli Denetim HUD aç/kapat
header-freshness-live = CANLI · { $age }
header-freshness-stale = ÖNBELLEK · { $age }
header-freshness-4d = 4B İZ · ÇEVRİMDIŞI
header-freshness-live-title = Canlı telemetri akışı
header-freshness-stale-title = Önbellek veya gecikmeli telemetri ({ $age })
header-freshness-4d-title = 4B çevrimdışı sefer izi modu
header-redaction-active = PERDE AÇIK
header-redaction-idle = SHIFT+P
header-redaction-title = Ticari Sırları Gizle (Shift+P)
header-board-mode = KURUL
header-board-title = Yönetim Kurulu Sunum Modu
header-hud-label = HUD
header-hud-title = Canlı Adli Denetim Göstergesi (FPS / Bellek / GPU / Ağ)
header-cmd-label = Hızlı git
header-cmd-title = Hızlı git (Ctrl+K)
header-daemon-aria = Yerel kasa servisi kaynak doğrulaması
header-lang-title = Arayüz ve Rapor Dili (TR / EN / EL / FR)
breadcrumb-aria = Liman ve Gemi Hiyerarşi Yolu
breadcrumb-port-authority = Liman Başkanlığı
breadcrumb-coastal-facility = Kıyı Tesisi
breadcrumb-berth = Rıhtım
breadcrumb-vessel = Gemi
breadcrumb-unassigned-authority = Henüz liman seçilmedi
breadcrumb-unassigned-facility = Terminal Bekleniyor
breadcrumb-unassigned-berth = Rıhtım Bekleniyor
breadcrumb-unassigned-vessel = Gemi seçilmedi

# --- Left Collapsible Navigation Rail (56px <-> 240px) ---
rail-aria = Ana Çalışma Alanı Gezinmesi
rail-expand = Kenar Çubuğunu Genişlet
rail-collapse = Kenar Çubuğunu Daralt
rail-more = Diğer
rail-section-plan = Planla
rail-section-watch = İzle
rail-section-ports = Limanlar
rail-section-reports = Raporlar
rail-section-lab = Laboratuvar
rail-domain-globe = 3B/4B Küre & Köprüüstü
rail-domain-fleet = Filo & 360° İnceleme
rail-domain-ports-authorities = Liman & Otoriteler
rail-domain-manifests-commercial = Manifesto & Ticaret
rail-domain-executive-finance = Yönetici & Finans
rail-domain-local-vault = Yerel Kasa & CAELUS Çekirdek

# --- Role Profiles (M47) ---
role-group-aria = Operasyonel Rol Profili
role-executive = Yönetici
role-bridge = Operasyon / Kaptan
role-compliance = Uyum / Klas

# --- Slot Headings & Contextual Inspector Drawer ---
slot-show-all-roles = Tüm Rolleri Göster ({ $visible }/{ $total })
slot-role-filtered = Rol Filtresi: { $role } ({ $visible }/{ $total })
slot-chrome-title = Global Komuta ve Çalışma Alanı
slot-bridge-inspector-title = Köprüüstü Denetim Çekmecesi
slot-bridge-inspector-toggle = Köprüüstü Denetleyici
slot-bridge-inspector-resize-aria = Sağ denetleyici genişliğini ayarla
slot-ports-title = Liman, Acente ve Resmî Kurum Modülleri
slot-ports-subtitle = Aktif UN/LOCODE liman çiftine bağlı gümrük, harç, acente ve sözleşme takibi
slot-manifests-title = Manifesto, Yolcu ve Ticari Operasyon Modülleri
slot-manifests-subtitle = Aktif sefer manifestosu, konfor, doluluk ve gelir metrikleri
slot-executive-title = Yönetici, Finans ve Filo Fizibilite Modülleri
slot-executive-subtitle = Yatırım kârı, nakit tamponu, sapma analizi, tornado hassasiyeti ve A/B gemi kıyası
slot-vault-title = Kurumsal Hafıza, Yerel Kasa ve CAELUS Çekirdek

# --- Provenance Popover ---
prov-dialog-aria = Kaynak Doğrulama ve Veri Soy Ağacı
prov-seal-heading = KAYNAK MÜHRÜ • { $tier }
prov-status-label = DURUM
prov-status-fresh = TAZE (DOĞRULANMIŞ)
prov-status-stale = BAYAT (TTL AŞILDI)
prov-uri-label = URI
prov-utc-label = UTC
prov-sha-label = SHA-256
prov-lineage-heading = FORMÜL SOY AĞACI

# --- Command Palette OS (Ctrl+K Fuzzy Search) ---
cmd-dialog-aria = CAELUS Komut Paleti
cmd-search-aria = Liman, gemi, modül veya eylem ara
cmd-search-placeholder = Liman, gemi (IMO) ya da ekran ara (Ctrl+K)
cmd-airgap-btn = HAVA BOŞLUĞU: { $state }
cmd-airgap-locked = KİLİTLİ
cmd-airgap-open = AÇIK
cmd-privacy-btn = GİZLİLİK PERDESİ (SHIFT+P)
cmd-close-btn = KAPAT (ESC)
cmd-section-modules = OPERASYONEL MODÜLLER (M01–M50)
cmd-section-ports = LİMANLAR (UN/LOCODE)
cmd-section-vessels = SİCİLLİ GEMİLER (IMO)
cmd-section-actions = HIZLI EYLEMLER
cmd-section-vault = YEREL KASA KAYITLARI
cmd-daemon-unreachable = Yerel CAELUS kasa servisi (127.0.0.1:8787) erişilemiyor — yerel dizin etkin.
cmd-no-results = Eşleşen liman, IMO, modül veya kasa kaydı bulunamadı.
cmd-action-lock-toggle = Plan Kilidini Değiştir (M48)
cmd-action-copy-5line = 5 Satırlık Özeti Kopyala (M46)
cmd-action-print-a4 = White A4 Yönetici Özeti Yazdır (M25)
cmd-action-print-auth = Gizlenmiş Teknik Liman Dosyası Yazdır (M31)
cmd-action-cycle-lang = Dili Değiştir (TR / EN / EL / FR)

# --- Local Offline File Dropzones (M38 & M45) ---
dropzone-m38-prompt = Acente sözleşme JSON veya PDF meta dosyasını sürükleyin ya da seçin
dropzone-m38-loaded = Yüklendi: { $filename } • Bitiş: { $expiry } • SLA: { $sla } gün
dropzone-m38-invalid = Geçersiz sözleşme dosyası — `expiryDateIso` (YYYY-MM-DD) içeren JSON/PDF meta verisi gerekli.
dropzone-m45-prompt = Gerçekleşen sefer CSV dosyasını sürükleyin ya da seçin
dropzone-m45-loaded = Yüklendi: { $filename } • { $rows } sefer satırı • Ort. sapma: { $variance }%
dropzone-m45-invalid = Geçersiz sefer CSV dosyası — en az 1 sayısal sapma satırı gerekli.
dropzone-clear = TEMİZLE

# --- Charts (SensitivityTornadoChart & AbSplitComparePanel) ---
chart-tornado-title = Hassasiyet Tornado Grafiği (±%15 Şok)
chart-tornado-empty-title = HASSASİYET TORNADO GRAFİĞİ
chart-tornado-empty-hint = Hassasiyet analizi için kalkış/varış limanı ve gemi seçin.
chart-tornado-most-fragile = En kırılgan değişken
chart-tornado-base-margin = BAZ MARJ
chart-tornado-driver-load = Doluluk Oranı (±%15)
chart-tornado-driver-fare = Ortalama Bilet Tarifesi (±%15)
chart-tornado-driver-fuel = Yakıt Birim Fiyatı (±%15)
chart-tornado-driver-dues = Liman Harçları (±%15)
chart-tornado-driver-ets = EU ETS Karbon Maliyeti (±%15)
chart-ab-title = A/B Split Kıyas (İki Gemi Anlık Δ Farkı)
chart-ab-select-aria = Kıyaslanacak B Gemisi
chart-ab-select-placeholder = B Gemisi Seçin (IMO)...
chart-ab-col-metric = METRİK
chart-ab-col-delta = Δ (B − A)
chart-ab-row-draft = Su Çekimi (Draft)
chart-ab-row-pax = Yolcu Kapasitesi
chart-ab-row-duration = Tek Yön Süre
chart-ab-row-fuel = Tek Yön Yakıt Maliyeti

# --- Units ---
unit-score-100 = /100
unit-eur-nm = €/NM
unit-min = dk
unit-eur = €
unit-pct = %
unit-eur-day = €/gün
unit-days-yr = gün/yıl
unit-hours-day = saat/gün
unit-nm = NM
unit-days = gün
unit-records = kayıt
unit-vhf = VHF Ch
unit-kn = kn
unit-eur-yr = €/yıl
unit-m-ukc = m UKC
unit-fal = FAL Form
unit-pax-leg = PAX/sefer
unit-a4-page = A4 Sayfa
unit-eur-yr-risk = €/yıl risk
unit-pts-threshold = puan eşik
unit-eur-yr-net = €/yıl net
unit-m-loa = m LOA
unit-vault-rec = kasa kaydı
unit-jurisdictions = yargı alanı
unit-data-nodes = veri düğümü
unit-pax-day = PAX/gün
unit-langs = dil aktif
unit-m-depth = m derinlik
unit-scenarios = senaryo
unit-notes = not
unit-live-src = canlı kaynak
unit-pct-local = % yerel
unit-pct-var = % sapma
unit-lines = satır
unit-role-profiles = rol profili
unit-steps = adım
unit-line = satır
unit-locked = KİLİTLİ
unit-open = AÇIK

# --- 50 Vision Modules (M01–M50) ---
mod-m01-title = Gemi İçi Yolcu Konfor Endeksi
mod-m01-sub = Anlık dalga yüksekliği ve tekne boyuna bağlı konfor puanı
mod-m01-detail = Dalga { $wave } m • LOA { $loa } m
mod-m01-wait = Görmek için rota ve gemi seçin

mod-m02-title = Aile ve Yaşlı Yolcu Konfor Notu
mod-m02-sub = Hareket kısıtlı yolcular için ivme ve soluğan (-12p) değerlendirmesi
mod-m02-detail-calm = Sakin seyir profili
mod-m02-detail-assist = Ek salon desteği önerilir
mod-m02-wait = Gemi seçilmedi

mod-m03-title = Bilet Fiyatı Değer Kartı
mod-m03-sub = Deniz mili başına ortalama yolcu tarifesi kıyas ölçütü
mod-m03-detail = { $origin } → { $dest } ({ $dist } NM)
mod-m03-wait = UN/LOCODE koridoru seçilmedi

mod-m04-title = Sefer Saati Güneş ve Manzara Profili
mod-m04-sub = Tek yön seyir süresi ve dinamik koridor enlem profili
mod-m04-detail = Enlem { $lat1 }° → { $lat2 }°
mod-m04-wait = Koridor koordinatı yok

mod-m05-title = Liman İçi Yürüme ve Dönüş Süresi
mod-m05-sub = Turnaround penceresi içinde terminalden rıhtıma akış süresi
mod-m05-detail = { $origin } & { $dest } terminal çevrimi
mod-m05-wait = Liman verisi bekleniyor

mod-m06-title = Grup ve Tur Operatörü Teklif Kartı
mod-m06-sub = 30 kişilik tur grubu için %12 hacim indirimli referans kotasyon
mod-m06-detail = 30 PAX tek yön grup kotasyonu
mod-m06-wait = Görmek için rota ve gemi seçin

mod-m07-title = Koltuk Doluluk Isı Haritası
mod-m07-sub = Planlanan hedef doluluk ve başabaş eşik farkı
mod-m07-detail = Başabaş eşik: %{ $bep }
mod-m07-wait = Koridor hesaplanmadı

mod-m08-title = Yolcu İptal ve İade Duyarlılığı
mod-m08-sub = Hava veya program kaynaklı %6 iade duyarlılık rezervi
mod-m08-detail = Günlük brüt ciro üzerinden %6 iade marjı
mod-m08-wait = Ciro verisi yok

mod-m09-title = Bagaj ve Araç Yükleme Süresi
mod-m09-sub = Yolcu akışı ve Ro-Ro rampa durumuna göre biniş/iniş tahmini
mod-m09-detail-roro = Ro-Ro kapasite: { $cars } araç
mod-m09-detail-pax = Yalnızca yolcu (Ro-Ro rampa yok)
mod-m09-wait = Gemi seçilmedi

mod-m10-title = Sezon Açılış ve Kapanış Geri Sayımı
mod-m10-sub = Yıllık 215 operasyon günü üzerinden sezon yoğunluğu
mod-m10-detail = { $origin }-{ $dest } yıllık sefer takvimi
mod-m10-wait = Görmek için rota seçin

mod-m11-title = STCW Mürettebat Yorgunluk ve Vardiya Dengesi
mod-m11-sub = Günlük azami çalışma sınırına (>11 sa çift vardiya) göre seyir yükü
mod-m11-detail-ok = STCW 10 saat dinlenme uyumlu
mod-m11-detail-warn = Çift vardiya ekibi gerekli
mod-m11-wait = Sefer planı seçilmedi

mod-m12-title = Liman Rüzgârı Yanaşma Zorluk Riski
mod-m12-sub = Yanal rüzgâr ve dalga birleşik yanaşma zorluk skoru
mod-m12-detail = Rüzgâr { $wind } kn • Dalga { $wave } m
mod-m12-wait = Liman seçilmedi

mod-weather-unknown = Hava verisi yok
mod-m13-title = Görüş Mesafesi ve COLREG Kural 19 Şeridi
mod-m13-sub = Kısıtlı görüş eşiği (<2.0 NM) ve sis uyarısı takibi
mod-m13-detail-clear = Açık görüş — normal radar nöbeti
mod-m13-detail-fog = Kısıtlı görüş — radar + sis düdüğü
mod-m13-wait = Görmek için rota seçin

mod-m14-title = Yakıt İkmal Zamanlayıcısı
mod-m14-sub = Günlük yakıt tüketimine göre tahmini ikmal aralığı
mod-m14-detail = Tur başı tüketim: { $fuelKg } kg
mod-m14-wait = Yakıt profili yok

mod-m15-title = Kaptan Liman Hafıza Defteri
mod-m15-sub = Yerel kasaya bağlı doğrulanmış rıhtım ve yaklaşma notları
mod-m15-detail-ok = Kasa dizini: { $inbox }
mod-m15-wait = Yerel motor bağlı değil

mod-m16-title = Dinamik MRCC & VHF Kanal 16 Acil Kartı
mod-m16-sub = Kalkış/varış ülke çifti MRCC ve VHF Ch 16 hazırlığı
mod-m16-detail = Ülke çifti: { $c1 } ↔ { $c2 } MRCC
mod-m16-wait = Dinamik UN/LOCODE çifti bekleniyor

mod-m17-title = Ağır Hava Emniyet Hızı ve Alternatif Plan
mod-m17-sub = Hız düşürme (0.85x) ile yakıt ve dalga yükü azaltma eşiği
mod-m17-detail = Nominal { $nominal } kn → Emniyet hızı (-%15)
mod-m17-wait = Hız profili yok

mod-m18-title = Klas Sörvey ve Yıllık Havuzlama Bütçesi
mod-m18-sub = Klas kurumu yıllık sörvey ve kuru havuz bakım rezervi
mod-m18-detail = IMO { $imo } • Klas: { $society }
mod-m18-wait = IMO gemisi seçilmedi

mod-m19-title = Gece Seyri Etkin UKC Emniyet Marjı
mod-m19-sub = Karina altı açıklık (UKC) ve gece köprüüstü emniyet doğrulaması
mod-m19-detail = Gerekli min UKC: { $minUkc } m
mod-m19-wait = Batimetri profili bekleniyor

mod-m20-title = Liman Başkanlığı IMO FAL 1–7 Evrak Paketi
mod-m20-sub = IMO FAL 1–7 bildirgesi ve giriş/çıkış gümrük hazırlık listesi
mod-m20-detail = { $origin } → { $dest } (IMO { $imo })
mod-m20-wait = Görmek için rota ve gemi seçin

mod-m21-title = Banka Kredisi ve Yatırım Ödeme Planı
mod-m21-sub = Yıllık net işletme fazlasına göre borç servis kapasitesi
mod-m21-detail = 215 işletme günü − yıllık klas/bakım
mod-m21-wait = Görmek için rota ve gemi seçin

mod-m22-title = Ortaklık Paylaşım Simülatörü
mod-m22-sub = %{ $share } ortaklık payı için yıllık net dağıtım tahmini
mod-m22-detail = Seçili hisse oranı: %{ $share }
mod-m22-action-60 = %60 YAP
mod-m22-action-50 = %50 YAP

mod-m23-title = İlk 90 Gün Nakit İhtiyacı Kartı
mod-m23-sub = Açılış döneminde yakıt, liman, ETS ve ilk bakım nakit tamponu
mod-m23-detail = 90 günlük işletme sermayesi rezervi
mod-m23-wait = Girdi eksik

mod-m24-title = Kira vs Satın Alma Başabaş Noktası
mod-m24-sub = Bacak başı günlük başabaş yolcu eşiği
mod-m24-detail = Başabaş doluluk: %{ $bep }
mod-m24-wait = Görmek için rota seçin

mod-m25-title = Yatırımcı Tek Sayfalık Özet (White A4)
mod-m25-sub = Beyaz A4 kurumsal baskı ve SHA-256 doğrulama mührü
mod-m25-detail = Temiz A4 düzeniyle doğrudan yazdır
mod-m25-action = A4 YAZDIR
mod-m25-toast = White A4 Yatırımcı Özeti baskı diyaloğuna aktarıldı.

mod-m26-title = %15 Yakıt / Kur Şoku FAVÖK Kalkanı
mod-m26-sub = Yakıt ve döviz bazlı %15 maliyet şokunun yıllık FAVÖK etkisi
mod-m26-detail = Baz yakıt fiyatı: { $fuelPrice } €/ton

mod-m27-title = Yeni Hat Açılış Maliyeti Listesi
mod-m27-sub = İlk 30 gün liman teminatı + %18 başlangıç klas hazırlık bütçesi
mod-m27-detail = { $origin } → { $dest } açılış kalemleri
mod-m27-wait = Koridor seçilmedi

mod-m28-title = Filo Büyütme Yol Haritası
mod-m28-sub = İkinci gemi yatırım tetikleyicisi (%82 doluluk eşiğine mesafe)
mod-m28-detail-triggered = İkinci gemi kapasite tetikleyicisi AŞILDI
mod-m28-detail-band = Mevcut tek gemi kapasite bandında
mod-m28-wait = Doluluk verisi yok

mod-m29-title = H&M + P&I Sigorta Maliyet Referansı
mod-m29-sub = Gemi boyuna bağlı yıllık tekne ve koruma sigortası ölçütü
mod-m29-detail = IMO { $imo } • LOA { $loa } m
mod-m29-wait = IMO gemisi seçilmedi

mod-m30-title = Yıl Sonu Net Gelir Hedef Takipçisi
mod-m30-sub = 6 kanallı yıllık net tahsilat projeksiyonu
mod-m30-detail = Ortalama kanal komisyonu: %{ $comm }
mod-m30-wait = Gelir modeli bekleniyor

mod-m31-title = Liman Paylaşım Dosyası (Gizlenmiş Çıktı)
mod-m31-sub = Ticari sırlar gizlenmiş saf teknik liman başvuru paketi
mod-m31-detail = Shift+P perdesiyle yalnızca teknik veriler (Draft { $draft } m)
mod-m31-wait = Görmek için rota ve gemi seçin
mod-m31-action = TEKNİK ÇIKTI
mod-m31-toast = Ticari sırlardan arındırılmış teknik liman dosyası baskıya hazır.

mod-m32-title = Acente Performans Karnesi
mod-m32-sub = Yerel kasa kayıtlarındaki doğrulanmış acente sicilleri
mod-m32-detail = { $origin } / { $dest } kasa sorgusu
mod-m32-wait = Liman kodu bekleniyor

mod-m33-title = Gümrük ve Pasaport Gişe Kuyruk Tahmini
mod-m33-sub = Sınır geçiş türü ve yolcu yüküne göre tahmini kuyruk süresi
mod-m33-detail-intl = Uluslararası geçiş ({ $c1 } → { $c2 })
mod-m33-detail-dom = Ulusal kabotaj hattı ({ $c1 })
mod-m33-wait = Koridor seçilmedi

mod-m34-title = İki Ülke Arası Saat ve Tatil Takvimi
mod-m34-sub = Dinamik ISO-3166 kalkış-varış ülke çifti eşleştirmesi
mod-m34-detail = { $c1 } ({ $origin }) ↔ { $c2 } ({ $dest })
mod-m34-wait = Ülke çifti bekleniyor

mod-m35-title = Liman Harçları Karşılaştırma Tablosu
mod-m35-sub = Günlük toplam rıhtım, fener ve kılavuzluk harcı
mod-m35-detail = { $origin } + { $dest } toplam harç
mod-m35-wait = Rota hesaplanmadı

mod-m36-title = Bölgesel Etkinlik ve Festival İşaretçisi
mod-m36-sub = Yerel kasa (inbox/) takvim verileriyle talep piki eşleştirmesi
mod-m36-detail = Yerel CSV/ICS takvimini kasaya ekleyin

mod-m37-title = Belediye ve Yerel Yönetim PAX Brifingi
mod-m37-sub = Günlük tahmini yolcu hareketi ve kıyı ekonomik etki özeti
mod-m37-detail = { $originName } ↔ { $destName }
mod-m37-wait = Görmek için rota seçin

mod-m38-title = Acente Sözleşme Bitiş Takipçisi
mod-m38-sub = Sözleşme yenileme ve SLA ihbar takibi (Fail-Closed yerel dosya)
mod-m38-wait = Sözleşme JSON/PDF meta dosyasını yerel olarak yükleyin (VERİ YOK)

mod-m39-title = Dört Dilli Yolcu Tarifesi Çıktısı
mod-m39-sub = TR / EN / EL / FR eşzamanlı kurumsal tarife ve sefer föyü
mod-m39-detail = Aktif tarife: { $fare } € • 4 dil şablonu hazır
mod-m39-wait = TR / EN / EL / FR yerelleştirme paketi etkin

mod-m40-title = Liman İkmal ve Asgari Su Derinliği Notları
mod-m40-sub = Her iki limanın azami su derinliği ve yakıt/su ikmal yeterliliği
mod-m40-detail = { $origin } ({ $d1 } m) / { $dest } ({ $d2 } m)
mod-m40-wait = Liman derinlik verisi bekleniyor

mod-m41-title = Senaryo Klasörü ve Aktif Plan Seçici
mod-m41-sub = Aktif senaryo etiketi ve yerel kasa sürümleme
mod-m41-label = SENARYO
mod-m41-detail = Aktif klasör: { $name }

mod-m42-title = Ekip Karar Notları Çekmecesi
mod-m42-sub = Parametre değişiklik gerekçelerinin oturum hafızasına mühürlenmesi
mod-m42-btn = NOTLAR ({ $count })
mod-m42-placeholder = Karar gerekçesi ekle...
mod-m42-aria = Karar gerekçesi girişi
mod-m42-seal-btn = NOTU MÜHÜRLE
mod-m42-toast = Karar notu senaryo günlüğüne mühürlendi.
mod-m42-empty = Henüz karar notu girilmedi.

mod-m43-title = Sabah 60 Saniye Operasyon Özeti
mod-m43-sub = Bugünkü aktif koridor, rüzgâr ve yerel kasa durumu
mod-m43-btn = 60 SN ÖZET
mod-m43-detail = { $origin }→{ $dest } • Rüzgâr { $wind } kn
mod-m43-wait = Koridor seçildiğinde sabah özeti aktif olur

mod-m44-title = Yerel Çevrimdışı Sesli Güverte Notu
mod-m44-sub = %100 yerel sesli güverte defteri (bulut çağrısı 0)
mod-m44-btn = SESLİ NOT
mod-m44-detail = Hava boşluğu uyumlu — harici ses çağrısı 0
mod-m44-toast = Yerel çevrimdışı sesli güverte günlüğü açıldı.

mod-m45-title = Planlanan vs Gerçekleşen Sefer CSV Sapması
mod-m45-sub = Gerçekleşen sefer CSV dosyası ile deterministik sapma analizi (Fail-Closed)
mod-m45-wait = Gerçekleşen sefer CSV dosyasını yükleyin (VERİ YOK)

mod-m46-title = Tek Tıkla 5 Satırlık Yönetici Özeti
mod-m46-sub = Koridor, IMO, UKC, günlük marj ve plan kilidini panoya kopyalar
mod-m46-btn = 5 SATIR
mod-m46-toast = 5 satırlık yönetici özeti panoya kopyalandı.

mod-m47-title = Operasyonel Rol Profili Seçici
mod-m47-sub = Yönetici / Köprüüstü / Uyum görünüm filtresi

mod-m48-title = Plan Kilidi Koruması
mod-m48-sub = Onaylanmış fizibilite parametrelerini kazara düzenlemeye karşı kilitle
mod-m48-btn-locked = KİLİTLİ
mod-m48-btn-open = KİLİTLE
mod-m48-toast-locked = Plan başarıyla kilitlendi — parametre düzenlemesi engellendi.
mod-m48-toast-open = Plan kilidi açıldı — parametre düzenlemesi etkin.

mod-m49-title = 4 Adımlı Hızlı Başlangıç Rehberi
mod-m49-sub = UN/LOCODE seç → IMO gemi seç → 3B/UKC doğrula → A4 çıktı al
mod-m49-btn = REHBER
mod-m49-step1 = 1. Kalkış ve varış UN/LOCODE liman çiftini seçin.
mod-m49-step2 = 2. Sağ üstten sicilli IMO gemisini atayın.
mod-m49-step3 = 3. 3B/4B Küre ve Köprüüstü Denetleyici ile UKC ve COLREG koşullarını doğrulayın.
mod-m49-step4 = 4. Yönetici ekranından White A4 özet veya gizlenmiş liman başvuru çıktısı alın.

mod-m50-title = Sakin Durum Onay Bandı
mod-m50-sub = Gürültüsüz, tek satırlık monokrom işlem onay çubuğu
mod-m50-default = Sistem hazır — yerel deterministik kayıtlar tutarlı.
mod-m50-test-toast = İşlem doğrulandı — tüm yerel kayıtlar tutarlı.

# --- 4D WGS84 Globe & Timeline Scrubber ---
globe-scrubber-aria = 4B Sefer Zaman Çizelgesi
globe-scrubber-play = 4B Seferi Oynat
globe-scrubber-pause = 4B Seferi Duraklat
globe-hlod-lod0 = LOD0 (<1.5 km · Tam 3B Model)
globe-hlod-lod1 = LOD1 (1.5–15 km · Örnekli Gövde)
globe-hlod-lod2 = LOD2 (>15 km · Vektör Yön Oku)
globe-precision-badge = WGS84 RTE+ds64 (<1 mm)

# --- Fleet Studio, 3D GLB / NVIDIA OpenUSD Room, Ada SPARK & RAPIDS Lakehouse ---
fleet-studio-title = Filo ve 3D Gemi Stüdyosu
fleet-empty-state = Filo kasası boş. Başlamak için şirket profili oluşturun ve ilk geminizi ekleyin.
fleet-photo-dropzone = Gemi yan profil fotoğrafını buraya bırakın (CPU < 1 sn .GLB üretimi)
fleet-btn-flip-bow = Pruvayı Çevir (+Z)
fleet-btn-parametric-fallback = Parametrik Gövde Kullan
fleet-btn-seal-vault = Filoya Ekle ve Kasaya Mühürle

studio-tier-cpu = Motor: CPU-Native INT8 (< 1 sn)
studio-tier-tensorrt = Motor: NVIDIA TensorRT (< 50 ms)
studio-btn-export-usd = OpenUSD (.usdc) Dışa Aktar
studio-badge-ada-spark-ok = Ada SPARK Güvenlik Kapısı: DOĞRULANDI
studio-badge-rapids-synced = Spark + RAPIDS Parquet Özeti: HAZIR

studio-badge-ada-spark-halt = Ada SPARK Güvenlik Kapısı: KAPALI DURDURMA
studio-badge-rapids-pending = Spark + RAPIDS Parquet Özeti: BEKLİYOR
studio-badge-rapids-sync-btn = Parquet Senkronize Et
studio-badge-rapids-detail = M07 · M33 · M45 — { $rows } satır · { $sizeKb } KB
studio-btn-export-glb = .GLB Dışa Aktar
studio-btn-open-globe = 3B Kürede Göster
studio-btn-custom-cad = Özel CAD (.glb) Yükle
studio-tab-photo-forge = Fotoğraftan .GLB
studio-tab-custom-cad = Özel CAD (.glb)
studio-cad-dropzone = Özel CAD .glb dosyasını buraya bırakın veya seçin
studio-forging-progress = 3B gövde ve kaplama derleniyor ({ $tier })...
studio-forge-ready = 3B model doğrulandı ({ $tris } üçgen · { $kb } KB · { $ms } ms)
studio-forge-error = 3B model derleme doğrulaması başarısız oldu.
studio-room-empty-hint = Önizleme için şirket profili oluşturun ve yan profil fotoğrafı bırakın veya Parametrik Gövde kullanın.
studio-cam-iso = İzo
studio-cam-port = İskele
studio-cam-starboard = Sancak
studio-cam-bow = Pruva
studio-waterline-label = Su Hattı Z = 0,00 m · UKC Emniyet Düzlemi ({ $ukc } m)
studio-dim-loa = LOA { $val } m
studio-dim-beam = EN { $val } m
studio-dim-draft = DRAFT { $val } m
studio-bow-flipped = Pruva +Z Çevrildi (180°)
studio-bow-standard = Pruva +Z Standart
studio-formal-gate-label = Ada SPARK (GNATprove) + Z3/Lean 4
studio-formal-cleared = ONAYLANDI
studio-formal-halt = KAPALI DURDURMA
studio-ed25519-verified = Ed25519 İmzası: GEÇERLİ
studio-ed25519-pending = Ed25519 İmzası: MÜHÜR BEKLİYOR
prov-ed25519-label = ED25519 İMZA
prov-formal-gate-label = FORMAL KAPI

fleet-company-heading = ŞİRKET PROFİLİ
fleet-company-select-aria = Şirket profili seçin
fleet-company-none = Şirket profili seçilmedi
fleet-company-new-btn = + Yeni Şirket
fleet-company-save-btn = Şirketi Kaydet
fleet-company-legal-name = Resmi Şirket Ünvanı
fleet-company-short-code = Kısa Kod
fleet-company-home-port = Bağlama Limanı (UN/LOCODE)
fleet-company-brand-color = Kurumsal Renk
fleet-company-accent-color = Vurgu Rengi
fleet-company-logo = Kurumsal Logo (PNG/SVG/WEBP)
fleet-company-logo-upload = Logo Yükle
fleet-company-created-toast = { $name } şirket profili kasaya kaydedildi.

fleet-form-heading = GEMİ TEKNİK ÖZELLİKLERİ
fleet-field-vessel-name = Gemi Adı
fleet-field-imo = IMO Numarası (7 hane)
fleet-imo-valid = Mod-10 Geçerli
fleet-imo-invalid = Geçersiz IMO Kontrol Basamağı
fleet-field-mmsi = MMSI (9 hane)
fleet-field-flag = Bayrak (ISO-3166)
fleet-field-class-society = Klas Kuruluşu
fleet-field-archetype = Gövde Arketipi
fleet-field-loa = Tam Boy LOA (m)
fleet-field-beam = Genişlik Beam (m)
fleet-field-draft = Su Çekimi Draft (m)
fleet-field-speed = Servis Hızı (kn)
fleet-field-pax = Yolcu Kapasitesi (PAX)
fleet-field-cars = Araç Kapasitesi
fleet-arch-hsc-catamaran = Yüksek Hızlı Katamaran (HSC)
fleet-arch-ropax-ferry = Ro-Pax Feribot
fleet-arch-monohull-pax = Tek Gövdeli Yolcu Gemisi
fleet-arch-tug-pilot = Römorkör / Kılavuz Botu
fleet-arch-cargo-tanker = Kargo / Tanker
fleet-vaulted-heading = MÜHÜRLÜ FİLO KASASI ({ $count })
fleet-vault-sealed-toast = { $name } (IMO { $imo }) yerel kasaya mühürlendi ve Küre / Köprüüstü / A-B ekranlarına bağlandı.
fleet-usd-exported-toast = IMO { $imo } NVIDIA OpenUSD (.usdc) paketi dışa aktarıldı.
fleet-glb-exported-toast = IMO { $imo } ikili .GLB modeli dışa aktarıldı.
fleet-seal-validation-err = Mühürleme için geçerli şirket profili, 7 haneli IMO ve doğrulanmış 3B model gerekir.
fleet-size-required-err = Önce boyu, genişliği ve su çekimini girin. Uydurma ölçüyle model yapılmaz ve gemi kaydedilmez.
fleet-seal-missing = Kasaya mühürlemek için eksik: { $items }
fleet-seal-missing-company = şirket profili
fleet-seal-missing-name = gemi adı
fleet-seal-missing-imo = geçerli IMO numarası
fleet-seal-missing-size = boy, genişlik ve su çekimi
fleet-seal-missing-model = 3B model
fleet-m25-brand-badge = Kurumsal Antet: { $company } ({ $port })

# --- Sadeleştirme: aşamalı gösterim ---
home-more-sections = Tüm çalışma alanları ve doğrulama
route-shoal-where = Sığ su: { $nm } NM'de, en düşük UKC { $ukc } m
route-shoal-jump = Kaydırıcıyı en sığ noktaya götür
btn-why = Neden?
slot-awaiting-data = Veri bekleyenler ({ $count })
cmd-slot-global-chrome = Araç tepsisi

# --- Rota özeti paneli ve 2B yedek harita ---
route-panel-title = Rota özeti
route-panel-distance = Mesafe
route-panel-distance-value = { $nm } NM
route-panel-distance-why = Deniz yolu ağı üzerinden ölçülen rota uzunluğu. Kuş uçuşu mesafe { $direct } NM.
route-panel-duration = Tahmini süre
route-panel-duration-value = { $hours } saat
route-panel-duration-why = Mesafe, geminin servis hızına bölünerek bulunur. Gemi seçilmediyse 20 knot kabul edilir. Liman ve bekleme süresi dahil değil.
route-panel-straits = Boğaz geçişi
route-panel-straits-none = Yok
route-panel-straits-why = Rota şu boğazlardan geçiyor: { $names }.
route-panel-straits-why-none = Rota bir boğazdan geçmiyor.
route-panel-margin = En düşük su payı
route-panel-margin-value = { $m } m, { $nm } NM'de
route-panel-need-vessel = Gemi seçin
route-panel-need-draft = Su çekimi eksik
route-panel-margin-why = Geminin altında kalan su. Gemi seçilince onun su çekimi ve hızla oluşan çökme hesaba katılır. Derinlik eğrisi modelden tahmindir, ölçülmüş deniz haritası değildir.
route-panel-margin-jump = Bu noktaya git
route-panel-warnings = Uyarılar
route-panel-warnings-value = { $critical } kritik, { $caution } dikkat
route-panel-warnings-none = Uyarı yok
route-panel-warnings-why = Kritik: su payı 1,3 m'nin altında. Dikkat: 3 m'nin altında. Model tahminine dayanır, seyir kararı için resmi deniz haritasına bakın.
route-flat-title = 3B harita açılamadı
route-flat-note = Rota düz çizimle gösteriliyor. Kıyı çizgisi ve derinlik bu görünümde yok.
route-flat-retry = 3B haritayı yeniden dene
route-flat-aria = { $from } ile { $to } arasındaki rotanın düz çizimi

# --- Ana ekran: rota formu ve CAELUS'a sor ---
home-route-same-port = Çıkış ve varış limanı aynı olamaz
home-ask-title = CAELUS'a sor
home-ask-open-full = Tam görünüm
home-ask-lead = Liman, gemi, hava ve rota sorularını yanıtlar. Cevabın kaynağını gösterir.
home-ask-lead-route = { $from } → { $to } rotası sorunla birlikte gönderilir.
home-ask-input-label = Sorunuz
home-ask-placeholder = Örneğin: Bu limana giriş için hangi belgeler gerekir?
home-ask-submit = Sor
home-ask-busy = Yanıtlanıyor
home-ask-chips-label = Hazır sorular
home-ask-chip-straits = Bu rotada hangi boğazlardan geçiyorum?
home-ask-chip-entry = { $port } limanına giriş için ne gerekir?
home-ask-chip-weather = { $port } çevresinde deniz durumu nasıl?
home-ask-chip-entry-generic = Bir limana giriş için hangi belgeler gerekir?
home-ask-chip-weather-generic = Rotterdam çevresinde bugün deniz durumu nasıl?
home-ask-chip-agents-generic = Singapur'da hangi gemi acenteleri var?
home-ask-failed = Şu an yanıt alınamadı. Biraz sonra yeniden deneyin.
home-ask-source = Kaynak:
home-ask-ungrounded = Doğrulanmış veri kullanılmadı, genel bilgiye dayanıyor
home-ask-from-app = CAELUS'un kendi hesabı
home-ask-why = Neden bu cevap?
home-ask-why-body = Sorunla birlikte şu ekran bilgisi gönderildi: { $context }

# CAELUS, the speaking sea
caelus-sea-greeting = Ben CAELUS. Denizde ne merak ediyorsanız sorun.
caelus-sea-listen = Dinle
caelus-sea-voice-off = Sesini kapat
caelus-sea-voice-on = Sesini aç
caelus-sea-no-voice = Bu cihazda konuşma sesi yok. Yanıtları okuyabilir, denizin sesini duyabilirsiniz.
caelus-sea-voice-failed = Cihaz konuşma sesini başlatamadı.
caelus-sea-listening = Dinliyorum.
caelus-sea-mic = Sesle sor
caelus-sea-mic-title = Tarayıcınız sesinizi yazıya çevirirken kendi sunucusunu kullanabilir.
caelus-sea-mic-none = Bu tarayıcı sesle soru almıyor. Sorunuzu yazın.
caelus-sea-mic-failed = Sesinizi alamadım.
caelus-sea-placeholder = Sorunuzu yazın
caelus-sea-wave = Dalga {$height} m
caelus-sea-wave-unknown = Dalga bilinmiyor
caelus-sea-wave-at = {$place} · açıkta dalga {$height} m
caelus-sea-wave-unknown-at = {$place} · dalga bilinmiyor
caelus-sea-roughest = Şu an en sert deniz, {$height} m · {$place}
caelus-sea-more = Devamı için kaydırın
caelus-kahin-trigger = Planımı ne bozar?
caelus-kahin-cancel = Vazgeç
caelus-kahin-ask-other = Başka bir şey sor
caelus-kahin-back-route = Rotaya dön
caelus-kahin-delay-margin = gecikme payı
caelus-kahin-water-margin = su payı
caelus-kahin-wave-margin = dalga payı
caelus-kahin-cert-margin = belge payı
caelus-kahin-show-breaking = Planı bozan {$height} metrelik denizi göster
caelus-kahin-return-arrival = Varıştaki {$height} metrelik denize dön
caelus-kahin-preset-before = {$hours} saat önce
caelus-kahin-preset-arrival = Varınca
caelus-kahin-preset-after = {$hours} saat sonra
caelus-kahin-eta-input = Tahmini varış zamanı (UTC)
caelus-kahin-eta-apply = Varışı ayarla
caelus-kahin-eta-estimate = Tahmini varış · {$eta}
caelus-kahin-breaking-wave-at = {$place} · planı bozan dalga {$height} m
world-stage-rise = Dünyaya yüksel
world-height-aria = Yükseklik
world-height-planet = Gezegen
world-height-sea = Deniz
world-height-port = Liman
world-height-ship = Gemi
world-height-horizon = Ufuk

