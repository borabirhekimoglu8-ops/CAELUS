# Filo Stüdyosu sahnesi: tasarım paketi

Bu klasör, Filo Stüdyosu sahnesinin (v7) neye bakılarak, hangi kararlarla ve hangi teknolojilerle yeniden kurulduğunu bir arada tutar. Başka bir markanın logosu, fontu veya görseli buraya kopyalanmadı; referanslar yalnızca bağlantı olarak duruyor.

## 1. Ne yapıldı

- **Logo arka plan:** Şirket profili logosu sahnenin ekran-uzayı arka planına (scene.background) çizilir. Logonun beyaz/renkli kutusu köşe renginden ayıklanır, işaret açık tonlu bir silüet olarak kalır ve yansıyan deniz onu yansıtır. Logo yoksa şirket adı büyük, çerçeve çizgili harflerle çizilir. Doku tuvalin en-boy oranında yeniden üretilir, logo hiç gerilmez.
- **Gemi şeridi:** Sahnenin üstünde yatay kaydırılan kart şeridi. Her kart geminin kendi yüklenen fotoğrafını, adını, IMO, bayrak ve boyunu gösterir.
- **Kayıt paneli:** Karta basınca gemi sahneye gelir ve sağda o geminin kayıtları açılır: filoya ekleme ve Ed25519 mührü, 3B model kaydı, fotoğraf yüklemeleri, o IMO için yazılmış seyir defteri satırları. Hiçbir kayıt uydurulmaz; kaynağı olmayan tür görünmez.
- **Animasyonlu yazılar:** Başlıklar (şirket, gemi adı, panel başlığı) değiştiğinde soldan sağa çözülerek yerine oturur (`DecodeText`). Her animasyonlu yazı kendi ızgara hücresinde, tek veya en çok iki satırda kalır; taşarsa kesilir, komşusunun üstüne binmez. Sistem "hareketi azalt" ayarındaysa animasyon kapanır.
- **Yerleşim:** Sahne bir CSS ızgarası: 1. satır şerit, 2. satır başlık ve ölçüler, 3. satır boş sahne, 4. satır kontroller ve doğrulama rozetleri. Kayıt paneli 2–3. satırların sağ sütununda durur. Dar sahnede (container query) kontroller tek satırda yana kayar, kayıt paneli başlığın yerine geçer.
- **Hiçbir özellik silinmedi:** Kamera ön ayarları, kesit, tel kafes, güverte ışığı, ölçüm, pruva çevirme, GLB/USDZ/USDA dışa aktarma, 3B küre, GPU/GLB köprüsü, Ada SPARK rozeti ve kanıt penceresi, RAPIDS Parquet rozeti, motor bütçesi aynı `data-testid` değerleriyle yeni yerleşime taşındı. Eski hologram "Hologram" düğmesiyle isteğe bağlı açılır.

## 2. İlham alınan referanslar (yalnızca bağlantı)

| Kaynak | Alınan fikir |
| --- | --- |
| SpaceX tasarım dili özeti: [DESIGN.md (hagicode)](https://design.hagicode.com/designs/spacex/DESIGN.md), [open-design.ai](https://open-design.ai/systems/spacex/) | Siyah alan, tam ekran fotoğraf üstüne doğrudan yazı, neredeyse tamamı büyük harf, pozitif harf aralığı, iki ağırlık (400/700), gölgesiz yüzeyler |
| Anduril tipografisi: [Fonts In Use](https://fontsinuse.com/uses/32662/anduril-industries), [Fast Company yazısı](https://www.fastcompany.com/91527326/anduril-redesigning-future-of-warfare) | Siyah-beyaz palet, rengin yalnızca üründen gelmesi, sade grotesk yazı |
| [Anduril vitrin incelemesi (UI/UX Showcase)](https://uiuxshowcase.com/industrial-design/anduril-defence-technology/) | Ürünü tek ışıkla, boş sahnede gösterme |
| Palantir arayüz disiplini (genel gözlem) | İnce çizgi ayraçlar, eş aralıklı (mono) veri satırları, yoğun ama hizalı bilgi |

Bu markaların fontları (D-DIN, Helvetica Now vb.) ve logoları kullanılmadı. Uygulama kendi fontlarıyla (Inter Variable, IBM Plex, JetBrains Mono) kalır.

## 3. Tasarım kararları ve belirteçler

- Boşluk rengi `#03060A`, yazı `#ECF1F7`, ikincil `#A9B4C0`, üçüncül `#6F7C8A`, ince çizgi `rgba(236,241,247,0.12)`.
- Köşeler 0px (depo kuralı). Kart ve düğmelerde gölge yok (FleetStudio testi `boxShadow` yasaklar).
- Etiketler: 10px, büyük harf, 0.22em aralık. Gemi adı: 22–36px, 700, büyük harf, 0.04em.
- Marka rengi yalnızca ince vurgu: başlık çizgisi, kartın üst kenarı, kayıt panelinin üst çizgisi, arka plandaki logo ışığı.
- Kamera: alçak üç çeyrek açı; gemi alt yarıda, logo arkasında ve sağ üstte. Deniz, gemiden %25 uzun yansıtıcı bir kaide; kenarı boşluğa erir.
- Hareket: kartlar 60ms arayla iner, kayıt satırları 45ms arayla gelir, panel sağdan kayar; hepsi `cubic-bezier(0.2, 0.8, 0.2, 1)`.

## 4. Kod haritası

| Dosya | Görev |
| --- | --- |
| `src/three/studioBackdrop.ts` | Logo arka plan dokusu, logo silüeti, yansıtıcı deniz kaidesi ve kenar sönümü |
| `src/views/FleetStudio/FleetStudio3DRoom.tsx` | Sahne, ızgara yerleşimi, tüm kontroller |
| `src/views/FleetStudio/fleetStudioStage.css` | Sahne stilleri ve dar ekran kuralları |
| `src/views/FleetStudio/StudioFleetStrip.tsx` | Gemi kartı şeridi |
| `src/views/FleetStudio/StudioShipLogDrawer.tsx` | Kayıt paneli |
| `src/views/FleetStudio/studioShipLogs.ts` | Kayıtları gerçek kaynaklardan birleştirir |
| `src/views/FleetStudio/studioFleet.ts` | Şeridin okuduğu tek tip (`StudioFleetShip`) ve filo kaynağı |
| `src/views/FleetStudio/DecodeText.tsx` | Çakışmayan animasyonlu yazı |

**Şirket profili işiyle bağlantı:** Şerit yalnızca `StudioFleetShip` tipini okur. Şirket profilleri ve elle girilen filo (D1 `ships` tablosu, `SHIP_PHOTOS` KV) main'e girince `studioFleet.ts` içine tek bir eşleyici eklenir (`source: 'company'`); sahne değişmez. Sertifika takibi main'e girince `studioShipLogs.ts` içine bir kaynak daha eklenir.

## 5. Teknolojiler ve açık kaynak

| Parça | Lisans | Kullanım |
| --- | --- | --- |
| [three.js](https://github.com/mrdoob/three.js) `Water`, `OrbitControls`, `RoomEnvironment` | MIT | Yansıtıcı deniz, kamera, ortam ışığı |
| [lucide-react](https://github.com/lucide-icons/lucide) | ISC | Simgeler |
| [idb-keyval](https://github.com/jakearchibald/idb-keyval) | Apache-2.0 | Fotoğraf ve filo kasası (mevcut) |
| CSS container queries, `scroll-snap`, Canvas 2D | Web standardı | Dar sahne düzeni, şerit kaydırma, logo dokusu |

Yeni bağımlılık eklenmedi.

## 6. İşe yarayan skill'ler

- Depodaki `.agents/skills/caelus-visual-audit` (`visual-proof-gate.mjs`): 3 ekran boyutunda çakışma, taşma, kırık görsel, köşe kontrolü.
- `frontend-design`, `design:design-critique`, `design:accessibility-review`: yeni bir görünüm tasarlarken ve gözden geçirirken.
- `run`: uygulamayı açıp ekran görüntüsü almak için.

## 7. Nasıl doğrulandı

- 4 gerçek gemi fotoğrafıyla (depodaki `public/assets/ships`) şirket + logo + filo kuruldu; 1440×900, 1024×768 ve 768×900'de şerit ve kayıt paneli açık/kapalı ölçüldü: 0 yazı çakışması (kaydırma ve kesme kutularıyla kırpılmış görünür alan üzerinden), 0 kırık görsel, 0 yuvarlak köşe, 0 yatay taşma.
- Ekran görüntüleri: `screenshots/` klasörü.
