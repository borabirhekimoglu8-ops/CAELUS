import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = Pitajte CAELUS
home-ask-open-full = Puni prikaz
home-ask-lead = Odgovara na pitanja o lukama, brodovima, vremenu i rutama i pokazuje odakle je svaki odgovor.
home-ask-lead-route = Ruta { $from } → { $to } šalje se uz vaše pitanje.
home-ask-input-label = Vaše pitanje
home-ask-placeholder = Na primjer: koji su dokumenti potrebni za ulazak u ovu luku?
home-ask-submit = Pitaj
home-ask-busy = Odgovaram
home-ask-chips-label = Gotova pitanja
home-ask-chip-straits = Kroz koje tjesnace prolazi ova ruta?
home-ask-chip-entry = Što je potrebno za ulazak u luku { $port }?
home-ask-chip-weather = Kakvo je more kod luke { $port }?
home-ask-chip-entry-generic = Koji su dokumenti potrebni za ulazak u luku?
home-ask-chip-weather-generic = Kakvo je danas more kod Rotterdama?
home-ask-chip-agents-generic = Koji brodski agenti rade u Singapuru?
home-ask-failed = Trenutačno nema odgovora. Pokušajte uskoro ponovno.
home-ask-source = Izvor:
home-ask-ungrounded = Bez provjerenih podataka, na temelju općeg znanja
home-ask-from-app = Vlastiti izračun sustava CAELUS
home-ask-why = Zašto ovaj odgovor?
home-ask-why-body = Ovi podaci sa zaslona poslani su uz pitanje: { $context }
caelus-sea-greeting = Ja sam CAELUS. Pitajte me bilo što o moru.
caelus-sea-listen = Poslušaj
caelus-sea-voice-off = Isključi glas
caelus-sea-voice-on = Uključi glas
caelus-sea-no-voice = Ovaj uređaj nema glas za ovaj jezik. Možete čitati odgovore i slušati more.
caelus-sea-voice-failed = Uređaj nije mogao pokrenuti glas.
caelus-sea-listening = Slušam.
caelus-sea-mic = Pitaj glasom
caelus-sea-mic-title = Preglednik može koristiti svoj poslužitelj za pretvaranje glasa u tekst.
caelus-sea-mic-none = Ovaj preglednik ne prima izgovorena pitanja. Upišite ga.
caelus-sea-mic-failed = Nisam vas čuo.
caelus-sea-placeholder = Upišite pitanje
caelus-sea-wave = Valovi { $height } m
caelus-sea-wave-unknown = Visina valova nepoznata
caelus-sea-wave-at = { $place } · valovi { $height } m na otvorenom moru
caelus-sea-wave-unknown-at = { $place } · visina valova nepoznata
caelus-sea-roughest = Najnemirnije more trenutačno, { $height } m · { $place }
caelus-sea-more = Pomaknite za više
`,
  dictionary: {
    nav: {
      passage: 'Planiranje ruta',
      fleet_studio: 'Flota i 3D studio',
      agencies: 'Luke i lučke vlasti',
      manifests: 'Manifesti i trgovina',
      executive: 'Financije',
      worldmonitor: 'Tjesnaci',
      market_watch: 'Tržište',
      gbrain: 'Memorija tvrtke i dokumenti',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: 'Isplanirajte novu morsku rutu i provjerite je li izvediva',
      heroSubtitle: 'Odaberite polaznu i odredišnu luku po imenu ili kodu. Ruta, dubine tjesnaca, lokalni agenti i procjena prihoda izračunavaju se za vas.',
      originLabel: 'Polazna luka',
      destinationLabel: 'Odredišna luka',
      selectOriginPlaceholder: 'Odaberite polaznu luku...',
      selectDestinationPlaceholder: 'Odaberite odredišnu luku...',
      launchPassageBtn: 'Otvori 3D kartu i simulator',
      juryDemoBtn: 'Sažetak u 3 min',
    },
  },
};
