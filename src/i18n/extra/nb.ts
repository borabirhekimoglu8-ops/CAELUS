import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = Spør CAELUS
home-ask-open-full = Full visning
home-ask-lead = Svarer på spørsmål om havner, skip, vær og ruter, og viser hvor hvert svar kommer fra.
home-ask-lead-route = Ruten { $from } → { $to } sendes med spørsmålet ditt.
home-ask-input-label = Spørsmålet ditt
home-ask-placeholder = For eksempel: Hvilke dokumenter trengs for å anløpe denne havnen?
home-ask-submit = Spør
home-ask-busy = Svarer
home-ask-chips-label = Ferdige spørsmål
home-ask-chip-straits = Hvilke streder går denne ruten gjennom?
home-ask-chip-entry = Hva trengs for å anløpe { $port }?
home-ask-chip-weather = Hvordan er sjøen ved { $port }?
home-ask-chip-entry-generic = Hvilke dokumenter trengs for å anløpe en havn?
home-ask-chip-weather-generic = Hvordan er sjøen ved Rotterdam i dag?
home-ask-chip-agents-generic = Hvilke skipsagenter finnes i Singapore?
home-ask-failed = Ikke noe svar akkurat nå. Prøv igjen om litt.
home-ask-source = Kilde:
home-ask-ungrounded = Ingen verifiserte data brukt, bygger på generell kunnskap
home-ask-from-app = CAELUS' egen beregning
home-ask-why = Hvorfor dette svaret?
home-ask-why-body = Denne skjerminformasjonen ble sendt med spørsmålet: { $context }
caelus-sea-greeting = Jeg er CAELUS. Spør meg om hva som helst om havet.
caelus-sea-listen = Hør
caelus-sea-voice-off = Slå av stemmen
caelus-sea-voice-on = Slå på stemmen
caelus-sea-no-voice = Denne enheten har ingen stemme for dette språket. Du kan lese svarene og høre havet.
caelus-sea-voice-failed = Enheten kunne ikke starte stemmen.
caelus-sea-listening = Jeg lytter.
caelus-sea-mic = Spør med stemmen
caelus-sea-mic-title = Nettleseren kan bruke sin egen tjener for å gjøre stemmen din om til tekst.
caelus-sea-mic-none = Denne nettleseren tar ikke imot talte spørsmål. Skriv det, takk.
caelus-sea-mic-failed = Jeg kunne ikke høre deg.
caelus-sea-placeholder = Skriv spørsmålet ditt
caelus-sea-wave = Bølger { $height } m
caelus-sea-wave-unknown = Ukjent bølgehøyde
caelus-sea-wave-at = { $place } · { $height } m bølger til havs
caelus-sea-wave-unknown-at = { $place } · ukjent bølgehøyde
caelus-sea-roughest = Groveste sjø akkurat nå, { $height } m · { $place }
caelus-sea-more = Rull for mer
`,
  dictionary: {
    nav: {
      passage: 'Ruteplanlegging',
      fleet_studio: 'Flåte og 3D-studio',
      agencies: 'Havner og myndigheter',
      manifests: 'Manifester og handel',
      executive: 'Økonomi',
      worldmonitor: 'Streder',
      market_watch: 'Marked',
      gbrain: 'Bedriftsminne og dokumenter',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: 'Planlegg en ny sjørute og sjekk om den går',
      heroSubtitle: 'Velg avgangs- og bestemmelseshavn etter navn eller havnekode. Rute, dybder i streder, lokale agenter og et inntektsanslag regnes ut for deg.',
      originLabel: 'Avgangshavn',
      destinationLabel: 'Bestemmelseshavn',
      selectOriginPlaceholder: 'Velg avgangshavn...',
      selectDestinationPlaceholder: 'Velg bestemmelseshavn...',
      launchPassageBtn: 'Åpne 3D-kart og simulator',
      juryDemoBtn: '3-minutters sammendrag',
    },
  },
};
