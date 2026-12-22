import type { CaelusLocale } from '../../i18n';

export interface ObjectsLocaleCopy {
  // Ship Page (Filo)
  readonly shipKicker: string;
  readonly shipEmptyTitle: string;
  readonly shipEmptySub: string;
  readonly shipPositionLabel: string;
  readonly shipPositionNone: string;
  readonly shipNextPortLabel: string;
  readonly shipEtaLabel: string;
  readonly shipSeaStateLabel: string;
  readonly shipCertRingTitle: string;
  readonly shipCertRingEmpty: string;
  readonly shipCertRingSummary: (valid: number, expiring: number, expired: number) => string;
  readonly shipDocsLabel: string;
  readonly shipLogbookLabel: string;
  readonly shipReadinessLabel: string;
  readonly shipFocusTwinBtn: string;
  readonly shipStartVoyageBtn: string;
  readonly shipReadinessAllowed: string;
  readonly shipReadinessBlocked: string;
  readonly shipReadinessUnknown: string;
  readonly shipPendingQueryNote: (query: string) => string;

  // Sefer Workspace Header
  readonly seferKicker: string;
  readonly seferTabPort: string;
  readonly seferTabVoyage: string;
  readonly seferTabWizard: string;
  readonly seferOpenRouteTool: string;

  // Port Page (Sefer)
  readonly portSelectLabel: string;
  readonly portChooseOption: string;
  readonly portChooseHint: string;
  readonly portReqTitle: string;
  readonly portReqSummary: (req: number, cond: number) => string;
  readonly portAuthorityLabel: string;
  readonly portPscLabel: string;
  readonly portWeatherTitle: string;
  readonly portWeatherNowLabel: string;
  readonly portWeatherTomorrowLabel: string;
  readonly portTideLabel: string;
  readonly portAgentsTitle: string;
  readonly portAgentsNone: string;
  readonly portAgentsCount: (n: number) => string;
  readonly portActivityTitle: string;
  readonly portActivityNotCovered: string;
  readonly portChokepointLabel: string;
  readonly portWarningsTitle: string;
  readonly portWarningsNone: string;
  readonly portWarningsCount: (n: number) => string;

  // Voyage Page (Sefer)
  readonly voyageTitle: string;
  readonly voyageEmptyTitle: string;
  readonly voyageEmptySub: string;
  readonly voyageRouteLabel: string;
  readonly voyageDistanceLabel: string;
  readonly voyageEtaBandLabel: string;
  readonly voyageEtaBandNote: string;
  readonly voyageWeatherAlongLabel: string;
  readonly voyageLegOrigin: string;
  readonly voyageLegMidpoint: string;
  readonly voyageLegDest: string;
  readonly voyageCostsLabel: string;
  readonly voyageCostsNeedRoute: string;
  readonly voyageFuelLabel: string;
  readonly voyageEtsLabel: string;
  readonly voyagePortDuesLabel: string;
  readonly voyageNetLabel: string;

  // Sefer Başlat Wizard (5-step flow)
  readonly wizardTitle: string;
  readonly wizardSteps: readonly [string, string, string, string, string];
  readonly wizardStep1ShipHint: string;
  readonly wizardImoPlaceholder: string;
  readonly wizardStep2Origin: string;
  readonly wizardStep2Dest: string;
  readonly wizardStep3CargoType: string;
  readonly wizardStep3Tonnage: string;
  readonly wizardCargoTypes: Record<string, string>;
  readonly wizardStep4DocsTitle: string;
  readonly wizardStep4CertMatched: (have: number, req: number) => string;
  readonly wizardStep5AgentTitle: string;
  readonly wizardBackBtn: string;
  readonly wizardNextBtn: string;
  readonly wizardLaunchBtn: string;
  readonly wizardSavedNotice: string;
  readonly unknownText: string;
  readonly noDataText: string;
  readonly methodAis: string;
  readonly methodOfficialPort: string;
  readonly methodWeatherModel: string;
  readonly methodZ3Precheck: string;
  readonly methodSpeedBand: string;
  readonly methodCommercialEst: string;
  readonly methodPortWatch: string;
  readonly methodNavarea: string;
  readonly methodVaultStore: string;
}

export const OBJECTS_COPY_BY_LOCALE: Record<CaelusLocale, ObjectsLocaleCopy> = {
  tr: {
    shipKicker: 'FİLO · CANLI GEMİ SAYFASI',
    shipEmptyTitle: 'Gemi seçilmedi',
    shipEmptySub: 'Aşağıdaki IMO arama adımından bir gemi seçin veya 7 haneli IMO girin; konum, sertifika halkası ve liman hazırlığı burada görünür.',
    shipPositionLabel: 'Canlı konum',
    shipPositionNone: 'Açık AIS konum verisi yok',
    shipNextPortLabel: 'Sonraki liman',
    shipEtaLabel: 'Tahmini varış (ETA)',
    shipSeaStateLabel: 'Gemide deniz durumu',
    shipCertRingTitle: 'Sertifika halkası',
    shipCertRingEmpty: 'Kayıtlı sertifika yok',
    shipCertRingSummary: (v, e, x) => `${v} geçerli · ${e} yaklaşıyor · ${x} süresi dolmuş`,
    shipDocsLabel: 'Belgeler',
    shipLogbookLabel: 'Seyir defteri',
    shipReadinessLabel: 'Liman giriş hazırlığı',
    shipFocusTwinBtn: '3B ikiz sahnesine in',
    shipStartVoyageBtn: 'Sefer başlat',
    shipReadinessAllowed: 'Girişe uygun (SAT)',
    shipReadinessBlocked: 'Kural engeli var (UNSAT)',
    shipReadinessUnknown: 'Eksik veri (bilinmiyor)',
    shipPendingQueryNote: (q) => `Çekirdek araması: "${q}" — aşağıdan gemi IMO numarasını veya adını seçin.`,

    seferKicker: 'SEFER · LİMAN, SEFER VE AKIŞ',
    seferTabPort: 'Liman Sayfası',
    seferTabVoyage: 'Sefer Sayfası',
    seferTabWizard: 'Sefer Başlat',
    seferOpenRouteTool: 'Rota planlayıcı aracı',

    portSelectLabel: 'Liman seç',
    portChooseOption: 'Liman seçin',
    portChooseHint: 'Bilgileri görmek için bir liman seçin.',
    portReqTitle: 'Giriş gereklilikleri ve otoriteler',
    portReqSummary: (r, c) => `${r} zorunlu · ${c} koşullu gereklilik`,
    portAuthorityLabel: 'Otorite',
    portPscLabel: 'PSC rejimi',
    portWeatherTitle: 'Hava ve gelgit (Şimdi + Yarın)',
    portWeatherNowLabel: 'Şu an',
    portWeatherTomorrowLabel: 'Yarın (+24 sa)',
    portTideLabel: 'Gelgit aralığı',
    portAgentsTitle: 'Doğrulanmış acenteler',
    portAgentsNone: 'Açık kayıtlarda doğrulanmış acente bulunamadı.',
    portAgentsCount: (n) => `${n} acente kaydı bulundu`,
    portActivityTitle: 'Liman etkinliği ve dar boğazlar',
    portActivityNotCovered: 'IMF PortWatch uydu AIS kapsamında değil',
    portChokepointLabel: 'Yakın geçit',
    portWarningsTitle: 'Seyir uyarıları (250 NM)',
    portWarningsNone: 'Aktif koordinatlı NAVAREA uyarısı yok.',
    portWarningsCount: (n) => `${n} aktif seyir uyarısı`,

    voyageTitle: 'Aktif ve kayıtlı sefer',
    voyageEmptyTitle: 'Henüz kayıtlı sefer yok',
    voyageEmptySub: 'Sefer Başlat sihirbazı ile gemi → liman → yük → belge → acente akışını tamamlayın.',
    voyageRouteLabel: 'Rota',
    voyageDistanceLabel: 'Deniz mesafesi',
    voyageEtaBandLabel: 'ETA ve belirsizlik aralığı',
    voyageEtaBandNote: '±1,5 kn hız / hava sapma bandı tahmini',
    voyageWeatherAlongLabel: 'Rota boyunca deniz havası',
    voyageLegOrigin: 'Kalkış',
    voyageLegMidpoint: 'Orta nokta',
    voyageLegDest: 'Varış',
    voyageCostsLabel: 'Sefer maliyet tahmini',
    voyageCostsNeedRoute: 'Kalkış ve varış limanı seçildiğinde hesaplanır.',
    voyageFuelLabel: 'Yakıt / gün',
    voyageEtsLabel: 'EU ETS / gün',
    voyagePortDuesLabel: 'Liman resmi / gün',
    voyageNetLabel: 'Net marj / gün',

    wizardTitle: 'Sefer Başlat (5 Adım)',
    wizardSteps: ['1. Gemi', '2. Liman', '3. Yük', '4. Belgeler', '5. Acente'],
    wizardStep1ShipHint: 'Filodan bir gemi seçin veya 7 haneli IMO girin',
    wizardImoPlaceholder: '7 haneli IMO (ör. 9074729)',
    wizardStep2Origin: 'Kalkış limanı',
    wizardStep2Dest: 'Varış limanı',
    wizardStep3CargoType: 'Yük / gemi sınıfı',
    wizardStep3Tonnage: 'Planlanan yük tonajı (ton, isteğe bağlı)',
    wizardCargoTypes: {
      container: 'Konteyner',
      dry_bulk: 'Dökme yük',
      tanker_clean: 'Tanker',
      ro_pax: 'Ro-Pax / Feribot',
      general_cargo: 'Genel kargo',
    },
    wizardStep4DocsTitle: 'Varış limanı için gereken belgeler ve sertifikalar',
    wizardStep4CertMatched: (have, req) => `Kayıtlı sertifika: ${have} · Liman zorunlu kalem: ${req}`,
    wizardStep5AgentTitle: 'Varış limanı acenteleri ve seferi kaydet',
    wizardBackBtn: 'Geri',
    wizardNextBtn: 'Sonraki adım',
    wizardLaunchBtn: 'Seferi kaydet ve aç',
    wizardSavedNotice: 'Sefer kaydedildi ve Sefer Sayfasına aktarıldı.',
    unknownText: 'Bilinmiyor',
    noDataText: 'Veri yok',
    methodAis: 'Canlı AIS konumu',
    methodOfficialPort: 'Resmi IMO / Ulusal kural kataloğu',
    methodWeatherModel: 'CAELUS Hava / Open-Meteo deniz modeli',
    methodZ3Precheck: 'Z3 Durum Motoru kural denetimi',
    methodSpeedBand: 'Mesafe / hız ±1,5 kn belirsizlik bandı',
    methodCommercialEst: '6 kanallı ticari planlama tahmini',
    methodPortWatch: 'IMF PortWatch uydu AIS istatistiği',
    methodNavarea: 'NGA MSI resmi NAVAREA yayını',
    methodVaultStore: 'Yerel tarayıcı kasa kaydı',
  },
  en: {
    shipKicker: 'FLEET · LIVE SHIP PAGE',
    shipEmptyTitle: 'No ship selected',
    shipEmptySub: 'Pick a ship or enter a 7-digit IMO below to view live position, certificate ring, logbook, and port-entry readiness.',
    shipPositionLabel: 'Live position',
    shipPositionNone: 'No live AIS fix available',
    shipNextPortLabel: 'Next port',
    shipEtaLabel: 'Estimated arrival (ETA)',
    shipSeaStateLabel: 'Sea state at ship',
    shipCertRingTitle: 'Certificate ring',
    shipCertRingEmpty: 'No certificates entered',
    shipCertRingSummary: (v, e, x) => `${v} valid · ${e} expiring · ${x} expired`,
    shipDocsLabel: 'Documents',
    shipLogbookLabel: 'Deck logbook',
    shipReadinessLabel: 'Port-entry readiness',
    shipFocusTwinBtn: 'Focus 3D twin stage',
    shipStartVoyageBtn: 'Start voyage',
    shipReadinessAllowed: 'Allowed (SAT)',
    shipReadinessBlocked: 'Blocked by rule (UNSAT)',
    shipReadinessUnknown: 'Missing facts (unknown)',
    shipPendingQueryNote: (q) => `Core lookup: "${q}" — select the ship or enter its 7-digit IMO below.`,

    seferKicker: 'VOYAGE · PORT, VOYAGE & WORKFLOW',
    seferTabPort: 'Port Page',
    seferTabVoyage: 'Voyage Page',
    seferTabWizard: 'Start Voyage',
    seferOpenRouteTool: 'Route planner tool',

    portSelectLabel: 'Select port',
    portChooseOption: 'Choose a port',
    portChooseHint: 'Choose a port to see its details.',
    portReqTitle: 'Entry requirements & authorities',
    portReqSummary: (r, c) => `${r} required · ${c} conditional items`,
    portAuthorityLabel: 'Authority',
    portPscLabel: 'PSC regime',
    portWeatherTitle: 'Weather & tide (Now + Tomorrow)',
    portWeatherNowLabel: 'Now',
    portWeatherTomorrowLabel: 'Tomorrow (+24 h)',
    portTideLabel: 'Tide range',
    portAgentsTitle: 'Verified agents',
    portAgentsNone: 'No verified agents found in open registry.',
    portAgentsCount: (n) => `${n} registered agent records`,
    portActivityTitle: 'Port activity & chokepoints',
    portActivityNotCovered: 'Not covered by IMF PortWatch satellite AIS',
    portChokepointLabel: 'Nearest chokepoint',
    portWarningsTitle: 'Navigational warnings (250 NM)',
    portWarningsNone: 'No active coordinated NAVAREA warnings nearby.',
    portWarningsCount: (n) => `${n} active navigational warnings`,

    voyageTitle: 'Active & saved voyage',
    voyageEmptyTitle: 'No saved voyages yet',
    voyageEmptySub: 'Use the Start Voyage wizard to walk through ship -> port -> cargo -> documents -> agent.',
    voyageRouteLabel: 'Route',
    voyageDistanceLabel: 'Sea distance',
    voyageEtaBandLabel: 'ETA with uncertainty band',
    voyageEtaBandNote: '±1.5 kn speed / weather uncertainty estimate',
    voyageWeatherAlongLabel: 'Weather along the route',
    voyageLegOrigin: 'Origin',
    voyageLegMidpoint: 'Midpoint',
    voyageLegDest: 'Destination',
    voyageCostsLabel: 'Voyage cost estimate',
    voyageCostsNeedRoute: 'Computed once origin and destination ports are selected.',
    voyageFuelLabel: 'Fuel / day',
    voyageEtsLabel: 'EU ETS / day',
    voyagePortDuesLabel: 'Port dues / day',
    voyageNetLabel: 'Net margin / day',

    wizardTitle: 'Start Voyage (5 Steps)',
    wizardSteps: ['1. Ship', '2. Port', '3. Cargo', '4. Documents', '5. Agent'],
    wizardStep1ShipHint: 'Choose a fleet ship or enter a 7-digit IMO number',
    wizardImoPlaceholder: '7-digit IMO (e.g. 9074729)',
    wizardStep2Origin: 'Origin port',
    wizardStep2Dest: 'Destination port',
    wizardStep3CargoType: 'Cargo / vessel class',
    wizardStep3Tonnage: 'Planned cargo tonnage (t, optional)',
    wizardCargoTypes: {
      container: 'Container',
      dry_bulk: 'Dry bulk',
      tanker_clean: 'Tanker',
      ro_pax: 'Ro-Pax / Ferry',
      general_cargo: 'General cargo',
    },
    wizardStep4DocsTitle: 'Required port-entry documents & certificates',
    wizardStep4CertMatched: (have, req) => `Entered certificates: ${have} · Port mandatory items: ${req}`,
    wizardStep5AgentTitle: 'Verified port agents & save voyage',
    wizardBackBtn: 'Back',
    wizardNextBtn: 'Next step',
    wizardLaunchBtn: 'Save & open voyage',
    wizardSavedNotice: 'Voyage saved and opened on Voyage Page.',
    unknownText: 'Unknown',
    noDataText: 'No data',
    methodAis: 'Live AIS fix',
    methodOfficialPort: 'Official IMO / National rule catalog',
    methodWeatherModel: 'CAELUS Weather / Open-Meteo marine model',
    methodZ3Precheck: 'Z3 Situation Engine rule evaluation',
    methodSpeedBand: 'Distance / speed ±1.5 kn uncertainty band',
    methodCommercialEst: '6-channel commercial planning estimate',
    methodPortWatch: 'IMF PortWatch satellite AIS statistic',
    methodNavarea: 'NGA MSI official NAVAREA feed',
    methodVaultStore: 'Local browser vault record',
  },
  el: {
    shipKicker: 'ΣΤΟΛΟΣ · ΣΕΛΙΔΑ ΠΛΟΙΟΥ',
    shipEmptyTitle: 'Δεν επιλέχθηκε πλοίο',
    shipEmptySub: 'Επιλέξτε πλοίο ή εισάγετε 7ψήφιο IMO παρακάτω για θέση, πιστοποιητικά και ετοιμότητα λιμένα.',
    shipPositionLabel: 'Ζωντανή θέση',
    shipPositionNone: 'Χωρίς διαθέσιμη θέση AIS',
    shipNextPortLabel: 'Επόμενο λιμάνι',
    shipEtaLabel: 'Εκτιμώμενη άφιξη (ETA)',
    shipSeaStateLabel: 'Κατάσταση θάλασσας',
    shipCertRingTitle: 'Δακτύλιος πιστοποιητικών',
    shipCertRingEmpty: 'Χωρίς καταχωρημένα πιστοποιητικά',
    shipCertRingSummary: (v, e, x) => `${v} έγκυρα · ${e} προς λήξη · ${x} ληγμένα`,
    shipDocsLabel: 'Έγγραφα',
    shipLogbookLabel: 'Ημερολόγιο γέφυρας',
    shipReadinessLabel: 'Ετοιμότητα εισόδου',
    shipFocusTwinBtn: 'Εστίαση στο 3D δίδυμο',
    shipStartVoyageBtn: 'Έναρξη ταξιδιού',
    shipReadinessAllowed: 'Επιτρέπεται (SAT)',
    shipReadinessBlocked: 'Εμπόδιο κανόνα (UNSAT)',
    shipReadinessUnknown: 'Ελλιπή δεδομένα',
    shipPendingQueryNote: (q) => `Αναζήτηση Πυρήνα: "${q}" — επιλέξτε πλοίο ή IMO παρακάτω.`,

    seferKicker: 'ΤΑΞΙΔΙ · ΛΙΜΑΝΙ, ΤΑΞΙΔΙ & ΡΟΗ',
    seferTabPort: 'Σελίδα Λιμένα',
    seferTabVoyage: 'Σελίδα Ταξιδιού',
    seferTabWizard: 'Έναρξη Ταξιδιού',
    seferOpenRouteTool: 'Εργαλείο διαδρομής',

    portSelectLabel: 'Επιλογή λιμένα',
    portChooseOption: 'Επιλέξτε λιμάνι',
    portChooseHint: 'Επιλέξτε λιμάνι για να δείτε τα στοιχεία του.',
    portReqTitle: 'Απαιτήσεις εισόδου & αρχές',
    portReqSummary: (r, c) => `${r} υποχρεωτικά · ${c} υπό όρους`,
    portAuthorityLabel: 'Αρχή',
    portPscLabel: 'Καθεστώς PSC',
    portWeatherTitle: 'Καιρός & παλίρροια (Τώρα + Αύριο)',
    portWeatherNowLabel: 'Τώρα',
    portWeatherTomorrowLabel: 'Αύριο (+24 ω)',
    portTideLabel: 'Εύρος παλίρροιας',
    portAgentsTitle: 'Επαληθευμένοι πράκτορες',
    portAgentsNone: 'Δεν βρέθηκαν πράκτορες στα ανοιχτά μητρώα.',
    portAgentsCount: (n) => `${n} καταχωρήσεις πρακτόρων`,
    portActivityTitle: 'Δραστηριότητα λιμένα & στενά',
    portActivityNotCovered: 'Εκτός κάλυψης IMF PortWatch',
    portChokepointLabel: 'Πλησιέστερο στενό',
    portWarningsTitle: 'Αγγελίες ναυτιλομένων (250 NM)',
    portWarningsNone: 'Καμία ενεργή αγγελία NAVAREA.',
    portWarningsCount: (n) => `${n} ενεργές αγγελίες`,

    voyageTitle: 'Ενεργό & αποθηκευμένο ταξίδι',
    voyageEmptyTitle: 'Δεν υπάρχουν αποθηκευμένα ταξίδια',
    voyageEmptySub: 'Χρησιμοποιήστε τον οδηγό Έναρξη Ταξιδιού.',
    voyageRouteLabel: 'Διαδρομή',
    voyageDistanceLabel: 'Θαλάσσια απόσταση',
    voyageEtaBandLabel: 'ETA με ζώνη αβεβαιότητας',
    voyageEtaBandNote: 'Εκτίμηση ±1,5 kn ταχύτητας / καιρού',
    voyageWeatherAlongLabel: 'Καιρός κατά μήκος της διαδρομής',
    voyageLegOrigin: 'Αφετηρία',
    voyageLegMidpoint: 'Μέσο διαδρομής',
    voyageLegDest: 'Προορισμός',
    voyageCostsLabel: 'Εκτίμηση κόστους ταξιδιού',
    voyageCostsNeedRoute: 'Υπολογίζεται με επιλογή λιμένων.',
    voyageFuelLabel: 'Καύσιμα / ημέρα',
    voyageEtsLabel: 'EU ETS / ημέρα',
    voyagePortDuesLabel: 'Λιμενικά τέλη / ημέρα',
    voyageNetLabel: 'Καθαρό περιθώριο / ημέρα',

    wizardTitle: 'Έναρξη Ταξιδιού (5 Βήματα)',
    wizardSteps: ['1. Πλοίο', '2. Λιμάνι', '3. Φορτίο', '4. Έγγραφα', '5. Πράκτορας'],
    wizardStep1ShipHint: 'Επιλέξτε πλοίο στόλου ή 7ψήφιο IMO',
    wizardImoPlaceholder: '7ψήφιο IMO (π.χ. 9074729)',
    wizardStep2Origin: 'Λιμάνι αφετηρίας',
    wizardStep2Dest: 'Λιμάνι προορισμού',
    wizardStep3CargoType: 'Κατηγορία φορτίου',
    wizardStep3Tonnage: 'Φορτίο (τόνοι, προαιρετικά)',
    wizardCargoTypes: {
      container: 'Εμπορευματοκιβώτια',
      dry_bulk: 'Χύδην φορτίο',
      tanker_clean: 'Δεξαμενόπλοιο',
      ro_pax: 'Ro-Pax / Ferry',
      general_cargo: 'Γενικό φορτίο',
    },
    wizardStep4DocsTitle: 'Απαιτούμενα έγγραφα & πιστοποιητικά',
    wizardStep4CertMatched: (have, req) => `Καταχωρημένα: ${have} · Υποχρεωτικά λιμένα: ${req}`,
    wizardStep5AgentTitle: 'Πράκτορες λιμένα & αποθήκευση',
    wizardBackBtn: 'Πίσω',
    wizardNextBtn: 'Επόμενο',
    wizardLaunchBtn: 'Αποθήκευση & άνοιγμα',
    wizardSavedNotice: 'Το ταξίδι αποθηκεύτηκε.',
    unknownText: 'Άγνωστο',
    noDataText: 'Χωρίς δεδομένα',
    methodAis: 'Ζωντανή θέση AIS',
    methodOfficialPort: 'Επίσημος κατάλογος κανόνων IMO',
    methodWeatherModel: 'Μοντέλο θαλάσσιου καιρού CAELUS',
    methodZ3Precheck: 'Μηχανή κατάστασης Z3',
    methodSpeedBand: 'Ζώνη αβεβαιότητας ±1,5 kn',
    methodCommercialEst: 'Εμπορική εκτίμηση σχεδιασμού',
    methodPortWatch: 'Στατιστικά δορυφορικού AIS PortWatch',
    methodNavarea: 'Επίσημες αγγελίες NGA MSI NAVAREA',
    methodVaultStore: 'Τοπικό αρχείο προγράμματος περιήγησης',
  },
  fr: {
    shipKicker: 'FLOTTE · PAGE NAVIRE EN DIRECT',
    shipEmptyTitle: 'Aucun navire sélectionné',
    shipEmptySub: 'Sélectionnez un navire ou saisissez un IMO à 7 chiffres ci-dessous pour la position, l’anneau certificats et la préparation d’escale.',
    shipPositionLabel: 'Position en direct',
    shipPositionNone: 'Aucune position AIS disponible',
    shipNextPortLabel: 'Prochain port',
    shipEtaLabel: 'Arrivée estimée (ETA)',
    shipSeaStateLabel: 'État de la mer',
    shipCertRingTitle: 'Anneau certificats',
    shipCertRingEmpty: 'Aucun certificat saisi',
    shipCertRingSummary: (v, e, x) => `${v} valides · ${e} à échéance · ${x} expirés`,
    shipDocsLabel: 'Documents',
    shipLogbookLabel: 'Journal de bord',
    shipReadinessLabel: 'Préparation d’escale',
    shipFocusTwinBtn: 'Aller au jumeau 3D',
    shipStartVoyageBtn: 'Démarrer un voyage',
    shipReadinessAllowed: 'Autorisé (SAT)',
    shipReadinessBlocked: 'Bloqué par règle (UNSAT)',
    shipReadinessUnknown: 'Données manquantes',
    shipPendingQueryNote: (q) => `Recherche Noyau : "${q}" — choisissez le navire ou l’IMO ci-dessous.`,

    seferKicker: 'VOYAGE · PORT, VOYAGE & FLUX',
    seferTabPort: 'Page Port',
    seferTabVoyage: 'Page Voyage',
    seferTabWizard: 'Démarrer Voyage',
    seferOpenRouteTool: 'Outil de route',

    portSelectLabel: 'Choisir un port',
    portChooseOption: 'Choisissez un port',
    portChooseHint: 'Choisissez un port pour voir ses informations.',
    portReqTitle: 'Formalités d’entrée & autorités',
    portReqSummary: (r, c) => `${r} obligatoires · ${c} conditionnelles`,
    portAuthorityLabel: 'Autorité',
    portPscLabel: 'Régime PSC',
    portWeatherTitle: 'Météo & marée (Maintenant + Demain)',
    portWeatherNowLabel: 'Maintenant',
    portWeatherTomorrowLabel: 'Demain (+24 h)',
    portTideLabel: 'Marnage',
    portAgentsTitle: 'Agents vérifiés',
    portAgentsNone: 'Aucun agent vérifié dans les registres ouverts.',
    portAgentsCount: (n) => `${n} dossiers d’agents trouvés`,
    portActivityTitle: 'Activité portuaire & détroits',
    portActivityNotCovered: 'Hors couverture IMF PortWatch',
    portChokepointLabel: 'Passage proche',
    portWarningsTitle: 'Avis aux navigateurs (250 NM)',
    portWarningsNone: 'Aucun avis NAVAREA actif à proximité.',
    portWarningsCount: (n) => `${n} avis nautiques actifs`,

    voyageTitle: 'Voyage actif et enregistré',
    voyageEmptyTitle: 'Aucun voyage enregistré',
    voyageEmptySub: 'Utilisez le guide Démarrer Voyage (navire -> port -> cargaison -> documents -> agent).',
    voyageRouteLabel: 'Route',
    voyageDistanceLabel: 'Distance maritime',
    voyageEtaBandLabel: 'ETA avec marge d’incertitude',
    voyageEtaBandNote: 'Estimation ±1,5 kn vitesse / météo',
    voyageWeatherAlongLabel: 'Météo le long de la route',
    voyageLegOrigin: 'Départ',
    voyageLegMidpoint: 'Mi-parcours',
    voyageLegDest: 'Arrivée',
    voyageCostsLabel: 'Estimation des coûts',
    voyageCostsNeedRoute: 'Calculée dès qu’une route est sélectionnée.',
    voyageFuelLabel: 'Carburant / jour',
    voyageEtsLabel: 'EU ETS / jour',
    voyagePortDuesLabel: 'Droits de port / jour',
    voyageNetLabel: 'Marge nette / jour',

    wizardTitle: 'Démarrer Voyage (5 Étapes)',
    wizardSteps: ['1. Navire', '2. Port', '3. Cargaison', '4. Documents', '5. Agent'],
    wizardStep1ShipHint: 'Choisissez un navire ou saisissez un IMO à 7 chiffres',
    wizardImoPlaceholder: 'IMO 7 chiffres (ex. 9074729)',
    wizardStep2Origin: 'Port de départ',
    wizardStep2Dest: 'Port d’arrivée',
    wizardStep3CargoType: 'Classe de cargaison',
    wizardStep3Tonnage: 'Tonnage prévu (t, optionnel)',
    wizardCargoTypes: {
      container: 'Conteneurs',
      dry_bulk: 'Vrac sec',
      tanker_clean: 'Citerne',
      ro_pax: 'Ro-Pax / Ferry',
      general_cargo: 'Marchandises diverses',
    },
    wizardStep4DocsTitle: 'Documents et certificats requis à l’escale',
    wizardStep4CertMatched: (have, req) => `Certificats saisis : ${have} · Exigences port : ${req}`,
    wizardStep5AgentTitle: 'Agents portuaires & enregistrer le voyage',
    wizardBackBtn: 'Retour',
    wizardNextBtn: 'Étape suivante',
    wizardLaunchBtn: 'Enregistrer et ouvrir',
    wizardSavedNotice: 'Voyage enregistré et ouvert dans la Page Voyage.',
    unknownText: 'Inconnu',
    noDataText: 'Aucune donnée',
    methodAis: 'Position AIS en direct',
    methodOfficialPort: 'Catalogue officiel IMO / national',
    methodWeatherModel: 'Modèle météo marine CAELUS',
    methodZ3Precheck: 'Moteur de situation Z3',
    methodSpeedBand: 'Bande d’incertitude ±1,5 kn',
    methodCommercialEst: 'Estimation commerciale de planification',
    methodPortWatch: 'Statistiques AIS satellite IMF PortWatch',
    methodNavarea: 'Flux officiel NGA MSI NAVAREA',
    methodVaultStore: 'Archive locale du navigateur',
  },
};
