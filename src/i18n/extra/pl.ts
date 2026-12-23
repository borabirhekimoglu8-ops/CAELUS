import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = Zapytaj CAELUS
home-ask-open-full = Pełny widok
home-ask-lead = Odpowiada na pytania o porty, statki, pogodę i trasy i pokazuje, skąd pochodzi każda odpowiedź.
home-ask-lead-route = Trasa { $from } → { $to } zostanie wysłana razem z pytaniem.
home-ask-input-label = Twoje pytanie
home-ask-placeholder = Na przykład: jakie dokumenty są potrzebne, żeby wejść do tego portu?
home-ask-submit = Zapytaj
home-ask-busy = Odpowiadam
home-ask-chips-label = Gotowe pytania
home-ask-chip-straits = Przez jakie cieśniny przechodzi ta trasa?
home-ask-chip-entry = Co jest potrzebne, żeby wejść do portu { $port }?
home-ask-chip-weather = Jakie jest morze w pobliżu portu { $port }?
home-ask-chip-entry-generic = Jakie dokumenty są potrzebne, żeby wejść do portu?
home-ask-chip-weather-generic = Jakie jest dziś morze koło Rotterdamu?
home-ask-chip-agents-generic = Jacy agenci statkowi działają w Singapurze?
home-ask-failed = Na razie brak odpowiedzi. Spróbuj za chwilę.
home-ask-source = Źródło:
home-ask-ungrounded = Bez zweryfikowanych danych, na podstawie wiedzy ogólnej
home-ask-from-app = Własne obliczenie CAELUS
home-ask-why = Skąd ta odpowiedź?
home-ask-why-body = Te informacje z ekranu wysłano z pytaniem: { $context }
caelus-sea-greeting = Jestem CAELUS. Pytaj mnie o wszystko, co dotyczy morza.
caelus-sea-listen = Posłuchaj
caelus-sea-voice-off = Wyłącz głos
caelus-sea-voice-on = Włącz głos
caelus-sea-no-voice = To urządzenie nie ma głosu w tym języku. Możesz czytać odpowiedzi i słyszeć morze.
caelus-sea-voice-failed = Urządzenie nie mogło uruchomić głosu.
caelus-sea-listening = Słucham.
caelus-sea-mic = Zapytaj głosem
caelus-sea-mic-title = Przeglądarka może używać własnego serwera, by zamienić głos na tekst.
caelus-sea-mic-none = Ta przeglądarka nie przyjmuje pytań głosem. Wpisz je.
caelus-sea-mic-failed = Nie usłyszałem cię.
caelus-sea-placeholder = Wpisz pytanie
caelus-sea-wave = Fale { $height } m
caelus-sea-wave-unknown = Wysokość fali nieznana
caelus-sea-wave-at = { $place } · fale { $height } m na pełnym morzu
caelus-sea-wave-unknown-at = { $place } · wysokość fali nieznana
caelus-sea-roughest = Najbardziej wzburzone morze teraz, { $height } m · { $place }
caelus-sea-more = Przewiń, by zobaczyć więcej
`,
  dictionary: {
    nav: {
      passage: 'Planowanie tras',
      fleet_studio: 'Flota i studio 3D',
      agencies: 'Porty i urzędy',
      manifests: 'Manifesty i handel',
      executive: 'Finanse',
      worldmonitor: 'Cieśniny',
      market_watch: 'Rynek',
      gbrain: 'Pamięć firmy i dokumenty',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: 'Zaplanuj nową trasę morską i sprawdź jej wykonalność',
      heroSubtitle: 'Wybierz port wyjścia i port docelowy po nazwie lub kodzie. Trasa, głębokości cieśnin, lokalni agenci i szacunek przychodu zostaną policzone za ciebie.',
      originLabel: 'Port wyjścia',
      destinationLabel: 'Port docelowy',
      selectOriginPlaceholder: 'Wybierz port wyjścia...',
      selectDestinationPlaceholder: 'Wybierz port docelowy...',
      launchPassageBtn: 'Otwórz mapę 3D i symulator',
      juryDemoBtn: 'Skrót w 3 min',
    },
  },
};
