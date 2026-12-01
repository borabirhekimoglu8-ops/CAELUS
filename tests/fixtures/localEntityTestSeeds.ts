/**
 * YALNIZCA TEST İZOLASYON VERİSİ (`tests/**` altında kalır; üretim `src/**` koduna ASLA sızmaz).
 * Mevcut 337 regresyon testinin kullanıcı kasası senaryolarını deterministik olarak besler.
 */
import { localEntityRegistry } from '../../src/data/localEntityRegistry';
import { resetCorporateMemoryForTests } from '../../src/corporate/gbrainPgliteStore';

export function seedLocalEntityRegistryForTests(): void {
  const observedAtIso = '2026-12-01T00:00:00.000Z';

  localEntityRegistry.upsertPortAgents(
    [
      {
        id: 'test-ag-trsef-1',
        unlocode: 'TRSEF',
        agencyName: 'Teos Denizcilik ve Liman Acenteliği A.Ş.',
        registryBody: 'İMEAK DTO & VDA',
        licenseCode: 'DTO-İZM-4812',
        corporateDomain: 'teosmarina.com.tr',
        quayAddress: 'Sığacık Mah. Akkum Cad. Hudut İskelesi No:4, Seferihisar',
        phone: '+90 232 745 80 80',
        servicesTr: ['Yolcu Gemisi Acenteliği', 'Hudut Manifesto', 'Palamar & Yakıt İkmali'],
        isOfficialChamberMember: true,
        hasCorporateSslDomain: true,
        hasPhysicalQuayOffice: true,
        hasVisaManifestAuth: true,
        yearsActive: 14,
      },
      {
        id: 'test-ag-grsmi-1',
        unlocode: 'GRSMI',
        agencyName: 'Samos Port Maritime Agency S.A.',
        registryBody: 'YNANP (Yunanistan Denizcilik Bakanlığı)',
        licenseCode: 'YNANP-SAM-0194',
        corporateDomain: 'samosshipping.gr',
        quayAddress: 'Themistokli Sofouli 27, Vathy Port, 83100 Samos',
        phone: '+30 22730 27337',
        servicesTr: ['Yunan Liman Giriş-Çıkış İzni', 'Schengen Kapıda Vize Koordinasyonu'],
        isOfficialChamberMember: true,
        hasCorporateSslDomain: true,
        hasPhysicalQuayOffice: true,
        hasVisaManifestAuth: true,
        yearsActive: 18,
      },
    ],
    { observedAtIso }
  );

  localEntityRegistry.upsertCompetitors(
    [
      {
        corridorKey: 'TRSEF-GRSMI',
        originUnlocode: 'TRSEF',
        destUnlocode: 'GRSMI',
        routeLabelTr: 'Sığacık (Seferihisar) – Samos',
        operatorName: 'İDO (İstanbul Deniz Otobüsleri)',
        vesselTypeTr: '38.8m Yüksek Hızlı Katamaran (449 Yolcu)',
        durationMinutes: 60,
        oneWayAdultEur: 35,
        sameDayReturnEur: 45,
        openReturnEur: 60,
        weeklyFrequency: 7,
        notesTr: 'Test kasası koridor kaydı.',
      },
      {
        corridorKey: 'TRSEF-GRSMI',
        originUnlocode: 'TRSEF',
        destUnlocode: 'GRSMI',
        routeLabelTr: 'Sığacık (Seferihisar) – Samos',
        operatorName: 'Turyol',
        vesselTypeTr: 'Hızlı Yolcu Gemisi (350–400 Yolcu)',
        durationMinutes: 75,
        oneWayAdultEur: 32,
        sameDayReturnEur: 40,
        openReturnEur: 55,
        weeklyFrequency: 7,
        notesTr: 'Test kasası koridor kaydı.',
      },
    ],
    { observedAtIso }
  );

  localEntityRegistry.upsertCertificates(
    [
      { certId: 'pssc', issuedIso: '2026-03-10', expiryIso: '2027-03-09' },
      { certId: 'hsc_safety', issuedIso: '2026-06-20', expiryIso: '2027-06-19' },
      { certId: 'hsc_permit', issuedIso: '2026-02-16', expiryIso: '2027-02-15' },
      { certId: 'class', issuedIso: '2023-09-14', expiryIso: '2028-09-13' },
      { certId: 'load_line', issuedIso: '2022-02-01', expiryIso: '2027-01-31' },
      { certId: 'iopp', issuedIso: '2021-12-31', expiryIso: '2026-12-31' },
      { certId: 'ism_doc', issuedIso: '2023-05-01', expiryIso: '2028-04-30' },
      { certId: 'ism_smc', issuedIso: '2022-12-01', expiryIso: '2027-11-30' },
      { certId: 'issc', issuedIso: '2021-11-21', expiryIso: '2026-11-20' },
      { certId: 'mlc', issuedIso: '2023-03-01', expiryIso: '2028-02-28' },
      { certId: 'ispp', issuedIso: '2022-01-31', expiryIso: '2027-01-30' },
      { certId: 'iapp', issuedIso: '2022-03-02', expiryIso: '2027-03-01' },
      { certId: 'gmdss', issuedIso: '2025-12-21', expiryIso: '2026-12-20' },
      { certId: 'safe_manning', issuedIso: '2024-05-16', expiryIso: '2029-05-15' },
      { certId: 'tonnage', issuedIso: null, expiryIso: null },
      { certId: 'pi', issuedIso: '2026-02-21', expiryIso: '2027-02-20' },
      { certId: 'bunker', issuedIso: '2026-02-21', expiryIso: '2027-02-20' },
      { certId: 'pax_liability', issuedIso: '2026-02-21', expiryIso: '2027-02-20' },
    ],
    { observedAtIso }
  );

  localEntityRegistry.upsertSupplierQuotes(
    [
      {
        id: 'bunkering-1',
        labelTr: 'Ege Deniz İkmal Teklifi #1',
        category: 'bunkering',
        amount: 820,
        currency: 'EUR',
        paymentTermDays: 30,
        leadTimeDays: 3,
        qualityScore: 88,
      },
      {
        id: 'bunkering-2',
        labelTr: 'Ege Deniz İkmal Teklifi #2',
        category: 'bunkering',
        amount: 771,
        currency: 'EUR',
        paymentTermDays: 15,
        leadTimeDays: 5,
        qualityScore: 79,
      },
      {
        id: 'bunkering-3',
        labelTr: 'Ege Deniz İkmal Teklifi #3',
        category: 'bunkering',
        amount: 33341,
        currency: 'TRY',
        paymentTermDays: 45,
        leadTimeDays: 2,
        qualityScore: 93,
      },
    ],
    { observedAtIso }
  );

  localEntityRegistry.upsertSupplierScorecards(
    [
      {
        id: 'sup-1',
        labelTr: 'Kasa Tedarikçisi #1 — Yakıt',
        category: 'bunkering',
        onTimeDeliveryPct: 96,
        qualityPct: 94,
        priceVariancePct: 1.2,
        incidentCount: 0,
      },
      {
        id: 'sup-2',
        labelTr: 'Kasa Tedarikçisi #2 — Römorkör',
        category: 'towage',
        onTimeDeliveryPct: 86,
        qualityPct: 84,
        priceVariancePct: 3.5,
        incidentCount: 1,
      },
      {
        id: 'sup-3',
        labelTr: 'Kasa Tedarikçisi #3 — Yedek Parça',
        category: 'spares',
        onTimeDeliveryPct: 71,
        qualityPct: 74,
        priceVariancePct: 6.0,
        incidentCount: 3,
      },
    ],
    { observedAtIso }
  );

  localEntityRegistry.upsertTariffDocuments(
    [
      {
        id: 'comp-turyol-screenshot',
        labelTr: 'Turyol Web Ekran Görüntüsü • Sığacık – Samos Yaz Tarifesi',
        filename: 'turyol_sigacik_samos_web_screenshot_2026.png',
        sourceFormat: 'screenshot_image',
        rawText:
          'TURYOL DENİZ TAŞIMACILIĞI — SIĞACIK (TRSEF) -> SAMOS VATHY (GRSMI)\n' +
          'Hızlı Katamaran (380 Yolcu) • Süre: 65 dk\n' +
          '08:00 Kalkış Sığacık → 09:05 Samos | Tek Yön: 29 EUR | Günübirlik Gidiş-Dönüş: 37 EUR | Açık Dönüş: 52 EUR\n' +
          '17:30 Kalkış Samos → 18:35 Sığacık | Tek Yön: 29 EUR | Günübirlik Gidiş-Dönüş: 37 EUR | Açık Dönüş: 52 EUR\n',
      },
      {
        id: 'comp-meander-pdf',
        labelTr: 'Meander Travel PDF Broşür • Kuşadası – Samos Tarifesi',
        filename: 'meander_kusadasi_samos_tariff_2026.pdf',
        sourceFormat: 'pdf_brochure',
        rawText:
          'MEANDER TRAVEL — KUŞADASI (TRKUS) - SAMOS (GRSMI) SUMMER SCHEDULE 2026\n' +
          'Fast Catamaran • 50 min crossing\n' +
          '08:30 Departure Kusadasi - 09:20 Vathy | Adult One-Way: 34 EUR | Same-Day Return: 44 EUR | Open Return: 55 EUR\n' +
          '18:00 Departure Vathy - 18:50 Kusadasi | Adult One-Way: 34 EUR | Same-Day Return: 44 EUR | Open Return: 55 EUR\n',
      },
    ],
    { observedAtIso }
  );

  localEntityRegistry.upsertMeetingTranscripts(
    [
      {
        id: 'vhf-ch12-samos',
        labelTr: 'VHF Ch 12 • Samos Liman Yaklaşma & Rıhtım Koordinasyonu',
        channel: 'VHF Ch 12 (Liman)',
        corridorCode: 'TRSEF-GRSMI',
        transcript:
          'Kaptan: VHF Ch 12 Samos Liman Kontrol, M/V İDO EGE (IMO 8607933) 15 dakika içinde mendirek ağzında olacak.\n' +
          'Liman Kontrol: Rıhtım 3 kuzey rüzgarı 24 kt nedeniyle dalgalı, rıhtım 2 rüzgar altı tahsis edildi; 40 dakika içinde yolcu tahliyesini bitirin.\n' +
          'Operasyon: Karar verildi — Meltemli günlerde Samos Vathy rıhtım 2 öncelikli kullanılacak ve e-Manifesto 48 saat önce acenteye iletilecek. Yarın 16:00 tarihine kadar acente protokolünü imzalayalım.\n' +
          'Başmühendis: Sancak su jeti keçe sıcaklık sensörü kontrol edilecek, 2026-06-22 tarihine kadar DNV sörvey ön raporu hazırlanmalı.',
      },
      {
        id: 'board-summer-capacity',
        labelTr: 'Yönetim Kurulu • Yaz Sezonu Ek Sefer & Yakıt Koruma Kararı',
        channel: 'Yönetim Kurulu Toplantısı',
        corridorCode: 'TRSEF-GRSMI',
        transcript:
          'Genel Müdür: Seferihisar – Samos hattında Cuma-Pazar ek akşam seferi açılmasına karar verildi; yıllık beklenen FAVÖK katkısı 320.000 EUR.\n' +
          'Finans Direktörü: Temmuz-Ağustos yakıt alımının %50 sabit fiyatlı sözleşmeye bağlanmasına karar verildi; tahmini 140.000 EUR tasarruf.\n' +
          'Operasyon Müdürü: Sığacık gümrük polis ekibiyle akşam 20:30 mesai uzatma iznini 25 Haziran 2026 tarihine kadar tamamlayacağız.\n' +
          'Teknik Müdür: IMO 8607933 gemisi için yedek su jeti pervane siparişi bu hafta Cuma 17:00 saatine kadar geçilmeli.',
      },
    ],
    { observedAtIso }
  );

  resetCorporateMemoryForTests({
    decisions: [
      {
        decision_title: 'Seferihisar – Samos Yaz Sezonu Günlük 2 Sefer Tahsisi',
        corridor_code: 'TRSEF-GRSMI',
        citation_source: 'Ege Hat Fizibilite Kurulu Kararı #2026-04',
        expected_annual_ebitda_eur: 945000,
        created_at: '2026-03-28',
      },
      {
        decision_title: 'Yüksek Hızlı Katamaran Su Jeti Koruyucu Bakım Sözleşmesi',
        corridor_code: 'FILO-GENEL',
        citation_source: 'Teknik İşletme ve Türk Loydu Sörvey Planı #2026-02',
        expected_annual_ebitda_eur: 185000,
        created_at: '2026-02-14',
      },
    ],
    documents: [
      {
        doc_title: 'Yüksek Hızlı Tekne İşletme Emniyet Belgesi (HSC)',
        doc_type: 'Klas ve Bayrak Sertifikası',
        vessel_imo: '8607933',
        valid_until: '2027-04-30',
      },
      {
        doc_title: 'Uluslararası Yolcu Mali Mesuliyet Mavi Kartı (Atina Sözleşmesi)',
        doc_type: 'P&I Sigorta Poliçesi',
        vessel_imo: '8607933',
        valid_until: '2027-02-20',
      },
      {
        doc_title: 'Samos Vathy Limanı Yaz Sezonu Rıhtım Yanaşma Tahsisi',
        doc_type: 'Liman Başkanlığı İzni',
        vessel_imo: '8607919',
        valid_until: '2026-10-31',
      },
    ],
  });
}
