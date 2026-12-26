/**
 * Self-contained 4-locale copy (`tr`, `en`, `el`, `fr`) for the Horizon Route Planner page (`K5.12` `rota` / `globe`).
 * Zero module codes, zero banned phrases, zero synthetic weather.
 */
import type { CaelusLocale } from '../../i18n';

export interface PassageCopy {
  readonly askTitle: string;
  readonly askLead: string;
  readonly samePortAlert: string;
  readonly calculatingTitle: string;
  readonly calculatingLead: string;
  readonly noSeaRouteTitle: string;
  readonly noSeaRouteLead: string;
  readonly routeFailedTitle: string;
  readonly routeFailedLead: string;
  /** A port ashore of the sea by more than the port area itself. */
  readonly ashoreNote: (nm: string) => string;
  readonly headline: (distanceNm: string, hours: string) => string;
  readonly leadWithUkc: (straits: string, minUkcM: string, weatherText: string) => string;
  readonly leadNoDraft: (straits: string, weatherText: string) => string;
  readonly leadNoDepth: (straits: string, weatherText: string) => string;
  readonly openLiveMap: string;
  readonly openKahin: string;
  readonly openAlternatives: string;
  readonly openSafety: string;
  readonly openFuel: string;
  readonly openLogbook: string;
  readonly portsSection: string;
  readonly portsSectionNote: string;
  readonly originLabel: string;
  readonly destLabel: string;
  readonly portHint: string;
  readonly swapPorts: string;
  readonly shipLabel: string;
  readonly shipNone: string;
  readonly speedLabel: string;
  readonly windAssumptionLabel: string;
  readonly windAssumptionHint: string;
  readonly clearAssumption: string;
  readonly profileSection: string;
  readonly profileSectionNote: (weatherBasis: string) => string;
  readonly scrubLabel: (mileNm: string, totalNm: string) => string;
  readonly jumpShoal: (minUkcM: string) => string;
  readonly chartAria: string;
  readonly chartCaption: (depthRange: string, wavePeak: string) => string;
  readonly chartNoWaveForecast: string;
  readonly atPointPosition: string;
  readonly atPointDepth: string;
  readonly atPointUkc: string;
  readonly atPointWave: string;
  readonly atPointWind: string;
  readonly draftUnknownUkc: string;
  readonly depthUnknownUkc: string;
  /** Limits of a port with no record, written by the user. */
  readonly ownPort: {
    readonly ask: (port: string) => string;
    readonly depth: string;
    readonly length: string;
    readonly save: string;
    readonly kept: string;
    readonly yours: (port: string, metres: string) => string;
    readonly yoursLength: (metres: string) => string;
    readonly change: string;
    readonly forget: string;
  };
  readonly noWeather: string;
  readonly summarySection: string;
  readonly summaryDistance: string;
  readonly summaryDirectNote: (directNm: string, ratio: string) => string;
  readonly summaryDuration: string;
  readonly summaryStraits: string;
  readonly summaryOpenSea: string;
  readonly summaryTurningBasin: string;
  readonly summaryShipUnknown: string;
  readonly summaryWeatherBasis: string;
  readonly units: {
    readonly nm: string;
    readonly hours: string;
    readonly kn: string;
    readonly m: string;
  };
}

const tr: PassageCopy = {
  askTitle: 'Hangi iki liman arasındaki rotayı çizelim?',
  askLead: 'Kalkış ve varış limanlarını seçtiğinizde kara kesişimsiz deniz yolu, geçilen boğazlar, derinlik profili ve canlı dalga tahmini burada hesaplanır.',
  samePortAlert: 'Kalkış ve varış için iki farklı liman seçin.',
  calculatingTitle: 'Deniz yolu hesaplanıyor',
  calculatingLead: 'Kıyıya değmeyen yol aranıyor. Mesafe ve süre bulununca burada görünür.',
  noSeaRouteTitle: 'Bu iki liman arasında deniz yolu bulunamadı',
  noSeaRouteLead: 'Limanlardan birinin denize bağlantısı olmayabilir ya da kayıttaki konumu yanlış olabilir. Mesafe ve süre bu yüzden gösterilmiyor. Başka bir liman seçin.',
  routeFailedTitle: 'Rota hesaplanamadı',
  routeFailedLead: 'Hesap tamamlanmadı, bu yüzden mesafe ve süre gösterilmiyor. Limanı yeniden seçerek tekrar deneyin.',
  ashoreNote: (nm) => `Bir liman kıyıdan içeride. Çizgi en yakın denizde biter; kalan yaklaşık ${nm} NM mesafeye katılmadı.`,
  headline: (nm, h) => `${nm} mil · ${h} saat seyir`,
  leadWithUkc: (straits, ukc, weather) => `${straits}. En dar karina altı su payı: ${ukc} m. Hava: ${weather}.`,
  leadNoDraft: (straits, weather) => `${straits}. Gemi su çekimi kayıtta yok; karina altı su payı hesaplanmadı. Hava: ${weather}.`,
  leadNoDepth: (straits, weather) => `${straits}. Bir limanın derinliği bilinmiyor; karina altı su payı hesaplanmadı. Hava: ${weather}.`,
  openLiveMap: 'Canlı harita sahnesini aç',
  openKahin: 'Bu rotayı Kâhin ile sına',
  openAlternatives: 'Rota seçenekleri',
  openSafety: 'Derinlik ve emniyet',
  openFuel: 'Yakıt ve emisyon',
  openLogbook: 'Seyir defteri',
  portsSection: 'Limanlar, gemi ve hız',
  portsSectionNote: 'Canlı hava verisi yoksa uydurma rüzgâr üretilmez; dilerseniz açıkça adlandırılmış bir rüzgâr varsayımı girebilirsiniz.',
  originLabel: 'Kalkış limanı',
  destLabel: 'Varış limanı',
  portHint: 'Liman adı veya UN/LOCODE',
  swapPorts: 'Limanları ters çevir',
  shipLabel: 'Sefer gemisi',
  shipNone: 'Gemi seçilmedi (yalnızca mesafe ve koridor)',
  speedLabel: 'Seyir hızı (kn)',
  windAssumptionLabel: 'Rüzgâr varsayımı (kn, isteğe bağlı)',
  windAssumptionHint: 'Boş bırakılırsa canlı tahmin kullanılır',
  clearAssumption: 'Hava varsayımını temizle',
  profileSection: 'Hat boyunca derinlik ve dalga profili',
  profileSectionNote: (basis) => `Kaydırıcıyı yürüterek hattın her milindeki su derinliğini ve varış saatindeki dalga tahminini okuyun. Hava kaynağı: ${basis}.`,
  scrubLabel: (mile, total) => `İncelenen nokta: ${mile} / ${total} NM`,
  jumpShoal: (ukc) => `En sığ noktaya git (${ukc} m su payı)`,
  chartAria: 'Rota derinlik ve dalga profili',
  chartCaption: (depthRange, wavePeak) => `Kanal derinliği: ${depthRange} · Tahmini dalga zirvesi: ${wavePeak}`,
  chartNoWaveForecast: 'Hava verisi yok',
  atPointPosition: 'Konum',
  atPointDepth: 'Deniz tabanı derinliği',
  atPointUkc: 'Net karina altı su payı (UKC)',
  atPointWave: 'Varış anı dalga tahmini',
  atPointWind: 'Varış anı rüzgâr tahmini',
  draftUnknownUkc: 'Bilinmiyor (su çekimi eksik)',
  depthUnknownUkc: 'Bilinmiyor (liman derinliği eksik)',
  ownPort: {
    ask: (port) => `${port} için derinlik kaydı yok. Biliyorsanız yazın, hesap sizin değerinizle çalışsın.`,
    depth: 'Derinlik (m)',
    length: 'En uzun gemi (m, isteğe bağlı)',
    save: 'Bu değeri kullan',
    kept: 'Yazdığınız değer bu cihazda kalır ve resmî kayıt sayılmaz.',
    yours: (port, m) => `${port}: derinlik ${m} m, sizin yazdığınız değer.`,
    yoursLength: (m) => `En uzun gemi ${m} m.`,
    change: 'Değiştir',
    forget: 'Sil',
  },
  noWeather: 'Hava verisi yok',
  summarySection: 'Sefer özeti ve ilgili araçlar',
  summaryDistance: 'Deniz yolu mesafesi',
  summaryDirectNote: (direct, ratio) => `Kuş uçuşu ${direct} NM · dolanma oranı ${ratio}×`,
  summaryDuration: 'Tahmini seyir süresi',
  summaryStraits: 'Geçilen boğaz ve kanallar',
  summaryOpenSea: 'Açık deniz koridoru (dar boğaz geçişi yok)',
  summaryTurningBasin: 'Liman dönüş dairesi çapı (2,5 × tam boy)',
  summaryShipUnknown: 'Bilinmiyor (gemi boyu kayıtta yok)',
  summaryWeatherBasis: 'Hava ve dalga dayanağı',
  units: { nm: 'NM', hours: 'saat', kn: 'kn', m: 'm' },
};

const en: PassageCopy = {
  askTitle: 'Between which two ports shall we plot the route?',
  askLead: 'Pick departure and arrival ports to compute the land-free sea track, transited straits, seabed profile, and live wave forecast.',
  samePortAlert: 'Choose two different ports for departure and arrival.',
  calculatingTitle: 'Finding the way by sea',
  calculatingLead: 'Looking for a way that stays off the land. Distance and time appear here once it is found.',
  noSeaRouteTitle: 'No way by sea was found between these two ports',
  noSeaRouteLead: 'One of the ports may have no link to the sea, or its recorded position may be wrong. That is why no distance or time is shown. Choose another port.',
  routeFailedTitle: 'The route could not be calculated',
  routeFailedLead: 'The calculation did not finish, so no distance or time is shown. Choose the port again to retry.',
  ashoreNote: (nm) => `One port lies inland. The line ends at the nearest sea; the remaining ${nm} NM or so is not in the distance.`,
  headline: (nm, h) => `${nm} NM · ${h} h steaming`,
  leadWithUkc: (straits, ukc, weather) => `${straits}. Tightest net under-keel clearance: ${ukc} m. Weather: ${weather}.`,
  leadNoDraft: (straits, weather) => `${straits}. Ship draught is not on record; under-keel clearance is not guessed. Weather: ${weather}.`,
  leadNoDepth: (straits, weather) => `${straits}. The depth of a port is unknown; under-keel clearance is not guessed. Weather: ${weather}.`,
  openLiveMap: 'Open live route map',
  openKahin: 'Test this route with Kahin',
  openAlternatives: 'Route options',
  openSafety: 'Depth & safety',
  openFuel: 'Fuel & emissions',
  openLogbook: 'Deck logbook',
  portsSection: 'Ports, ship and speed',
  portsSectionNote: 'Without live observations no synthetic wind is invented; you may enter an explicitly labelled wind assumption.',
  originLabel: 'Departure port',
  destLabel: 'Arrival port',
  portHint: 'Port name or UN/LOCODE',
  swapPorts: 'Swap ports',
  shipLabel: 'Assigned ship',
  shipNone: 'No ship selected (distance & corridor only)',
  speedLabel: 'Service speed (kn)',
  windAssumptionLabel: 'Wind assumption (kn, optional)',
  windAssumptionHint: 'Leave blank to use live forecast only',
  clearAssumption: 'Clear weather assumption',
  profileSection: 'Depth and wave profile along the track',
  profileSectionNote: (basis) => `Scrub along the route to read seabed depth and forecast waves at arrival time. Weather basis: ${basis}.`,
  scrubLabel: (mile, total) => `Inspected point: ${mile} / ${total} NM`,
  jumpShoal: (ukc) => `Jump to shallowest margin (${ukc} m UKC)`,
  chartAria: 'Route depth and wave profile',
  chartCaption: (depthRange, wavePeak) => `Channel depth: ${depthRange} · Forecast peak wave: ${wavePeak}`,
  chartNoWaveForecast: 'No weather data',
  atPointPosition: 'Position',
  atPointDepth: 'Seabed depth',
  atPointUkc: 'Net under-keel clearance (UKC)',
  atPointWave: 'Forecast wave at ETA',
  atPointWind: 'Forecast wind at ETA',
  draftUnknownUkc: 'Unknown (draught missing)',
  depthUnknownUkc: 'Unknown (port depth missing)',
  ownPort: {
    ask: (port) => `No depth is on record for ${port}. If you know it, write it and the calculation will use your figure.`,
    depth: 'Depth (m)',
    length: 'Longest ship (m, optional)',
    save: 'Use this figure',
    kept: 'Your figure stays on this device and does not count as an official record.',
    yours: (port, m) => `${port}: depth ${m} m, your own figure.`,
    yoursLength: (m) => `Longest ship ${m} m.`,
    change: 'Change',
    forget: 'Remove',
  },
  noWeather: 'No weather data',
  summarySection: 'Passage summary and linked tools',
  summaryDistance: 'Sea track distance',
  summaryDirectNote: (direct, ratio) => `Great-circle ${direct} NM · detour factor ${ratio}×`,
  summaryDuration: 'Estimated steaming time',
  summaryStraits: 'Straits and canals transited',
  summaryOpenSea: 'Open-sea corridor (no narrow strait crossing)',
  summaryTurningBasin: 'Port turning-basin diameter (2.5 × LOA)',
  summaryShipUnknown: 'Unknown (ship length missing)',
  summaryWeatherBasis: 'Weather and wave basis',
  units: { nm: 'NM', hours: 'h', kn: 'kn', m: 'm' },
};

const el: PassageCopy = {
  askTitle: 'Μεταξύ ποιων δύο λιμένων να χαραχθεί η διαδρομή;',
  askLead: 'Επιλέξτε λιμένα αναχώρησης και άφιξης για υπολογισμό θαλάσσιας πορείας, στενών, προφίλ βάθους και ζωντανής πρόγνωσης κυματισμού.',
  samePortAlert: 'Επιλέξτε δύο διαφορετικούς λιμένες αναχώρησης και άφιξης.',
  calculatingTitle: 'Υπολογίζεται η θαλάσσια διαδρομή',
  calculatingLead: 'Αναζητείται πορεία που δεν περνά από στεριά. Η απόσταση και ο χρόνος εμφανίζονται εδώ μόλις βρεθεί.',
  noSeaRouteTitle: 'Δεν βρέθηκε θαλάσσια διαδρομή μεταξύ των δύο λιμένων',
  noSeaRouteLead: 'Ένας από τους λιμένες ίσως δεν συνδέεται με τη θάλασσα ή η καταγεγραμμένη θέση του είναι λάθος. Γι’ αυτό δεν εμφανίζονται απόσταση και χρόνος. Επιλέξτε άλλον λιμένα.',
  routeFailedTitle: 'Η διαδρομή δεν υπολογίστηκε',
  routeFailedLead: 'Ο υπολογισμός δεν ολοκληρώθηκε, γι’ αυτό δεν εμφανίζονται απόσταση και χρόνος. Επιλέξτε ξανά τον λιμένα για νέα προσπάθεια.',
  ashoreNote: (nm) => `Ένας λιμένας βρίσκεται στην ενδοχώρα. Η γραμμή τελειώνει στην πλησιέστερη θάλασσα· τα υπόλοιπα περίπου ${nm} NM δεν περιλαμβάνονται στην απόσταση.`,
  headline: (nm, h) => `${nm} NM · ${h} ώρες πλου`,
  leadWithUkc: (straits, ukc, weather) => `${straits}. Ελάχιστο καθαρό περιθώριο UKC: ${ukc} m. Καιρός: ${weather}.`,
  leadNoDraft: (straits, weather) => `${straits}. Δεν υπάρχει καταχωρισμένο βύθισμα· το UKC δεν εικάζεται. Καιρός: ${weather}.`,
  leadNoDepth: (straits, weather) => `${straits}. Το βάθος ενός λιμένα είναι άγνωστο· το UKC δεν εικάζεται. Καιρός: ${weather}.`,
  openLiveMap: 'Άνοιγμα ζωντανού χάρτη διαδρομής',
  openKahin: 'Έλεγχος διαδρομής με τον Kahin',
  openAlternatives: 'Επιλογές διαδρομής',
  openSafety: 'Βάθος & ασφάλεια',
  openFuel: 'Καύσιμα & εκπομπές',
  openLogbook: 'Ημερολόγιο γέφυρας',
  portsSection: 'Λιμένες, πλοίο και ταχύτητα',
  portsSectionNote: 'Χωρίς ζωντανή μέτρηση δεν παράγεται εικονικός άνεμος· μπορείτε να ορίσετε ρητή παραδοχή ανέμου.',
  originLabel: 'Λιμένας αναχώρησης',
  destLabel: 'Λιμένας άφιξης',
  portHint: 'Όνομα λιμένα ή UN/LOCODE',
  swapPorts: 'Αντιστροφή λιμένων',
  shipLabel: 'Πλοίο πλου',
  shipNone: 'Χωρίς επιλογή πλοίου (μόνο απόσταση & δίαυλος)',
  speedLabel: 'Ταχύτητα υπηρεσίας (kn)',
  windAssumptionLabel: 'Παραδοχή ανέμου (kn, προαιρετικό)',
  windAssumptionHint: 'Κενό για αποκλειστικά ζωντανή πρόγνωση',
  clearAssumption: 'Καθαρισμός παραδοχής καιρού',
  profileSection: 'Προφίλ βάθους και κύματος κατά μήκος της πορείας',
  profileSectionNote: (basis) => `Σύρετε κατά μήκος της διαδρομής για βάθος βυθού και κύμα στην ώρα άφιξης. Βάση καιρού: ${basis}.`,
  scrubLabel: (mile, total) => `Σημείο ελέγχου: ${mile} / ${total} NM`,
  jumpShoal: (ukc) => `Μετάβαση στο αβαθέστερο σημείο (${ukc} m UKC)`,
  chartAria: 'Προφίλ βάθους και κύματος διαδρομής',
  chartCaption: (depthRange, wavePeak) => `Βάθος διαύλου: ${depthRange} · Μέγιστο κύμα πρόγνωσης: ${wavePeak}`,
  chartNoWaveForecast: 'Χωρίς δεδομένα καιρού',
  atPointPosition: 'Θέση',
  atPointDepth: 'Βάθος βυθού',
  atPointUkc: 'Καθαρό περιθώριο υπό την τρόπιδα (UKC)',
  atPointWave: 'Πρόγνωση κύματος στην άφιξη',
  atPointWind: 'Πρόγνωση ανέμου στην άφιξη',
  draftUnknownUkc: 'Άγνωστο (λείπει το βύθισμα)',
  depthUnknownUkc: 'Άγνωστο (λείπει το βάθος λιμένα)',
  ownPort: {
    ask: (port) => `Δεν υπάρχει καταχωρισμένο βάθος για ${port}. Αν το γνωρίζετε, γράψτε το και ο υπολογισμός θα το χρησιμοποιήσει.`,
    depth: 'Βάθος (μ.)',
    length: 'Μεγαλύτερο πλοίο (μ., προαιρετικό)',
    save: 'Χρήση αυτής της τιμής',
    kept: 'Η τιμή σας μένει σε αυτή τη συσκευή και δεν θεωρείται επίσημο στοιχείο.',
    yours: (port, m) => `${port}: βάθος ${m} μ., δική σας τιμή.`,
    yoursLength: (m) => `Μεγαλύτερο πλοίο ${m} μ.`,
    change: 'Αλλαγή',
    forget: 'Διαγραφή',
  },
  noWeather: 'Χωρίς δεδομένα καιρού',
  summarySection: 'Σύνοψη πλου και συνδεδεμένα εργαλεία',
  summaryDistance: 'Θαλάσσια απόσταση',
  summaryDirectNote: (direct, ratio) => `Ορθοδρομία ${direct} NM · συντελεστής παράκαμψης ${ratio}×`,
  summaryDuration: 'Εκτιμώμενος χρόνος πλου',
  summaryStraits: 'Στενά και διώρυγες διέλευσης',
  summaryOpenSea: 'Ανοικτή θάλασσα (χωρίς διέλευση στενού)',
  summaryTurningBasin: 'Διάμετρος κύκλου ελιγμών (2,5 × LOA)',
  summaryShipUnknown: 'Άγνωστο (λείπει το μήκος πλοίου)',
  summaryWeatherBasis: 'Βάση καιρού και κυματισμού',
  units: { nm: 'NM', hours: 'ώρες', kn: 'kn', m: 'm' },
};

const fr: PassageCopy = {
  askTitle: 'Entre quels deux ports tracer la route ?',
  askLead: 'Choisissez les ports de départ et d’arrivée pour calculer la route maritime sans coupure terrestre, les détroits franchis, le profil de fond et la houle prévue.',
  samePortAlert: 'Choisissez deux ports différents pour le départ et l’arrivée.',
  calculatingTitle: 'Calcul de la route maritime',
  calculatingLead: 'Recherche d’une route qui ne coupe pas la terre. La distance et la durée s’affichent ici dès qu’elle est trouvée.',
  noSeaRouteTitle: 'Aucune route maritime trouvée entre ces deux ports',
  noSeaRouteLead: 'L’un des ports n’est peut-être pas relié à la mer, ou sa position enregistrée est fausse. C’est pourquoi ni distance ni durée ne sont affichées. Choisissez un autre port.',
  routeFailedTitle: 'La route n’a pas pu être calculée',
  routeFailedLead: 'Le calcul n’a pas abouti ; ni distance ni durée ne sont affichées. Choisissez à nouveau le port pour réessayer.',
  ashoreNote: (nm) => `Un port se trouve à l’intérieur des terres. La ligne s’arrête à la mer la plus proche ; les quelque ${nm} NM restants ne sont pas comptés.`,
  headline: (nm, h) => `${nm} NM · ${h} h de mer`,
  leadWithUkc: (straits, ukc, weather) => `${straits}. Marge nette sous quille minimale : ${ukc} m. Météo : ${weather}.`,
  leadNoDraft: (straits, weather) => `${straits}. Tirant d’eau absent du dossier ; la marge sous quille n’est pas supposée. Météo : ${weather}.`,
  leadNoDepth: (straits, weather) => `${straits}. Profondeur d’un port inconnue ; la marge sous quille n’est pas supposée. Météo : ${weather}.`,
  openLiveMap: 'Ouvrir la carte de route interactive',
  openKahin: 'Éprouver cette route avec Kahin',
  openAlternatives: 'Options de route',
  openSafety: 'Fond & sécurité',
  openFuel: 'Carburant & émissions',
  openLogbook: 'Journal de bord',
  portsSection: 'Ports, navire et vitesse',
  portsSectionNote: 'Sans observation directe aucun vent fictif n’est inventé ; vous pouvez saisir une hypothèse de vent explicitement nommée.',
  originLabel: 'Port de départ',
  destLabel: 'Port d’arrivée',
  portHint: 'Nom du port ou UN/LOCODE',
  swapPorts: 'Inverser les ports',
  shipLabel: 'Navire engagé',
  shipNone: 'Aucun navire choisi (distance & corridor seuls)',
  speedLabel: 'Vitesse de service (nd)',
  windAssumptionLabel: 'Hypothèse de vent (nd, facultatif)',
  windAssumptionHint: 'Laisser vide pour la prévision directe seule',
  clearAssumption: 'Effacer l’hypothèse météo',
  profileSection: 'Profil de profondeur et de houle sur la route',
  profileSectionNote: (basis) => `Faites glisser le curseur pour lire la profondeur et la houle prévue à l’heure de passage. Base météo : ${basis}.`,
  scrubLabel: (mile, total) => `Point inspecté : ${mile} / ${total} NM`,
  jumpShoal: (ukc) => `Aller au point le moins profond (${ukc} m sous quille)`,
  chartAria: 'Profil de profondeur et de houle',
  chartCaption: (depthRange, wavePeak) => `Profondeur du chenal : ${depthRange} · Houle maximale prévue : ${wavePeak}`,
  chartNoWaveForecast: 'Pas de données météo',
  atPointPosition: 'Position',
  atPointDepth: 'Profondeur du fond',
  atPointUkc: 'Marge nette sous quille (UKC)',
  atPointWave: 'Houle prévue au passage',
  atPointWind: 'Vent prévu au passage',
  draftUnknownUkc: 'Inconnu (tirant d’eau manquant)',
  depthUnknownUkc: 'Inconnu (profondeur du port manquante)',
  ownPort: {
    ask: (port) => `Aucune profondeur enregistrée pour ${port}. Si vous la connaissez, indiquez-la : le calcul utilisera votre valeur.`,
    depth: 'Profondeur (m)',
    length: 'Plus long navire (m, facultatif)',
    save: 'Utiliser cette valeur',
    kept: 'Votre valeur reste sur cet appareil et n’a pas valeur de donnée officielle.',
    yours: (port, m) => `${port} : profondeur ${m} m, votre propre valeur.`,
    yoursLength: (m) => `Plus long navire ${m} m.`,
    change: 'Modifier',
    forget: 'Supprimer',
  },
  noWeather: 'Pas de données météo',
  summarySection: 'Résumé de traversée et outils liés',
  summaryDistance: 'Distance maritime',
  summaryDirectNote: (direct, ratio) => `Orthodromie ${direct} NM · facteur de détour ${ratio}×`,
  summaryDuration: 'Durée estimée en mer',
  summaryStraits: 'Détroits et canaux franchis',
  summaryOpenSea: 'Corridor de haute mer (aucun détroit étroit)',
  summaryTurningBasin: 'Diamètre d’évitage au port (2,5 × LHT)',
  summaryShipUnknown: 'Inconnu (longueur du navire manquante)',
  summaryWeatherBasis: 'Base météo et houle',
  units: { nm: 'NM', hours: 'h', kn: 'nd', m: 'm' },
};

export const PASSAGE_COPY: Record<CaelusLocale, PassageCopy> = { tr, en, el, fr };
