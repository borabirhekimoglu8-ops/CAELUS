/**
 * Liman Otoriteleri Dizini (Türkiye ve Yunanistan denizcilik/sınır makamları).
 * İlke: Telefon, e-posta veya sokak adresi UYDURULMAZ ("Doğrulanacak" bırakılır);
 * yalnızca bilinen resmi kurum adları, görev alanları ve resmi kurumsal alan adları listelenir.
 */

export interface PortAuthorityEntry {
  id: string;
  country: 'TR' | 'GR';
  nameTr: string;
  localName: string;
  roleTr: string;
  notificationTriggerTr: string;
  officialDomain: string;
  /** Yerel liman şubesi iletişim bilgisi uydurulmaz. */
  contactNoteTr: string;
  /** Kurum doğrulama güvenilirliği (0–100). */
  reliability: number;
  asOfIso: string;
}

export const PORT_AUTHORITIES: readonly PortAuthorityEntry[] = [
  {
    id: 'tr-liman-baskanligi',
    country: 'TR',
    nameTr: 'Bölge Liman Başkanlığı (UAB Denizcilik GM)',
    localName: 'Ulaştırma ve Altyapı Bakanlığı — Liman Başkanlığı',
    roleTr: 'Liman giriş/çıkış izni (ordino), gemi sörvey/PSC ve rıhtım denetimi',
    notificationTriggerTr: 'Varıştan en az 24 saat önce ön bildirim + FAL 1–7 beyanları',
    officialDomain: 'denizcilik.uab.gov.tr',
    contactNoteTr: 'Doğrulanacak — ilgili ilçe Liman Başkanlığı rehberinden ekleyin',
    reliability: 92,
    asOfIso: '2026-11-01T00:00:00Z',
  },
  {
    id: 'tr-kiyi-emniyeti',
    country: 'TR',
    nameTr: 'Kıyı Emniyeti Genel Müdürlüğü (KEGM)',
    localName: 'Kıyı Emniyeti Genel Müdürlüğü — GTH / VTS',
    roleTr: 'Kılavuzluk, römorkaj, seyir yardımcıları, arama-kurtarma ve GTH (VTS)',
    notificationTriggerTr: 'Boğaz/liman yaklaşımında VHF GTH çağrısı ve kılavuzluk talebi',
    officialDomain: 'kiyiemniyeti.gov.tr',
    contactNoteTr: 'Doğrulanacak — bölge kılavuzluk istasyonu numarasını SMS planından ekleyin',
    reliability: 94,
    asOfIso: '2026-11-01T00:00:00Z',
  },
  {
    id: 'tr-sahil-guvenlik',
    country: 'TR',
    nameTr: 'Sahil Güvenlik Komutanlığı',
    localName: 'T.C. İçişleri Bakanlığı Sahil Güvenlik Komutanlığı',
    roleTr: 'Deniz emniyeti, arama-kurtarma (SAR) ve deniz kirliliği müdahalesi',
    notificationTriggerTr: 'Acil durum (SAR / çatma / kirlilik) ve güvenlik olayları — anında',
    officialDomain: 'sg.gov.tr',
    contactNoteTr: 'Doğrulanacak — yerel komutanlık hattını acil planınızdan ekleyin',
    reliability: 94,
    asOfIso: '2026-11-01T00:00:00Z',
  },
  {
    id: 'tr-gumruk',
    country: 'TR',
    nameTr: 'Gümrük Müdürlüğü ve Gümrük Muhafaza',
    localName: 'T.C. Ticaret Bakanlığı — Gümrükler Genel Müdürlüğü',
    roleTr: 'Yolcu/araç/yük gümrük işlemleri, kumanya ve duty-free denetimi',
    notificationTriggerTr: 'Varış öncesi elektronik özet beyan ve yolcu/araç manifestosu',
    officialDomain: 'ticaret.gov.tr',
    contactNoteTr: 'Doğrulanacak — liman gümrük müdürlüğü iletişimini ekleyin',
    reliability: 90,
    asOfIso: '2026-11-01T00:00:00Z',
  },
  {
    id: 'tr-pasaport-goc',
    country: 'TR',
    nameTr: 'Deniz Hudut Kapısı Pasaport Bürosu',
    localName: 'Emniyet Genel Müdürlüğü / Göç İdaresi Başkanlığı',
    roleTr: 'Uluslararası yolcu/mürettebat pasaport giriş-çıkış kontrolü',
    notificationTriggerTr: 'Sefer öncesi FAL 5 (Mürettebat) ve FAL 6 (Yolcu) listesi',
    officialDomain: 'goc.gov.tr',
    contactNoteTr: 'Doğrulanacak — hudut kapısı şube numarasını ekleyin',
    reliability: 88,
    asOfIso: '2026-11-01T00:00:00Z',
  },
  {
    id: 'tr-liman-saglik',
    country: 'TR',
    nameTr: 'Türkiye Hudut ve Sahiller Sağlık GM',
    localName: 'Sağlık Bakanlığı — Sahil Sağlık Denetleme Merkezi',
    roleTr: 'Deniz Sağlık Bildirimi (MDH), gemi sağlık sertifikası (SSCEC/SSCC)',
    notificationTriggerTr: 'Uluslararası varış öncesi Deniz Sağlık Bildirimi (MDH)',
    officialDomain: 'hssgm.gov.tr',
    contactNoteTr: 'Doğrulanacak — liman sağlık denetleme merkezi numarasını ekleyin',
    reliability: 90,
    asOfIso: '2026-11-01T00:00:00Z',
  },
  {
    id: 'gr-limeniko',
    country: 'GR',
    nameTr: 'Yunanistan Sahil Güvenliği / Liman Başkanlığı',
    localName: 'Λιμενικό Σώμα — Ελληνική Ακτοφυλακή (Limenarcheio)',
    roleTr: 'Yunan limanlarında giriş/çıkış izni, rıhtım tahsisi, PSC ve SAR',
    notificationTriggerTr: 'Varıştan 24 saat önce EMSWe / FAL 1–7 bildirimi',
    officialDomain: 'hcg.gr',
    contactNoteTr: 'Doğrulanacak — ada Limenarcheio iletişimini yerel acenteden teyit edin',
    reliability: 92,
    asOfIso: '2026-11-01T00:00:00Z',
  },
  {
    id: 'gr-ynanp',
    country: 'GR',
    nameTr: 'Yunanistan Denizcilik ve Ada Politikası Bakanlığı',
    localName: 'Υπουργείο Ναυτιλίας και Νησιωτικής Πολιτικής (ΥΝΑΝΠ)',
    roleTr: 'Hat izinleri, kabotaj ve yolcu gemisi mevzuat düzenlemeleri',
    notificationTriggerTr: 'Sezonluk hat başvurusu ve tarife değişiklik bildirimleri',
    officialDomain: 'ynanp.gr',
    contactNoteTr: 'Doğrulanacak — resmi bakanlık iletişim kanallarından teyit edin',
    reliability: 92,
    asOfIso: '2026-11-01T00:00:00Z',
  },
  {
    id: 'gr-customs-aade',
    country: 'GR',
    nameTr: 'Yunanistan Gümrük İdaresi (AADE)',
    localName: 'Ανεξάρτητη Αρχή Δημοσίων Εσόδων — Τελωνείο (ΑΑΔΕ)',
    roleTr: 'AB dışı gelişlerde gümrük, araç ve gemi kumanya kontrolü',
    notificationTriggerTr: 'Varış öncesi FAL 2/3/4 ve gümrük beyanı',
    officialDomain: 'aade.gr',
    contactNoteTr: 'Doğrulanacak — ilgili ada gümrük ofisini acenteden teyit edin',
    reliability: 90,
    asOfIso: '2026-11-01T00:00:00Z',
  },
  {
    id: 'gr-border-police',
    country: 'GR',
    nameTr: 'Yunanistan Sınır Polisi (Schengen / Kapıda Vize)',
    localName: 'Ελληνική Αστυνομία — Έλεγχος Διαβατηρίων',
    roleTr: 'Schengen sınır geçiş kontrolü ve Doğu Ege kapıda vize işlemleri',
    notificationTriggerTr: 'Yolcu manifestosu (FAL 6) ve kapıda vize ön başvuru dosyaları (≥24–48 saat önce)',
    officialDomain: 'astynomia.gr',
    contactNoteTr: 'Doğrulanacak — ada pasaport kontrol bürosunu yerel acenteden teyit edin',
    reliability: 90,
    asOfIso: '2026-11-01T00:00:00Z',
  },
];

export function filterAuthorities(params: {
  country: 'ALL' | 'TR' | 'GR';
  query: string;
}): PortAuthorityEntry[] {
  const q = params.query.trim().toLocaleLowerCase('tr-TR');
  return PORT_AUTHORITIES.filter((a) => {
    if (params.country !== 'ALL' && a.country !== params.country) return false;
    if (!q) return true;
    const hay = `${a.nameTr} ${a.localName} ${a.roleTr} ${a.officialDomain}`.toLocaleLowerCase('tr-TR');
    return hay.includes(q);
  });
}
