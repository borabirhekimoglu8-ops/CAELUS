/** Words of the Fleet Studio on the sea, in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';
import type { Verdict } from '../../naval/shipyard/proof';
import type { ShipKind } from '../../naval/shipyard/types';
import type { ShipPose } from '../../sea/ship/pose';
import type { Light, Sight } from './ShipStage';

type Num = (v: number, digits?: number) => string;
const numbers = (locale: string): Num => (v, digits = 1) => v.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 });

export interface FleetCopy {
  readonly locale: string;
  readonly studio: string;
  readonly back: string;
  readonly close: string;
  readonly unknown: string;
  readonly firstShip: string;
  readonly firstShipHint: string;
  readonly state: {
    readonly waiting: string;
    readonly noPosition: string;
    readonly underWay: (kn: string) => string;
    readonly still: string;
    readonly seenAt: (when: string) => string;
    readonly noHeading: string;
  };
  readonly acts: { readonly voyage: string; readonly view: string; readonly files: string; readonly ask: string; readonly add: string; readonly twin: string; readonly redo: string };
  readonly askAbout: (ship: string) => string;
  readonly yourShips: string;
  readonly allShips: (n: number) => string;
  readonly allTitle: string;
  readonly find: string;
  readonly noneFound: string;
  readonly noTwin: { readonly noPhoto: string; readonly noLine: string; readonly noSize: string };
  readonly building: string;
  readonly cannotDraw: string;
  readonly stage: { readonly metres: (m: number) => string; readonly length: (m: number) => string; readonly beam: (m: number) => string; readonly height: (m: number) => string };
  readonly view: {
    readonly sight: string; readonly sights: Record<Sight, string>;
    readonly hull: string; readonly looks: Record<ShipPose['look'], string>;
    readonly light: string; readonly lights: Record<Light, string>;
    readonly sourcesNote: string; readonly sectionNote: string; readonly deckNote: string; readonly onlyLight: string;
    readonly deckLights: string; readonly sizes: string; readonly turning: string; readonly turnRound: string; readonly map: string;
  };
  readonly files: { readonly glb: string; readonly glbNote: string; readonly usdz: string; readonly usdzNote: string; readonly usda: string; readonly usdaNote: string; readonly none: string; readonly rest: string; readonly restNote: string; readonly failed: string };
  readonly steps: { readonly imo: string; readonly photo: string; readonly twin: string; readonly save: string; readonly cancel: string };
  readonly add: {
    readonly which: string; readonly whichHint: string; readonly field: string; readonly get: string; readonly getting: string;
    readonly found: (name: string, metres: string) => string; readonly missing: string; readonly kind: string; readonly kinds: Record<ShipKind, string>; readonly next: string;
    readonly photoFound: string; readonly photoNone: string; readonly usePhoto: string; readonly otherPhoto: string; readonly choosePhoto: string; readonly withoutPhoto: string; readonly photoBad: string; readonly source: string;
    readonly lineTitle: string; readonly lineHint: string; readonly build: string; readonly buildingNow: string;
    readonly readyTitle: (name: string) => string; readonly ready: string; readonly readyPlain: string; readonly failsTitle: (name: string) => string; readonly fails: string; readonly save: string; readonly saving: string; readonly lineAgain: string; readonly saveFailed: string;
    readonly otherWays: string; readonly otherWaysNote: string; readonly otherWaysOpen: string;
  };
  readonly line: {
    readonly points: { readonly bow: string; readonly stern: string; readonly corner: string };
    readonly keys: string;
    readonly states: Record<'looking' | 'found' | 'no-edge' | 'end-out-of-frame', string>;
    readonly brushes: { readonly add: string; readonly remove: string };
    readonly clearBrush: string;
  };
  readonly now: {
    readonly title: string; readonly note: string; readonly position: string; readonly speed: string; readonly course: (deg: string) => string; readonly destination: string; readonly wave: string; readonly wind: string;
    readonly reported: string;
  };
  readonly proof: {
    readonly title: string; readonly verdicts: Record<Verdict, string>; readonly gap: (pct: string, more: boolean) => string;
    readonly length: string; readonly fullness: string; readonly tonnage: string; readonly volume: string;
    readonly record: (v: string) => string; readonly range: (a: string, b: string) => string; readonly fromLine: string;
  };
  readonly origin: {
    readonly title: string; readonly note: string; readonly official: string; readonly typed: string; readonly measured: string; readonly guessed: string;
    readonly size: (l: string, b: string, d: string) => string; readonly tonnage: (v: string) => string; readonly angle: (deg: string) => string; readonly side: (m: string) => string;
    readonly decks: (decks: number, funnels: number) => string; readonly boats: (n: number) => string; readonly skin: string; readonly mirrored: string; readonly unseen: string; readonly width: (m: string) => string;
  };
  readonly identity: {
    readonly title: string; readonly note: string; readonly imo: string; readonly mmsi: string; readonly flag: string; readonly type: string; readonly built: string; readonly tonnage: string; readonly size: string; readonly typedIn: string; readonly sourceUnknown: string; readonly edit: string;
  };
  readonly entry: { readonly title: string };
  readonly behind: { readonly title: string; readonly note: string; readonly open: string; readonly fingerprint: string; readonly fingerprintNote: string; readonly prover: string; readonly proverNote: string; readonly unverified: string; readonly network: string; readonly networkValue: string; readonly networkNote: string };
  readonly rest: { readonly title: string; readonly note: string; readonly open: string };
}

const t = numbers('tr');
const tr: FleetCopy = {
  locale: 'tr-TR',
  studio: 'Filo Stüdyosu', back: 'Geri', close: 'Kapat', unknown: 'bilinmiyor',
  firstShip: 'İlk geminiz hangisi?', firstShipHint: 'IMO numarasını yazın, gerisini açık kayıtlardan getiririz.',
  state: {
    waiting: 'Konumu soruluyor.', noPosition: 'Konumu şu an yayında yok.', underWay: (kn) => `${kn} knot ile yolda.`, still: 'Duruyor.',
    seenAt: (when) => `Konumu ${when} geldi.`, noHeading: 'Baş yönü yayında yok.',
  },
  acts: { voyage: 'Sefer başlat', view: 'Görünüm', files: 'Dışa aktar', ask: 'CAELUS’a sor', add: 'Gemi ekle', twin: 'Fotoğraftan inşa et', redo: 'Yeniden inşa et' },
  askAbout: (ship) => `${ship} için ne yapmalıyım?`,
  yourShips: 'Gemileriniz', allShips: (n) => `Hepsi, ${n}`, allTitle: 'Bütün gemiler', find: 'Ad ya da IMO', noneFound: 'Bu adla gemi yok.',
  noTwin: {
    noPhoto: 'Fotoğrafı yok. Yerine başka bir geminin şeklini koymuyoruz, suda yalnız gerçek boyu duruyor.',
    noLine: 'Fotoğrafı var, 3B ikizi henüz inşa edilmedi. Suda yalnız gerçek boyu duruyor.',
    noSize: 'Boyu, eni ya da su çekimi bilinmediği için gemi suya konamıyor.',
  },
  building: 'Gemi inşa ediliyor.', cannotDraw: 'Bu cihaz gemiyi çizemedi, ölçüleri aşağıda.',
  stage: { metres: (m) => `${t(m)} m`, length: (m) => `boy ${t(m)} m`, beam: (m) => `en ${t(m)} m`, height: (m) => `yükseklik ${t(m)} m` },
  view: {
    sight: 'Bakış', sights: { side: 'Yandan', quarter: 'Çapraz', bow: 'Pruvadan', stern: 'Kıçtan', other: 'Öteki yan', above: 'Yukarıdan' },
    hull: 'Gövde', looks: { solid: 'Dolu', sources: 'Kaynağı', wireframe: 'Tel kafes', section: 'İç kesit', hologram: 'Hologram' },
    light: 'Işık', lights: { now: 'Şu an', evening: 'Akşam', night: 'Gece' },
    sourcesNote: 'Turkuaz yüzeyler fotoğraftan geldi. Çizgili amber yüzeyler kuraldan ya da öteki yandan aynalandı, tahmindir.',
    sectionNote: 'İç yerleşim ölçülmedi, yalnız dış kabuk görünür.', deckNote: 'Güverte ışıkları görünüm aracıdır, geminin ışığını yaktığı anlamına gelmez.',
    onlyLight: 'Bu geminin 3B ikizi olmadığı için yalnız ışık değişir.',
    deckLights: 'Güverte ışıkları', sizes: 'Ölçüleri göster', turning: 'Yavaşça dönsün', turnRound: 'Pruvayı çevir', map: 'Haritada aç',
  },
  files: {
    glb: '3B model, GLB', glbNote: 'Bu cihazda yazılır, hiçbir yere gönderilmez', usdz: '3B model, USDZ', usdzNote: 'OpenUSD paketi, içinde GLB ile', usda: 'Sahne metni, USDA', usdaNote: 'Okunabilir OpenUSD',
    none: 'Dosya için önce geminin 3B ikizi gerekiyor.', rest: 'Gemi kartı ve kayıtlar', restNote: 'Ayrıntılı atölyede', failed: 'Dosya yazılamadı.',
  },
  steps: { imo: 'IMO', photo: 'Fotoğraf', twin: '3B ikiz', save: 'Kaydet', cancel: 'Vazgeç' },
  add: {
    which: 'Hangi gemi?', whichHint: 'IMO numarası gövdeye kazılıdır, gemi satılsa da değişmez.', field: '7 haneli IMO numarası', get: 'Getir', getting: 'Kayıtlara bakılıyor',
    found: (name, metres) => `${name}, ${metres} m. Eksik ya da yanlış olanı düzeltin.`, missing: 'Bu alanlar gerekiyor', kind: 'Gemi türü', kinds: { passenger: 'Yolcu', cargo: 'Yük', service: 'Hizmet' }, next: 'Devam et',
    photoFound: 'Açık arşivde kendi fotoğrafı bulundu.', photoNone: 'Bu numarayla eşleşen açık fotoğraf bulunamadı. Bütün gövdeyi yandan gösteren bir fotoğraf yeter.',
    usePhoto: 'Bu fotoğrafı kullan', otherPhoto: 'Başka fotoğraf seç', choosePhoto: 'Fotoğraf seç', withoutPhoto: 'Fotoğrafsız devam et', photoBad: 'Bu dosya fotoğraf olarak açılamadı.', source: 'Kaynak',
    lineTitle: 'Burnundan kıçına bir çizgi', lineHint: 'Uçları, geminin suya değdiği yere sürükleyin. Üçüncü nokta köprüüstünün size yakın ön köşesidir.', build: 'Gemiyi inşa et', buildingNow: 'İnşa ediliyor',
    readyTitle: (name) => `${name} hazır`, ready: 'Fotoğrafından bu cihazda inşa edildi. Kaydedince filonuzda durur.', readyPlain: 'Suda gerçek boyuyla durur. Fotoğrafını sonra da ekleyebilirsiniz.',
    failsTitle: (name) => `${name} kaydıyla tutmuyor`, fails: 'Fotoğraftaki geminin ölçüleri bu kayda uymuyor. Fotoğraf başka bir geminin olabilir ya da çizgi kaymıştır.',
    save: 'Filoma kaydet', saving: 'Kaydediliyor', lineAgain: 'Çizgiye dön', saveFailed: 'Gemi kaydedilemedi. Yaptıklarınız duruyor, yeniden deneyin.',
    otherWays: 'Diğer yollar', otherWaysNote: 'Yapay zekâ modeli, dijital ikiz, fotoğraf sarma ve kendi CAD dosyanız ayrıntılı atölyede. Kendiliğinden hiçbiri başlamaz.', otherWaysOpen: 'Ayrıntılı atölyeyi aç',
  },
  line: {
    points: { bow: 'Burun', stern: 'Kıç', corner: 'Köprüüstü köşesi' }, keys: 'Ok tuşlarıyla da taşınır',
    states: {
      looking: 'Geminin kenarı aranıyor.', found: 'Kenar bulundu, bu cihazda. Dışarıya bir şey gönderilmedi.', 'no-edge': 'Kenar bulunamadı. Çizgiyi su hattına oturtun.', 'end-out-of-frame': 'Geminin bir ucu kadrajın dışında. Bütün gövde görünmeli.',
    },
    brushes: { add: 'Eksik yeri boya', remove: 'Fazla yeri sil' }, clearBrush: 'Boyamayı kaldır',
  },
  now: {
    title: 'Şu an', note: 'Geminin kendi yayınından ve o noktanın deniz tahmininden.', position: 'Konum', speed: 'Hız', course: (deg) => `rota ${deg}°`, destination: 'Varış', wave: 'Dalga', wind: 'Rüzgâr', reported: 'Mürettebatın yayına yazdığı',
  },
  proof: {
    title: 'Gemi kendini kanıtlıyor mu?',
    verdicts: { holds: 'Gövdenin hacmi resmî tonajla tutuyor.', roughly: 'Yaklaşık tutuyor. Öteki yandan ya da önden bir fotoğraf farkı daraltır.', fails: 'Tutmuyor. Fotoğraf başka bir geminin olabilir ya da çizgi kaymıştır.', unverified: 'Doğrulanmadı. Resmî tonaj bilinmediği için hacmi karşılaştıracak kayıt yok.' },
    gap: (pct, more) => `Hacimden hesaplanan tonaj kayıttan yüzde ${pct} ${more ? 'fazla' : 'eksik'}.`,
    length: 'Boy', fullness: 'Su altı dolgunluğu', tonnage: 'Gros tonaj', volume: 'Su altı hacmi', record: (v) => `Kayıt: ${v}`, range: (a, b) => `Bu tür gemide ${a} ile ${b} arası olur`, fromLine: 'Gövde çizgisinden hesaplandı',
  },
  origin: {
    title: 'Her parçası nereden geldi', note: 'Gemi bir şablondan değil, kendi kaydından ve kendi fotoğrafından kuruldu.', official: 'Açık kayıttan', typed: 'Kayıttan ya da elle girilenden', measured: 'Fotoğraftan ölçüldü', guessed: 'Kuraldan tahmin',
    size: (l, b, d) => `Boy ${l}, en ${b}, su çekimi ${d} metre`, tonnage: (v) => `Gros tonaj ${v}`, angle: (deg) => `Çekim açısı, yandan ${deg} derece`, side: (m) => `Bordanın yüksekliği, ${m} metre`,
    decks: (d, f) => `${d} üst yapı katı, ${f} baca`, boats: (n) => `${n} filika`, skin: 'Boya, cam, şerit ve yazılar fotoğrafın kendisi', mirrored: 'Öteki yan, yakın yüzün aynası. Yazılar düz okunur', unseen: 'Su altı, kıç yüzü, güverteler ve arka pencereler', width: (m) => `Üst yapının eni, ${m} metre`,
  },
  identity: {
    title: 'Kimliği', note: 'Elle girilen değer öyle işaretlenir.', imo: 'IMO numarası', mmsi: 'MMSI', flag: 'Bayrak', type: 'Gemi tipi', built: 'İnşa yılı', tonnage: 'Gros tonaj', size: 'Boy, en, su çekimi', typedIn: 'Elle girildi', sourceUnknown: 'Kaynağı yazılmamış', edit: 'Bilgileri düzenle',
  },
  entry: { title: 'Limana girmek için' },
  behind: {
    title: 'Perde arkası', note: 'Yalnız gerçekten çalışan denetimler burada onay alır.', open: 'Motorlar ve mühürler', fingerprint: 'Modelin parmak izi', fingerprintNote: 'SHA-256, bu cihazda hesaplandı', prover: 'Ada SPARK kapısı', proverNote: 'Bu gövde bir ispat aracından geçmedi', unverified: 'doğrulanmadı',
    network: 'Ağ', networkValue: 'kullanılmadı', networkNote: 'Fotoğraf ve model bu cihazdan çıkmadan işlendi',
  },
  rest: { title: 'Ayrıntılı atölye', note: 'Şirket ve ekip, belgeler, seyir defteri, fotoğraf yönleri, gemi kartı, AR ve diğer 3B yolları burada duruyor.', open: 'Atölyeyi aç' },
};

const e = numbers('en');
const en: FleetCopy = {
  locale: 'en-GB',
  studio: 'Fleet Studio', back: 'Back', close: 'Close', unknown: 'unknown',
  firstShip: 'Which is your first ship?', firstShipHint: 'Type its IMO number; open records fill in the rest.',
  state: {
    waiting: 'Asking for its position.', noPosition: 'No position on the air right now.', underWay: (kn) => `Under way at ${kn} knots.`, still: 'Not moving.',
    seenAt: (when) => `Position from ${when}.`, noHeading: 'No heading on the air.',
  },
  acts: { voyage: 'Start a voyage', view: 'View', files: 'Export', ask: 'Ask CAELUS', add: 'Add a ship', twin: 'Build from its photo', redo: 'Build again' },
  askAbout: (ship) => `What should I do for ${ship}?`,
  yourShips: 'Your ships', allShips: (n) => `All ${n}`, allTitle: 'All ships', find: 'Name or IMO', noneFound: 'No ship by that name.',
  noTwin: {
    noPhoto: 'It has no photo. We don’t put another ship’s shape in its place; only its true length lies on the water.',
    noLine: 'It has a photo but no 3D twin yet. Only its true length lies on the water.',
    noSize: 'Its length, beam or draught is unknown, so the ship can’t be put on the water.',
  },
  building: 'The ship is being built.', cannotDraw: 'This device could not draw the ship; its particulars are below.',
  stage: { metres: (m) => `${e(m)} m`, length: (m) => `length ${e(m)} m`, beam: (m) => `beam ${e(m)} m`, height: (m) => `height ${e(m)} m` },
  view: {
    sight: 'Seen from', sights: { side: 'The side', quarter: 'The quarter', bow: 'The bow', stern: 'The stern', other: 'The other side', above: 'Above' },
    hull: 'Hull', looks: { solid: 'Solid', sources: 'Its sources', wireframe: 'Wireframe', section: 'Section', hologram: 'Hologram' },
    light: 'Light', lights: { now: 'Now', evening: 'Evening', night: 'Night' },
    sourcesNote: 'Turquoise surfaces come from the photo. Striped amber ones come from a rule or are mirrored from the other side: estimates.',
    sectionNote: 'The inside was not measured; only the shell shows.', deckNote: 'Deck lights are a viewing aid; they don’t say the ship has them on.',
    onlyLight: 'This ship has no 3D twin, so only the light changes.',
    deckLights: 'Deck lights', sizes: 'Show sizes', turning: 'Turn slowly', turnRound: 'Turn the bow round', map: 'Open on the map',
  },
  files: {
    glb: '3D model, GLB', glbNote: 'Written on this device, sent nowhere', usdz: '3D model, USDZ', usdzNote: 'OpenUSD package with the GLB inside', usda: 'Scene text, USDA', usdaNote: 'Readable OpenUSD',
    none: 'A file needs the ship’s 3D twin first.', rest: 'Ship card and records', restNote: 'In the detailed workshop', failed: 'The file could not be written.',
  },
  steps: { imo: 'IMO', photo: 'Photo', twin: '3D twin', save: 'Save', cancel: 'Cancel' },
  add: {
    which: 'Which ship?', whichHint: 'The IMO number is cut into the hull and stays when the ship is sold.', field: '7-digit IMO number', get: 'Look up', getting: 'Reading the records',
    found: (name, metres) => `${name}, ${metres} m. Correct what is missing or wrong.`, missing: 'These are needed', kind: 'Kind of ship', kinds: { passenger: 'Passenger', cargo: 'Cargo', service: 'Service' }, next: 'Continue',
    photoFound: 'Its own photo was found in an open archive.', photoNone: 'No open photo matches this number. One photo showing the whole hull from the side is enough.',
    usePhoto: 'Use this photo', otherPhoto: 'Choose another photo', choosePhoto: 'Choose a photo', withoutPhoto: 'Continue without a photo', photoBad: 'This file could not be opened as a photo.', source: 'Source',
    lineTitle: 'A line from bow to stern', lineHint: 'Drag the ends to where the ship meets the water. The third point is the near front corner of the bridge.', build: 'Build the ship', buildingNow: 'Building',
    readyTitle: (name) => `${name} is ready`, ready: 'Built from its photo on this device. Save it to keep it in your fleet.', readyPlain: 'It lies on the water at its true length. You can add its photo later.',
    failsTitle: (name) => `${name} does not match its record`, fails: 'The ship in the photo does not fit these particulars. The photo may show another ship, or the line has slipped.',
    save: 'Save to my fleet', saving: 'Saving', lineAgain: 'Back to the line', saveFailed: 'The ship could not be saved. Your work is still here; try again.',
    otherWays: 'Other ways', otherWaysNote: 'The AI model, the digital twin, the wrapped photo and your own CAD file are in the detailed workshop. None of them starts by itself.', otherWaysOpen: 'Open the detailed workshop',
  },
  line: {
    points: { bow: 'Bow', stern: 'Stern', corner: 'Bridge corner' }, keys: 'Arrow keys move it too',
    states: {
      looking: 'Looking for the ship’s edge.', found: 'Edge found, on this device. Nothing was sent.', 'no-edge': 'No edge found. Put the line on the waterline.', 'end-out-of-frame': 'One end of the ship is outside the picture. The whole hull has to show.',
    },
    brushes: { add: 'Paint what is missing', remove: 'Rub out what is not ship' }, clearBrush: 'Undo the painting',
  },
  now: {
    title: 'Right now', note: 'From the ship’s own broadcast and the sea forecast at that point.', position: 'Position', speed: 'Speed', course: (deg) => `course ${deg}°`, destination: 'Bound for', wave: 'Waves', wind: 'Wind', reported: 'As the crew typed it into the broadcast',
  },
  proof: {
    title: 'Does the ship prove itself?',
    verdicts: { holds: 'The hull’s volume matches the official tonnage.', roughly: 'It roughly matches. A photo from the other side or the bow narrows the gap.', fails: 'It does not match. The photo may show another ship, or the line has slipped.', unverified: 'Not verified. The official tonnage is unknown, so there is no record to hold the volume against.' },
    gap: (pct, more) => `The tonnage worked out from the volume is ${pct} percent ${more ? 'above' : 'below'} the record.`,
    length: 'Length', fullness: 'Underwater fullness', tonnage: 'Gross tonnage', volume: 'Underwater volume', record: (v) => `Record: ${v}`, range: (a, b) => `${a} to ${b} is usual for this kind`, fromLine: 'Worked out from the hull lines',
  },
  origin: {
    title: 'Where each part came from', note: 'The ship is built from its own record and its own photo, not from a template.', official: 'From open records', typed: 'From records or typed in', measured: 'Measured in the photo', guessed: 'Estimated by rule',
    size: (l, b, d) => `Length ${l}, beam ${b}, draught ${d} metres`, tonnage: (v) => `Gross tonnage ${v}`, angle: (deg) => `Camera angle, ${deg} degrees off the side`, side: (m) => `Height of the side, ${m} metres`,
    decks: (d, f) => `${d} deckhouse levels, ${f} funnels`, boats: (n) => `${n} lifeboats`, skin: 'Paint, glass, stripes and lettering are the photo itself', mirrored: 'The far side mirrors the near one; lettering reads forwards', unseen: 'Underwater body, transom, decks and rear windows', width: (m) => `Width of the deckhouse, ${m} metres`,
  },
  identity: {
    title: 'Identity', note: 'A value typed in by hand is marked as such.', imo: 'IMO number', mmsi: 'MMSI', flag: 'Flag', type: 'Ship type', built: 'Year built', tonnage: 'Gross tonnage', size: 'Length, beam, draught', typedIn: 'Typed in', sourceUnknown: 'Source not recorded', edit: 'Edit particulars',
  },
  entry: { title: 'To enter a port' },
  behind: {
    title: 'Behind the scenes', note: 'Only checks that really ran are marked as passed here.', open: 'Engines and seals', fingerprint: 'Fingerprint of the model', fingerprintNote: 'SHA-256, worked out on this device', prover: 'Ada SPARK gate', proverNote: 'No prover has looked at this hull', unverified: 'not verified',
    network: 'Network', networkValue: 'not used', networkNote: 'Photo and model were worked on without leaving this device',
  },
  rest: { title: 'Detailed workshop', note: 'Company and crew, documents, logbook, photo angles, ship card, AR and the other 3D ways are here.', open: 'Open the workshop' },
};

const g = numbers('el');
const el: FleetCopy = {
  locale: 'el-GR',
  studio: 'Στούντιο στόλου', back: 'Πίσω', close: 'Κλείσιμο', unknown: 'άγνωστο',
  firstShip: 'Ποιο είναι το πρώτο σας πλοίο;', firstShipHint: 'Γράψτε τον αριθμό IMO· τα υπόλοιπα έρχονται από ανοιχτά μητρώα.',
  state: {
    waiting: 'Ζητείται η θέση του.', noPosition: 'Δεν εκπέμπει θέση αυτή τη στιγμή.', underWay: (kn) => `Εν πλω με ${kn} κόμβους.`, still: 'Ακίνητο.',
    seenAt: (when) => `Θέση από ${when}.`, noHeading: 'Δεν εκπέμπει κατεύθυνση πλώρης.',
  },
  acts: { voyage: 'Έναρξη ταξιδιού', view: 'Προβολή', files: 'Εξαγωγή', ask: 'Ρωτήστε το CAELUS', add: 'Προσθήκη πλοίου', twin: 'Κατασκευή από φωτογραφία', redo: 'Νέα κατασκευή' },
  askAbout: (ship) => `Τι πρέπει να κάνω για το ${ship};`,
  yourShips: 'Τα πλοία σας', allShips: (n) => `Όλα, ${n}`, allTitle: 'Όλα τα πλοία', find: 'Όνομα ή IMO', noneFound: 'Κανένα πλοίο με αυτό το όνομα.',
  noTwin: {
    noPhoto: 'Δεν έχει φωτογραφία. Δεν βάζουμε το σχήμα άλλου πλοίου· στο νερό φαίνεται μόνο το πραγματικό του μήκος.',
    noLine: 'Έχει φωτογραφία, αλλά όχι ακόμη τρισδιάστατο δίδυμο. Στο νερό φαίνεται μόνο το πραγματικό του μήκος.',
    noSize: 'Το μήκος, το πλάτος ή το βύθισμα είναι άγνωστο, οπότε το πλοίο δεν μπορεί να μπει στο νερό.',
  },
  building: 'Το πλοίο κατασκευάζεται.', cannotDraw: 'Η συσκευή δεν μπόρεσε να σχεδιάσει το πλοίο· τα στοιχεία του είναι παρακάτω.',
  stage: { metres: (m) => `${g(m)} μ.`, length: (m) => `μήκος ${g(m)} μ.`, beam: (m) => `πλάτος ${g(m)} μ.`, height: (m) => `ύψος ${g(m)} μ.` },
  view: {
    sight: 'Οπτική', sights: { side: 'Από το πλάι', quarter: 'Διαγώνια', bow: 'Από την πλώρη', stern: 'Από την πρύμνη', other: 'Άλλη πλευρά', above: 'Από ψηλά' },
    hull: 'Σκάφος', looks: { solid: 'Πλήρες', sources: 'Προέλευση', wireframe: 'Πλέγμα', section: 'Τομή', hologram: 'Ολόγραμμα' },
    light: 'Φως', lights: { now: 'Τώρα', evening: 'Βράδυ', night: 'Νύχτα' },
    sourcesNote: 'Οι τιρκουάζ επιφάνειες προέρχονται από τη φωτογραφία. Οι ριγέ κεχριμπαρένιες είναι εκτιμήσεις από κανόνα ή καθρέφτισμα.',
    sectionNote: 'Το εσωτερικό δεν μετρήθηκε· φαίνεται μόνο το κέλυφος.', deckNote: 'Τα φώτα είναι βοήθημα προβολής· δεν σημαίνουν ότι το πλοίο τα έχει αναμμένα.',
    onlyLight: 'Το πλοίο δεν έχει τρισδιάστατο δίδυμο, γι’ αυτό αλλάζει μόνο το φως.',
    deckLights: 'Φώτα καταστρώματος', sizes: 'Εμφάνιση διαστάσεων', turning: 'Αργή περιστροφή', turnRound: 'Αναστροφή πλώρης', map: 'Άνοιγμα στον χάρτη',
  },
  files: {
    glb: 'Τρισδιάστατο μοντέλο, GLB', glbNote: 'Γράφεται σε αυτή τη συσκευή, δεν στέλνεται πουθενά', usdz: 'Τρισδιάστατο μοντέλο, USDZ', usdzNote: 'Πακέτο OpenUSD με το GLB μέσα', usda: 'Κείμενο σκηνής, USDA', usdaNote: 'Αναγνώσιμο OpenUSD',
    none: 'Για αρχείο χρειάζεται πρώτα το τρισδιάστατο δίδυμο.', rest: 'Κάρτα πλοίου και αρχεία', restNote: 'Στο αναλυτικό εργαστήριο', failed: 'Το αρχείο δεν γράφτηκε.',
  },
  steps: { imo: 'IMO', photo: 'Φωτογραφία', twin: 'Δίδυμο 3D', save: 'Αποθήκευση', cancel: 'Άκυρο' },
  add: {
    which: 'Ποιο πλοίο;', whichHint: 'Ο αριθμός IMO είναι χαραγμένος στο σκάφος και δεν αλλάζει με την πώληση.', field: '7ψήφιος αριθμός IMO', get: 'Αναζήτηση', getting: 'Ανάγνωση μητρώων',
    found: (name, metres) => `${name}, ${metres} μ. Διορθώστε ό,τι λείπει ή είναι λάθος.`, missing: 'Αυτά χρειάζονται', kind: 'Είδος πλοίου', kinds: { passenger: 'Επιβατηγό', cargo: 'Φορτηγό', service: 'Υπηρεσίας' }, next: 'Συνέχεια',
    photoFound: 'Βρέθηκε δική του φωτογραφία σε ανοιχτό αρχείο.', photoNone: 'Δεν βρέθηκε ανοιχτή φωτογραφία. Αρκεί μία που δείχνει όλο το σκάφος από το πλάι.',
    usePhoto: 'Χρήση αυτής της φωτογραφίας', otherPhoto: 'Άλλη φωτογραφία', choosePhoto: 'Επιλογή φωτογραφίας', withoutPhoto: 'Συνέχεια χωρίς φωτογραφία', photoBad: 'Το αρχείο δεν άνοιξε ως φωτογραφία.', source: 'Πηγή',
    lineTitle: 'Μια γραμμή από την πλώρη στην πρύμνη', lineHint: 'Σύρετε τα άκρα εκεί που το πλοίο αγγίζει το νερό. Το τρίτο σημείο είναι η κοντινή εμπρός γωνία της γέφυρας.', build: 'Κατασκευή πλοίου', buildingNow: 'Κατασκευάζεται',
    readyTitle: (name) => `Το ${name} είναι έτοιμο`, ready: 'Κατασκευάστηκε από τη φωτογραφία του σε αυτή τη συσκευή. Αποθηκεύστε το για να μείνει στον στόλο σας.', readyPlain: 'Βρίσκεται στο νερό με το πραγματικό του μήκος. Η φωτογραφία μπορεί να προστεθεί αργότερα.',
    failsTitle: (name) => `Το ${name} δεν ταιριάζει με το μητρώο του`, fails: 'Το πλοίο της φωτογραφίας δεν ταιριάζει με αυτά τα στοιχεία. Ίσως είναι άλλο πλοίο ή η γραμμή μετακινήθηκε.',
    save: 'Αποθήκευση στον στόλο μου', saving: 'Αποθηκεύεται', lineAgain: 'Πίσω στη γραμμή', saveFailed: 'Το πλοίο δεν αποθηκεύτηκε. Η δουλειά σας είναι εδώ· δοκιμάστε ξανά.',
    otherWays: 'Άλλοι τρόποι', otherWaysNote: 'Το μοντέλο ΤΝ, το ψηφιακό δίδυμο, η τυλιγμένη φωτογραφία και το δικό σας CAD είναι στο αναλυτικό εργαστήριο. Κανένα δεν ξεκινά μόνο του.', otherWaysOpen: 'Άνοιγμα εργαστηρίου',
  },
  line: {
    points: { bow: 'Πλώρη', stern: 'Πρύμνη', corner: 'Γωνία γέφυρας' }, keys: 'Μετακινείται και με τα βέλη',
    states: {
      looking: 'Αναζήτηση του περιγράμματος.', found: 'Το περίγραμμα βρέθηκε σε αυτή τη συσκευή. Δεν στάλθηκε τίποτα.', 'no-edge': 'Δεν βρέθηκε περίγραμμα. Βάλτε τη γραμμή στην ίσαλο.', 'end-out-of-frame': 'Ένα άκρο του πλοίου είναι έξω από την εικόνα. Πρέπει να φαίνεται όλο.',
    },
    brushes: { add: 'Βάψτε ό,τι λείπει', remove: 'Σβήστε ό,τι περισσεύει' }, clearBrush: 'Αναίρεση βαψίματος',
  },
  now: {
    title: 'Αυτή τη στιγμή', note: 'Από την εκπομπή του πλοίου και την πρόβλεψη θάλασσας σε εκείνο το σημείο.', position: 'Θέση', speed: 'Ταχύτητα', course: (deg) => `πορεία ${deg}°`, destination: 'Προορισμός', wave: 'Κύμα', wind: 'Άνεμος', reported: 'Όπως το έγραψε το πλήρωμα',
  },
  proof: {
    title: 'Αποδεικνύεται το πλοίο;',
    verdicts: { holds: 'Ο όγκος του σκάφους ταιριάζει με την επίσημη χωρητικότητα.', roughly: 'Ταιριάζει περίπου. Μια φωτογραφία από την άλλη πλευρά ή την πλώρη μικραίνει τη διαφορά.', fails: 'Δεν ταιριάζει. Ίσως η φωτογραφία δείχνει άλλο πλοίο ή η γραμμή μετακινήθηκε.', unverified: 'Δεν επαληθεύτηκε. Η επίσημη χωρητικότητα είναι άγνωστη.' },
    gap: (pct, more) => `Η χωρητικότητα από τον όγκο είναι ${pct}% ${more ? 'πάνω' : 'κάτω'} από το μητρώο.`,
    length: 'Μήκος', fullness: 'Πληρότητα υφάλων', tonnage: 'Ολική χωρητικότητα', volume: 'Όγκος υφάλων', record: (v) => `Μητρώο: ${v}`, range: (a, b) => `Σε τέτοιο πλοίο είναι ${a} έως ${b}`, fromLine: 'Υπολογίστηκε από τις γραμμές του σκάφους',
  },
  origin: {
    title: 'Από πού ήρθε κάθε μέρος', note: 'Το πλοίο χτίστηκε από το δικό του μητρώο και τη δική του φωτογραφία, όχι από πρότυπο.', official: 'Από ανοιχτά μητρώα', typed: 'Από μητρώα ή με το χέρι', measured: 'Μετρήθηκε στη φωτογραφία', guessed: 'Εκτίμηση με κανόνα',
    size: (l, b, d) => `Μήκος ${l}, πλάτος ${b}, βύθισμα ${d} μέτρα`, tonnage: (v) => `Ολική χωρητικότητα ${v}`, angle: (deg) => `Γωνία λήψης, ${deg} μοίρες από το πλάι`, side: (m) => `Ύψος πλευράς, ${m} μέτρα`,
    decks: (d, f) => `${d} επίπεδα υπερκατασκευής, ${f} καπνοδόχοι`, boats: (n) => `${n} σωσίβιες λέμβοι`, skin: 'Χρώμα, τζάμια, ρίγες και γράμματα είναι η ίδια η φωτογραφία', mirrored: 'Η άλλη πλευρά είναι καθρέφτισμα· τα γράμματα διαβάζονται κανονικά', unseen: 'Ύφαλα, καθρέφτης πρύμνης, καταστρώματα και πίσω παράθυρα', width: (m) => `Πλάτος υπερκατασκευής, ${m} μέτρα`,
  },
  identity: {
    title: 'Ταυτότητα', note: 'Ό,τι γράφτηκε με το χέρι σημειώνεται.', imo: 'Αριθμός IMO', mmsi: 'MMSI', flag: 'Σημαία', type: 'Τύπος πλοίου', built: 'Έτος κατασκευής', tonnage: 'Ολική χωρητικότητα', size: 'Μήκος, πλάτος, βύθισμα', typedIn: 'Με το χέρι', sourceUnknown: 'Η πηγή δεν σημειώθηκε', edit: 'Επεξεργασία στοιχείων',
  },
  entry: { title: 'Για είσοδο σε λιμάνι' },
  behind: {
    title: 'Στο παρασκήνιο', note: 'Εδώ εγκρίνονται μόνο έλεγχοι που έτρεξαν πραγματικά.', open: 'Μηχανές και σφραγίδες', fingerprint: 'Αποτύπωμα μοντέλου', fingerprintNote: 'SHA-256, υπολογίστηκε σε αυτή τη συσκευή', prover: 'Πύλη Ada SPARK', proverNote: 'Κανένα εργαλείο απόδειξης δεν εξέτασε αυτό το σκάφος', unverified: 'δεν επαληθεύτηκε',
    network: 'Δίκτυο', networkValue: 'δεν χρησιμοποιήθηκε', networkNote: 'Φωτογραφία και μοντέλο δεν βγήκαν από τη συσκευή',
  },
  rest: { title: 'Αναλυτικό εργαστήριο', note: 'Εταιρεία και ομάδα, έγγραφα, ημερολόγιο, όψεις φωτογραφιών, κάρτα πλοίου, AR και οι άλλοι τρόποι 3D είναι εδώ.', open: 'Άνοιγμα εργαστηρίου' },
};

const f = numbers('fr');
const fr: FleetCopy = {
  locale: 'fr-FR',
  studio: 'Studio de flotte', back: 'Retour', close: 'Fermer', unknown: 'inconnu',
  firstShip: 'Quel est votre premier navire ?', firstShipHint: 'Saisissez son numéro OMI ; les registres ouverts donnent le reste.',
  state: {
    waiting: 'Position demandée.', noPosition: 'Aucune position diffusée en ce moment.', underWay: (kn) => `En route à ${kn} nœuds.`, still: 'À l’arrêt.',
    seenAt: (when) => `Position de ${when}.`, noHeading: 'Cap non diffusé.',
  },
  acts: { voyage: 'Démarrer un voyage', view: 'Vue', files: 'Exporter', ask: 'Demander à CAELUS', add: 'Ajouter un navire', twin: 'Construire d’après la photo', redo: 'Reconstruire' },
  askAbout: (ship) => `Que dois-je faire pour ${ship} ?`,
  yourShips: 'Vos navires', allShips: (n) => `Tous, ${n}`, allTitle: 'Tous les navires', find: 'Nom ou OMI', noneFound: 'Aucun navire de ce nom.',
  noTwin: {
    noPhoto: 'Il n’a pas de photo. Nous ne mettons pas la forme d’un autre navire à sa place ; seule sa vraie longueur est sur l’eau.',
    noLine: 'Il a une photo mais pas encore de jumeau 3D. Seule sa vraie longueur est sur l’eau.',
    noSize: 'Sa longueur, sa largeur ou son tirant d’eau est inconnu : le navire ne peut pas être mis à l’eau.',
  },
  building: 'Le navire est en construction.', cannotDraw: 'Cet appareil n’a pas pu dessiner le navire ; ses caractéristiques sont plus bas.',
  stage: { metres: (m) => `${f(m)} m`, length: (m) => `longueur ${f(m)} m`, beam: (m) => `largeur ${f(m)} m`, height: (m) => `hauteur ${f(m)} m` },
  view: {
    sight: 'Vu de', sights: { side: 'Côté', quarter: 'Trois quarts', bow: 'Proue', stern: 'Poupe', other: 'L’autre côté', above: 'Dessus' },
    hull: 'Coque', looks: { solid: 'Pleine', sources: 'Ses sources', wireframe: 'Filaire', section: 'Coupe', hologram: 'Hologramme' },
    light: 'Lumière', lights: { now: 'Maintenant', evening: 'Soir', night: 'Nuit' },
    sourcesNote: 'Les surfaces turquoise viennent de la photo. Les surfaces ambre rayées viennent d’une règle ou sont en miroir : ce sont des estimations.',
    sectionNote: 'L’intérieur n’a pas été mesuré ; seule la coque se voit.', deckNote: 'Les feux de pont aident à voir ; ils ne disent pas que le navire les a allumés.',
    onlyLight: 'Ce navire n’a pas de jumeau 3D : seule la lumière change.',
    deckLights: 'Feux de pont', sizes: 'Afficher les dimensions', turning: 'Tourner lentement', turnRound: 'Retourner la proue', map: 'Ouvrir sur la carte',
  },
  files: {
    glb: 'Modèle 3D, GLB', glbNote: 'Écrit sur cet appareil, envoyé nulle part', usdz: 'Modèle 3D, USDZ', usdzNote: 'Paquet OpenUSD avec le GLB', usda: 'Texte de scène, USDA', usdaNote: 'OpenUSD lisible',
    none: 'Un fichier demande d’abord le jumeau 3D.', rest: 'Fiche et registres du navire', restNote: 'Dans l’atelier détaillé', failed: 'Le fichier n’a pas pu être écrit.',
  },
  steps: { imo: 'OMI', photo: 'Photo', twin: 'Jumeau 3D', save: 'Enregistrer', cancel: 'Annuler' },
  add: {
    which: 'Quel navire ?', whichHint: 'Le numéro OMI est gravé dans la coque et reste après une vente.', field: 'Numéro OMI à 7 chiffres', get: 'Chercher', getting: 'Lecture des registres',
    found: (name, metres) => `${name}, ${metres} m. Corrigez ce qui manque ou est faux.`, missing: 'Il faut encore', kind: 'Type de navire', kinds: { passenger: 'Passagers', cargo: 'Marchandises', service: 'Service' }, next: 'Continuer',
    photoFound: 'Sa propre photo se trouve dans une archive ouverte.', photoNone: 'Aucune photo ouverte pour ce numéro. Une photo de toute la coque, de côté, suffit.',
    usePhoto: 'Utiliser cette photo', otherPhoto: 'Choisir une autre photo', choosePhoto: 'Choisir une photo', withoutPhoto: 'Continuer sans photo', photoBad: 'Ce fichier ne s’ouvre pas comme une photo.', source: 'Source',
    lineTitle: 'Une ligne de la proue à la poupe', lineHint: 'Faites glisser les bouts là où le navire touche l’eau. Le troisième point est le coin avant de la passerelle, de votre côté.', build: 'Construire le navire', buildingNow: 'Construction',
    readyTitle: (name) => `${name} est prêt`, ready: 'Construit d’après sa photo sur cet appareil. Enregistrez-le pour le garder dans votre flotte.', readyPlain: 'Il est sur l’eau à sa vraie longueur. La photo peut venir plus tard.',
    failsTitle: (name) => `${name} ne correspond pas à son registre`, fails: 'Le navire de la photo ne correspond pas à ces dimensions. C’est peut-être un autre navire, ou la ligne a glissé.',
    save: 'Enregistrer dans ma flotte', saving: 'Enregistrement', lineAgain: 'Revenir à la ligne', saveFailed: 'Le navire n’a pas été enregistré. Votre travail est là ; réessayez.',
    otherWays: 'Autres moyens', otherWaysNote: 'Le modèle d’IA, le jumeau numérique, la photo enveloppée et votre fichier CAO sont dans l’atelier détaillé. Rien ne démarre tout seul.', otherWaysOpen: 'Ouvrir l’atelier détaillé',
  },
  line: {
    points: { bow: 'Proue', stern: 'Poupe', corner: 'Coin de passerelle' }, keys: 'Se déplace aussi avec les flèches',
    states: {
      looking: 'Recherche du contour.', found: 'Contour trouvé, sur cet appareil. Rien n’a été envoyé.', 'no-edge': 'Pas de contour. Placez la ligne sur la flottaison.', 'end-out-of-frame': 'Un bout du navire est hors de l’image. Toute la coque doit se voir.',
    },
    brushes: { add: 'Peindre ce qui manque', remove: 'Effacer ce qui est en trop' }, clearBrush: 'Retirer la peinture',
  },
  now: {
    title: 'En ce moment', note: 'D’après la diffusion du navire et la prévision de mer à cet endroit.', position: 'Position', speed: 'Vitesse', course: (deg) => `route ${deg}°`, destination: 'Destination', wave: 'Vagues', wind: 'Vent', reported: 'Tel que l’équipage l’a saisi',
  },
  proof: {
    title: 'Le navire se prouve-t-il ?',
    verdicts: { holds: 'Le volume de la coque correspond à la jauge officielle.', roughly: 'À peu près. Une photo de l’autre côté ou de face réduit l’écart.', fails: 'Il ne correspond pas. La photo montre peut-être un autre navire, ou la ligne a glissé.', unverified: 'Non vérifié. La jauge officielle est inconnue : rien à quoi comparer le volume.' },
    gap: (pct, more) => `La jauge tirée du volume est ${pct} % ${more ? 'au-dessus' : 'au-dessous'} du registre.`,
    length: 'Longueur', fullness: 'Finesse sous l’eau', tonnage: 'Jauge brute', volume: 'Volume immergé', record: (v) => `Registre : ${v}`, range: (a, b) => `De ${a} à ${b} pour ce type`, fromLine: 'Calculé d’après les lignes de la coque',
  },
  origin: {
    title: 'D’où vient chaque partie', note: 'Le navire est bâti sur son registre et sa photo, pas sur un gabarit.', official: 'Des registres ouverts', typed: 'Des registres ou saisi à la main', measured: 'Mesuré sur la photo', guessed: 'Estimé par une règle',
    size: (l, b, d) => `Longueur ${l}, largeur ${b}, tirant d’eau ${d} mètres`, tonnage: (v) => `Jauge brute ${v}`, angle: (deg) => `Angle de prise de vue, ${deg} degrés du côté`, side: (m) => `Hauteur du bordé, ${m} mètres`,
    decks: (d, n) => `${d} niveaux de superstructure, ${n} cheminées`, boats: (n) => `${n} canots de sauvetage`, skin: 'Peinture, vitres, bandes et lettres sont la photo même', mirrored: 'L’autre côté est en miroir ; les lettres se lisent à l’endroit', unseen: 'Carène, tableau arrière, ponts et fenêtres arrière', width: (m) => `Largeur de la superstructure, ${m} mètres`,
  },
  identity: {
    title: 'Identité', note: 'Une valeur saisie à la main est signalée.', imo: 'Numéro OMI', mmsi: 'MMSI', flag: 'Pavillon', type: 'Type de navire', built: 'Année de construction', tonnage: 'Jauge brute', size: 'Longueur, largeur, tirant d’eau', typedIn: 'Saisi à la main', sourceUnknown: 'Source non notée', edit: 'Modifier les données',
  },
  entry: { title: 'Pour entrer dans un port' },
  behind: {
    title: 'En coulisses', note: 'Seuls les contrôles réellement effectués sont validés ici.', open: 'Moteurs et sceaux', fingerprint: 'Empreinte du modèle', fingerprintNote: 'SHA-256, calculée sur cet appareil', prover: 'Porte Ada SPARK', proverNote: 'Aucun outil de preuve n’a examiné cette coque', unverified: 'non vérifié',
    network: 'Réseau', networkValue: 'non utilisé', networkNote: 'Photo et modèle traités sans quitter cet appareil',
  },
  rest: { title: 'Atelier détaillé', note: 'Société et équipe, documents, journal, angles de photo, fiche du navire, RA et les autres moyens 3D sont ici.', open: 'Ouvrir l’atelier' },
};

export const FLEET_COPY: Record<CaelusLocale, FleetCopy> = { tr, en, el, fr };
