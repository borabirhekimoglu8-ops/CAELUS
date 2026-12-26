import {
  getActiveLocale,
  resolveCoreReplyLocale,
  type ActiveUiLocaleCode,
} from '../i18n/activeLocale';

export type SubseaLineId =
  | 'cable-seamewe6'
  | 'cable-mednautilus'
  | 'pipe-turkstream'
  | 'pipe-europipe2'
  | 'cable-amitie-tat'
  | 'cable-faster-pacific';

export interface MapLayerWords {
  colregsCpa: string;
  iso15016WaveLoss: string;
  bathymetryUkc: string;
  turningBasin: string;
  anchorageHeat: string;
  greenCorridor: string;
  subseaInfra: string;
  spoofingAnomaly: string;
  convoyTactical: string;
  shorePowerAt: (port: string, tons: number) => string;
  shorePowerNone: string;
  subseaNone: string;
  spoofingDetail: string;
  on: string;
  off: string;
  subseaLines: Record<SubseaLineId, string>;
  subseaCritical: (line: string, metres: number, limit: number) => string;
  subseaCaution: (line: string, metres: number) => string;
  subseaSafe: (line: string, metres: number) => string;
}

const WORDS: Record<ActiveUiLocaleCode, MapLayerWords> = {
  tr: {
    colregsCpa: 'Yakın geçiş ve çatışma önleme (CPA / TCPA)',
    iso15016WaveLoss: 'Dalga ve rüzgârdan hız kaybı (ISO 15016)',
    bathymetryUkc: 'Deniz tabanı ve omurga altı açıklık',
    turningBasin: 'Dönüş dairesi (2,5 gemi boyu) ve yan rüzgâr',
    anchorageHeat: 'Demirdeki gemiler',
    greenCorridor: 'Kıyı elektriği ve yeşil yakıt noktaları',
    subseaInfra: 'Denizaltı kablo ve boru hatları',
    spoofingAnomaly: 'Uydu karıştırma ve sahte konum',
    convoyTactical: 'Filo ve konvoy dizilimi',
    shorePowerAt: (port, tons) =>
      `${port} limanında kıyı elektriği var. 6 saat ve 420 kW yardımcı güç varsayılırsa -${tons} ton CO2`,
    shorePowerNone: 'Kıyı elektriği, LNG ve yeşil metanol istasyonları',
    subseaNone: 'Denizaltı hatlarının koruma kuşakları',
    spoofingDetail: 'Sinyal karıştırma bölgeleri ve sahte AIS sıçramaları',
    on: 'Açık',
    off: 'Kapalı',
    subseaLines: {
      'cable-seamewe6': 'SEA-ME-WE 6 kıtalararası fiber kablosu',
      'cable-mednautilus': 'MedNautilus Doğu Akdeniz ve Ege fiber kablosu',
      'pipe-turkstream': 'TürkAkım denizaltı doğalgaz boru hattı',
      'pipe-europipe2': 'Europipe II Kuzey Denizi doğalgaz boru hattı',
      'cable-amitie-tat': 'Amitié Kuzey Atlantik fiber kablosu',
      'cable-faster-pacific': 'FASTER Pasifik fiber kablosu',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: ${metres} m uzaktasınız, koruma sınırı ${limit} m. Demir atmak yasaktır.`,
    subseaCaution: (line, metres) =>
      `${line}: koruma kuşağına yaklaştınız (${metres} m). Demir taramasına karşı mevkinizi izleyin.`,
    subseaSafe: (line, metres) => `${line}: emniyetli mesafe (${metres} m).`,
  },
  en: {
    colregsCpa: 'Close passes and collision avoidance (CPA / TCPA)',
    iso15016WaveLoss: 'Speed lost to waves and wind (ISO 15016)',
    bathymetryUkc: 'Seabed and under-keel clearance',
    turningBasin: 'Turning circle (2.5 ship lengths) and crosswind',
    anchorageHeat: 'Ships at anchor',
    greenCorridor: 'Shore power and green fuel points',
    subseaInfra: 'Subsea cables and pipelines',
    spoofingAnomaly: 'Satellite jamming and false positions',
    convoyTactical: 'Fleet and convoy formation',
    shorePowerAt: (port, tons) =>
      `${port} has shore power. Assuming 6 hours and 420 kW of auxiliary power: -${tons} t CO2`,
    shorePowerNone: 'Shore power, LNG and green methanol stations',
    subseaNone: 'Protection zones of subsea lines',
    spoofingDetail: 'Signal jamming areas and false AIS jumps',
    on: 'On',
    off: 'Off',
    subseaLines: {
      'cable-seamewe6': 'SEA-ME-WE 6 intercontinental fibre cable',
      'cable-mednautilus': 'MedNautilus Eastern Mediterranean and Aegean fibre cable',
      'pipe-turkstream': 'TurkStream subsea gas pipeline',
      'pipe-europipe2': 'Europipe II North Sea gas pipeline',
      'cable-amitie-tat': 'Amitié North Atlantic fibre cable',
      'cable-faster-pacific': 'FASTER trans-Pacific fibre cable',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: ${metres} m away, protection limit ${limit} m. Anchoring is prohibited.`,
    subseaCaution: (line, metres) =>
      `${line}: close to the protection zone (${metres} m). Watch your position for a dragging anchor.`,
    subseaSafe: (line, metres) => `${line}: safe distance (${metres} m).`,
  },
  el: {
    colregsCpa: 'Κοντινές διελεύσεις και αποφυγή σύγκρουσης (CPA / TCPA)',
    iso15016WaveLoss: 'Απώλεια ταχύτητας από κύμα και άνεμο (ISO 15016)',
    bathymetryUkc: 'Βυθός και περιθώριο κάτω από την καρίνα',
    turningBasin: 'Κύκλος στροφής (2,5 μήκη πλοίου) και πλάγιος άνεμος',
    anchorageHeat: 'Πλοία σε αγκυροβολία',
    greenCorridor: 'Ρεύμα ξηράς και σημεία πράσινων καυσίμων',
    subseaInfra: 'Υποθαλάσσια καλώδια και αγωγοί',
    spoofingAnomaly: 'Δορυφορικές παρεμβολές και ψευδείς θέσεις',
    convoyTactical: 'Σχηματισμός στόλου και νηοπομπής',
    shorePowerAt: (port, tons) =>
      `Το ${port} έχει ρεύμα ξηράς. Με υπόθεση 6 ωρών και 420 kW βοηθητικής ισχύος: -${tons} t CO2`,
    shorePowerNone: 'Σταθμοί ρεύματος ξηράς, LNG και πράσινης μεθανόλης',
    subseaNone: 'Ζώνες προστασίας υποθαλάσσιων γραμμών',
    spoofingDetail: 'Περιοχές παρεμβολών και ψευδή άλματα AIS',
    on: 'Ενεργό',
    off: 'Ανενεργό',
    subseaLines: {
      'cable-seamewe6': 'Διηπειρωτικό καλώδιο οπτικών ινών SEA-ME-WE 6',
      'cable-mednautilus': 'Καλώδιο MedNautilus Ανατολικής Μεσογείου και Αιγαίου',
      'pipe-turkstream': 'Υποθαλάσσιος αγωγός αερίου TurkStream',
      'pipe-europipe2': 'Αγωγός αερίου Europipe II Βόρειας Θάλασσας',
      'cable-amitie-tat': 'Καλώδιο Amitié Βόρειου Ατλαντικού',
      'cable-faster-pacific': 'Καλώδιο FASTER Ειρηνικού',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: απόσταση ${metres} m, όριο προστασίας ${limit} m. Η αγκυροβολία απαγορεύεται.`,
    subseaCaution: (line, metres) =>
      `${line}: κοντά στη ζώνη προστασίας (${metres} m). Ελέγχετε τη θέση σας για σύρσιμο άγκυρας.`,
    subseaSafe: (line, metres) => `${line}: ασφαλής απόσταση (${metres} m).`,
  },
  fr: {
    colregsCpa: 'Passages proches et prévention des abordages (CPA / TCPA)',
    iso15016WaveLoss: 'Vitesse perdue par vagues et vent (ISO 15016)',
    bathymetryUkc: 'Fond marin et marge sous quille',
    turningBasin: "Cercle d'évitage (2,5 longueurs) et vent de travers",
    anchorageHeat: 'Navires au mouillage',
    greenCorridor: 'Courant à quai et carburants verts',
    subseaInfra: 'Câbles et conduites sous-marins',
    spoofingAnomaly: 'Brouillage satellite et fausses positions',
    convoyTactical: 'Formation de flotte et de convoi',
    shorePowerAt: (port, tons) =>
      `${port} dispose du courant à quai. En supposant 6 heures et 420 kW de puissance auxiliaire : -${tons} t CO2`,
    shorePowerNone: 'Stations de courant à quai, de GNL et de méthanol vert',
    subseaNone: 'Zones de protection des lignes sous-marines',
    spoofingDetail: 'Zones de brouillage et faux sauts AIS',
    on: 'Actif',
    off: 'Inactif',
    subseaLines: {
      'cable-seamewe6': 'Câble intercontinental SEA-ME-WE 6',
      'cable-mednautilus': 'Câble MedNautilus de Méditerranée orientale et mer Égée',
      'pipe-turkstream': 'Gazoduc sous-marin TurkStream',
      'pipe-europipe2': 'Gazoduc Europipe II en mer du Nord',
      'cable-amitie-tat': "Câble Amitié de l'Atlantique Nord",
      'cable-faster-pacific': 'Câble transpacifique FASTER',
    },
    subseaCritical: (line, metres, limit) =>
      `${line} : à ${metres} m, limite de protection ${limit} m. Mouillage interdit.`,
    subseaCaution: (line, metres) =>
      `${line} : proche de la zone de protection (${metres} m). Surveillez votre position, l'ancre peut chasser.`,
    subseaSafe: (line, metres) => `${line} : distance sûre (${metres} m).`,
  },
  es: {
    colregsCpa: 'Pasos cercanos y prevención de abordajes (CPA / TCPA)',
    iso15016WaveLoss: 'Velocidad perdida por olas y viento (ISO 15016)',
    bathymetryUkc: 'Fondo marino y margen bajo la quilla',
    turningBasin: 'Círculo de giro (2,5 esloras) y viento de través',
    anchorageHeat: 'Buques fondeados',
    greenCorridor: 'Electricidad en puerto y combustibles verdes',
    subseaInfra: 'Cables y tuberías submarinos',
    spoofingAnomaly: 'Interferencia satelital y posiciones falsas',
    convoyTactical: 'Formación de flota y convoy',
    shorePowerAt: (port, tons) =>
      `${port} tiene electricidad en puerto. Suponiendo 6 horas y 420 kW de potencia auxiliar: -${tons} t CO2`,
    shorePowerNone: 'Estaciones de electricidad en puerto, GNL y metanol verde',
    subseaNone: 'Zonas de protección de líneas submarinas',
    spoofingDetail: 'Zonas de interferencia y saltos AIS falsos',
    on: 'Activo',
    off: 'Inactivo',
    subseaLines: {
      'cable-seamewe6': 'Cable intercontinental SEA-ME-WE 6',
      'cable-mednautilus': 'Cable MedNautilus del Mediterráneo oriental y el Egeo',
      'pipe-turkstream': 'Gasoducto submarino TurkStream',
      'pipe-europipe2': 'Gasoducto Europipe II del mar del Norte',
      'cable-amitie-tat': 'Cable Amitié del Atlántico Norte',
      'cable-faster-pacific': 'Cable transpacífico FASTER',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: a ${metres} m, límite de protección ${limit} m. Prohibido fondear.`,
    subseaCaution: (line, metres) =>
      `${line}: cerca de la zona de protección (${metres} m). Vigile su posición por si garrea el ancla.`,
    subseaSafe: (line, metres) => `${line}: distancia segura (${metres} m).`,
  },
  de: {
    colregsCpa: 'Nahe Passagen und Kollisionsverhütung (CPA / TCPA)',
    iso15016WaveLoss: 'Fahrtverlust durch Wellen und Wind (ISO 15016)',
    bathymetryUkc: 'Meeresboden und Kielfreiheit',
    turningBasin: 'Drehkreis (2,5 Schiffslängen) und Seitenwind',
    anchorageHeat: 'Schiffe vor Anker',
    greenCorridor: 'Landstrom und grüne Kraftstoffe',
    subseaInfra: 'Seekabel und Unterwasserleitungen',
    spoofingAnomaly: 'Satellitenstörung und falsche Positionen',
    convoyTactical: 'Flotten- und Konvoiformation',
    shorePowerAt: (port, tons) =>
      `${port} hat Landstrom. Bei angenommenen 6 Stunden und 420 kW Hilfsleistung: -${tons} t CO2`,
    shorePowerNone: 'Stationen für Landstrom, LNG und grünes Methanol',
    subseaNone: 'Schutzzonen der Unterwasserleitungen',
    spoofingDetail: 'Störgebiete und falsche AIS-Sprünge',
    on: 'An',
    off: 'Aus',
    subseaLines: {
      'cable-seamewe6': 'Interkontinentales Glasfaserkabel SEA-ME-WE 6',
      'cable-mednautilus': 'MedNautilus-Kabel östliches Mittelmeer und Ägäis',
      'pipe-turkstream': 'Unterwasser-Gaspipeline TurkStream',
      'pipe-europipe2': 'Nordsee-Gaspipeline Europipe II',
      'cable-amitie-tat': 'Nordatlantikkabel Amitié',
      'cable-faster-pacific': 'Transpazifikkabel FASTER',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: ${metres} m entfernt, Schutzgrenze ${limit} m. Ankern ist verboten.`,
    subseaCaution: (line, metres) =>
      `${line}: nahe der Schutzzone (${metres} m). Achten Sie auf Ihre Position, der Anker kann schlieren.`,
    subseaSafe: (line, metres) => `${line}: sicherer Abstand (${metres} m).`,
  },
  it: {
    colregsCpa: 'Passaggi ravvicinati e prevenzione degli abbordi (CPA / TCPA)',
    iso15016WaveLoss: 'Velocità persa per onde e vento (ISO 15016)',
    bathymetryUkc: 'Fondale e margine sotto la chiglia',
    turningBasin: 'Cerchio di evoluzione (2,5 lunghezze) e vento al traverso',
    anchorageHeat: "Navi all'ancora",
    greenCorridor: 'Elettricità da terra e carburanti verdi',
    subseaInfra: 'Cavi e condotte sottomarini',
    spoofingAnomaly: 'Disturbo satellitare e posizioni false',
    convoyTactical: 'Formazione di flotta e convoglio',
    shorePowerAt: (port, tons) =>
      `${port} dispone di elettricità da terra. Ipotizzando 6 ore e 420 kW di potenza ausiliaria: -${tons} t CO2`,
    shorePowerNone: 'Stazioni di elettricità da terra, GNL e metanolo verde',
    subseaNone: 'Zone di protezione delle linee sottomarine',
    spoofingDetail: 'Aree di disturbo e falsi salti AIS',
    on: 'Attivo',
    off: 'Disattivo',
    subseaLines: {
      'cable-seamewe6': 'Cavo intercontinentale SEA-ME-WE 6',
      'cable-mednautilus': 'Cavo MedNautilus del Mediterraneo orientale ed Egeo',
      'pipe-turkstream': 'Gasdotto sottomarino TurkStream',
      'pipe-europipe2': 'Gasdotto Europipe II del Mare del Nord',
      'cable-amitie-tat': 'Cavo Amitié del Nord Atlantico',
      'cable-faster-pacific': 'Cavo transpacifico FASTER',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: a ${metres} m, limite di protezione ${limit} m. Vietato ancorare.`,
    subseaCaution: (line, metres) =>
      `${line}: vicino alla zona di protezione (${metres} m). Controlli la posizione, l'ancora può arare.`,
    subseaSafe: (line, metres) => `${line}: distanza sicura (${metres} m).`,
  },
  hr: {
    colregsCpa: 'Bliski prolasci i izbjegavanje sudara (CPA / TCPA)',
    iso15016WaveLoss: 'Gubitak brzine zbog valova i vjetra (ISO 15016)',
    bathymetryUkc: 'Morsko dno i dubina ispod kobilice',
    turningBasin: 'Krug okreta (2,5 duljine broda) i bočni vjetar',
    anchorageHeat: 'Brodovi na sidru',
    greenCorridor: 'Struja s kopna i zelena goriva',
    subseaInfra: 'Podmorski kabeli i cjevovodi',
    spoofingAnomaly: 'Satelitske smetnje i lažni položaji',
    convoyTactical: 'Formacija flote i konvoja',
    shorePowerAt: (port, tons) =>
      `${port} ima struju s kopna. Uz pretpostavku 6 sati i 420 kW pomoćne snage: -${tons} t CO2`,
    shorePowerNone: 'Postaje za struju s kopna, LNG i zeleni metanol',
    subseaNone: 'Zaštitne zone podmorskih vodova',
    spoofingDetail: 'Područja smetnji i lažni AIS skokovi',
    on: 'Uključeno',
    off: 'Isključeno',
    subseaLines: {
      'cable-seamewe6': 'Međukontinentalni kabel SEA-ME-WE 6',
      'cable-mednautilus': 'Kabel MedNautilus istočnog Sredozemlja i Egeja',
      'pipe-turkstream': 'Podmorski plinovod TurkStream',
      'pipe-europipe2': 'Plinovod Europipe II u Sjevernom moru',
      'cable-amitie-tat': 'Kabel Amitié sjevernog Atlantika',
      'cable-faster-pacific': 'Transpacifički kabel FASTER',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: udaljenost ${metres} m, zaštitna granica ${limit} m. Sidrenje je zabranjeno.`,
    subseaCaution: (line, metres) =>
      `${line}: blizu zaštitne zone (${metres} m). Pratite svoj položaj zbog oranja sidra.`,
    subseaSafe: (line, metres) => `${line}: sigurna udaljenost (${metres} m).`,
  },
  pl: {
    colregsCpa: 'Bliskie minięcia i zapobieganie zderzeniom (CPA / TCPA)',
    iso15016WaveLoss: 'Utrata prędkości przez fale i wiatr (ISO 15016)',
    bathymetryUkc: 'Dno morskie i zapas wody pod stępką',
    turningBasin: 'Obrotnica (2,5 długości statku) i wiatr boczny',
    anchorageHeat: 'Statki na kotwicy',
    greenCorridor: 'Zasilanie z lądu i zielone paliwa',
    subseaInfra: 'Kable i rurociągi podmorskie',
    spoofingAnomaly: 'Zakłócenia satelitarne i fałszywe pozycje',
    convoyTactical: 'Szyk floty i konwoju',
    shorePowerAt: (port, tons) =>
      `${port} ma zasilanie z lądu. Przy założeniu 6 godzin i 420 kW mocy pomocniczej: -${tons} t CO2`,
    shorePowerNone: 'Stacje zasilania z lądu, LNG i zielonego metanolu',
    subseaNone: 'Strefy ochronne linii podmorskich',
    spoofingDetail: 'Obszary zakłóceń i fałszywe skoki AIS',
    on: 'Włączone',
    off: 'Wyłączone',
    subseaLines: {
      'cable-seamewe6': 'Kabel międzykontynentalny SEA-ME-WE 6',
      'cable-mednautilus': 'Kabel MedNautilus wschodniego Morza Śródziemnego i Egejskiego',
      'pipe-turkstream': 'Podmorski gazociąg TurkStream',
      'pipe-europipe2': 'Gazociąg Europipe II na Morzu Północnym',
      'cable-amitie-tat': 'Kabel Amitié północnego Atlantyku',
      'cable-faster-pacific': 'Kabel transpacyficzny FASTER',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: odległość ${metres} m, granica ochronna ${limit} m. Kotwiczenie jest zabronione.`,
    subseaCaution: (line, metres) =>
      `${line}: blisko strefy ochronnej (${metres} m). Należy kontrolować pozycję, kotwica może się wlec.`,
    subseaSafe: (line, metres) => `${line}: bezpieczna odległość (${metres} m).`,
  },
  nb: {
    colregsCpa: 'Nære passeringer og kollisjonsforebygging (CPA / TCPA)',
    iso15016WaveLoss: 'Fartstap fra bølger og vind (ISO 15016)',
    bathymetryUkc: 'Havbunn og klaring under kjølen',
    turningBasin: 'Svingsirkel (2,5 skipslengder) og sidevind',
    anchorageHeat: 'Skip for anker',
    greenCorridor: 'Landstrøm og grønt drivstoff',
    subseaInfra: 'Sjøkabler og undersjøiske rørledninger',
    spoofingAnomaly: 'Satellittforstyrrelser og falske posisjoner',
    convoyTactical: 'Flåte- og konvoiformasjon',
    shorePowerAt: (port, tons) =>
      `${port} har landstrøm. Forutsatt 6 timer og 420 kW hjelpeeffekt: -${tons} t CO2`,
    shorePowerNone: 'Stasjoner for landstrøm, LNG og grønn metanol',
    subseaNone: 'Vernesoner for undersjøiske linjer',
    spoofingDetail: 'Områder med signalforstyrrelser og falske AIS-hopp',
    on: 'På',
    off: 'Av',
    subseaLines: {
      'cable-seamewe6': 'Interkontinental fiberkabel SEA-ME-WE 6',
      'cable-mednautilus': 'MedNautilus-kabelen i østlige Middelhavet og Egeerhavet',
      'pipe-turkstream': 'Undersjøisk gassrørledning TurkStream',
      'pipe-europipe2': 'Gassrørledningen Europipe II i Nordsjøen',
      'cable-amitie-tat': 'Amitié-kabelen i Nord-Atlanteren',
      'cable-faster-pacific': 'Stillehavskabelen FASTER',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: ${metres} m unna, vernegrense ${limit} m. Ankring er forbudt.`,
    subseaCaution: (line, metres) =>
      `${line}: nær vernesonen (${metres} m). Følg med på posisjonen, ankeret kan dregge.`,
    subseaSafe: (line, metres) => `${line}: trygg avstand (${metres} m).`,
  },
  ru: {
    colregsCpa: 'Близкие расхождения и предупреждение столкновений (CPA / TCPA)',
    iso15016WaveLoss: 'Потеря скорости от волн и ветра (ISO 15016)',
    bathymetryUkc: 'Морское дно и запас воды под килем',
    turningBasin: 'Круг разворота (2,5 длины судна) и боковой ветер',
    anchorageHeat: 'Суда на якоре',
    greenCorridor: 'Береговое питание и зелёное топливо',
    subseaInfra: 'Подводные кабели и трубопроводы',
    spoofingAnomaly: 'Глушение спутников и ложные координаты',
    convoyTactical: 'Строй флота и конвоя',
    shorePowerAt: (port, tons) =>
      `В порту ${port} есть береговое питание. При условии 6 часов и 420 кВт вспомогательной мощности: -${tons} т CO2`,
    shorePowerNone: 'Станции берегового питания, СПГ и зелёного метанола',
    subseaNone: 'Охранные зоны подводных линий',
    spoofingDetail: 'Зоны глушения и ложные скачки АИС',
    on: 'Включено',
    off: 'Выключено',
    subseaLines: {
      'cable-seamewe6': 'Межконтинентальный кабель SEA-ME-WE 6',
      'cable-mednautilus': 'Кабель MedNautilus Восточного Средиземноморья и Эгейского моря',
      'pipe-turkstream': 'Подводный газопровод «Турецкий поток»',
      'pipe-europipe2': 'Газопровод Europipe II в Северном море',
      'cable-amitie-tat': 'Североатлантический кабель Amitié',
      'cable-faster-pacific': 'Транстихоокеанский кабель FASTER',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: расстояние ${metres} м, граница охраны ${limit} м. Постановка на якорь запрещена.`,
    subseaCaution: (line, metres) =>
      `${line}: рядом охранная зона (${metres} м). Следите за местом судна, якорь может ползти.`,
    subseaSafe: (line, metres) => `${line}: безопасное расстояние (${metres} м).`,
  },
  uk: {
    colregsCpa: 'Близькі розходження та запобігання зіткненням (CPA / TCPA)',
    iso15016WaveLoss: 'Втрата швидкості через хвилі й вітер (ISO 15016)',
    bathymetryUkc: 'Морське дно і запас води під кілем',
    turningBasin: 'Коло розвороту (2,5 довжини судна) і боковий вітер',
    anchorageHeat: 'Судна на якорі',
    greenCorridor: 'Берегове живлення та зелене паливо',
    subseaInfra: 'Підводні кабелі та трубопроводи',
    spoofingAnomaly: 'Глушіння супутників і хибні координати',
    convoyTactical: 'Стрій флоту й конвою',
    shorePowerAt: (port, tons) =>
      `У порту ${port} є берегове живлення. За умови 6 годин і 420 кВт допоміжної потужності: -${tons} т CO2`,
    shorePowerNone: 'Станції берегового живлення, ЗПГ і зеленого метанолу',
    subseaNone: 'Охоронні зони підводних ліній',
    spoofingDetail: 'Зони глушіння і хибні стрибки АІС',
    on: 'Увімкнено',
    off: 'Вимкнено',
    subseaLines: {
      'cable-seamewe6': 'Міжконтинентальний кабель SEA-ME-WE 6',
      'cable-mednautilus': 'Кабель MedNautilus Східного Середземномор’я та Егейського моря',
      'pipe-turkstream': 'Підводний газопровід «Турецький потік»',
      'pipe-europipe2': 'Газопровід Europipe II у Північному морі',
      'cable-amitie-tat': 'Північноатлантичний кабель Amitié',
      'cable-faster-pacific': 'Транстихоокеанський кабель FASTER',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: відстань ${metres} м, межа охорони ${limit} м. Ставати на якір заборонено.`,
    subseaCaution: (line, metres) =>
      `${line}: поруч охоронна зона (${metres} м). Стежте за місцем судна, якір може повзти.`,
    subseaSafe: (line, metres) => `${line}: безпечна відстань (${metres} м).`,
  },
  ar: {
    colregsCpa: 'المرور القريب وتجنب التصادم (CPA / TCPA)',
    iso15016WaveLoss: 'السرعة المفقودة بسبب الأمواج والرياح (ISO 15016)',
    bathymetryUkc: 'قاع البحر والخلوص تحت العارضة',
    turningBasin: 'دائرة الدوران (2.5 من طول السفينة) والرياح الجانبية',
    anchorageHeat: 'السفن الراسية',
    greenCorridor: 'كهرباء الرصيف والوقود الأخضر',
    subseaInfra: 'الكابلات والأنابيب البحرية',
    spoofingAnomaly: 'التشويش على الأقمار والمواقع الزائفة',
    convoyTactical: 'تشكيل الأسطول والقافلة',
    shorePowerAt: (port, tons) =>
      `يتوفر في ${port} كهرباء من الرصيف. بافتراض 6 ساعات و420 كيلوواط من القدرة المساعدة: -${tons} طن CO2`,
    shorePowerNone: 'محطات كهرباء الرصيف والغاز المسال والميثانول الأخضر',
    subseaNone: 'مناطق حماية الخطوط البحرية',
    spoofingDetail: 'مناطق التشويش وقفزات AIS الزائفة',
    on: 'مفعّل',
    off: 'متوقف',
    subseaLines: {
      'cable-seamewe6': 'كابل SEA-ME-WE 6 العابر للقارات',
      'cable-mednautilus': 'كابل MedNautilus لشرق المتوسط وبحر إيجة',
      'pipe-turkstream': 'خط الغاز البحري ترك ستريم',
      'pipe-europipe2': 'خط الغاز Europipe II في بحر الشمال',
      'cable-amitie-tat': 'كابل Amitié في شمال الأطلسي',
      'cable-faster-pacific': 'كابل FASTER عبر المحيط الهادئ',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}: على بعد ${metres} م، حد الحماية ${limit} م. الرسو ممنوع.`,
    subseaCaution: (line, metres) =>
      `${line}: قرب منطقة الحماية (${metres} م). راقب موقعك تحسبًا لانجراف المرساة.`,
    subseaSafe: (line, metres) => `${line}: مسافة آمنة (${metres} م).`,
  },
  zh: {
    colregsCpa: '近距离会遇与避碰（CPA / TCPA）',
    iso15016WaveLoss: '风浪造成的航速损失（ISO 15016）',
    bathymetryUkc: '海底与龙骨下富余水深',
    turningBasin: '回旋圆（2.5 倍船长）与横风',
    anchorageHeat: '锚泊船舶',
    greenCorridor: '岸电与绿色燃料站点',
    subseaInfra: '海底电缆与管道',
    spoofingAnomaly: '卫星干扰与虚假船位',
    convoyTactical: '船队与护航编队',
    shorePowerAt: (port, tons) =>
      `${port} 有岸电。假设 6 小时、420 kW 辅助功率：-${tons} 吨 CO2`,
    shorePowerNone: '岸电、LNG 与绿色甲醇站点',
    subseaNone: '海底线路保护区',
    spoofingDetail: '信号干扰区域与虚假 AIS 跳变',
    on: '开',
    off: '关',
    subseaLines: {
      'cable-seamewe6': 'SEA-ME-WE 6 洲际光缆',
      'cable-mednautilus': 'MedNautilus 东地中海与爱琴海光缆',
      'pipe-turkstream': '土耳其溪海底天然气管道',
      'pipe-europipe2': 'Europipe II 北海天然气管道',
      'cable-amitie-tat': 'Amitié 北大西洋光缆',
      'cable-faster-pacific': 'FASTER 跨太平洋光缆',
    },
    subseaCritical: (line, metres, limit) =>
      `${line}：相距 ${metres} 米，保护界限 ${limit} 米。禁止抛锚。`,
    subseaCaution: (line, metres) =>
      `${line}：接近保护区（${metres} 米）。请注意船位，防止走锚。`,
    subseaSafe: (line, metres) => `${line}：安全距离（${metres} 米）。`,
  },
};

export function mapLayerWords(): MapLayerWords {
  return WORDS[resolveCoreReplyLocale(getActiveLocale())];
}
