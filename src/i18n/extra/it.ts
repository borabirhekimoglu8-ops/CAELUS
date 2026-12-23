import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = Chiedi a CAELUS
home-ask-open-full = Vista completa
home-ask-lead = Risponde a domande su porti, navi, meteo e rotte e mostra da dove viene ogni risposta.
home-ask-lead-route = La rotta { $from } → { $to } viene inviata con la tua domanda.
home-ask-input-label = La tua domanda
home-ask-placeholder = Per esempio: quali documenti servono per entrare in questo porto?
home-ask-submit = Chiedi
home-ask-busy = Sto rispondendo
home-ask-chips-label = Domande pronte
home-ask-chip-straits = Quali stretti attraversa questa rotta?
home-ask-chip-entry = Cosa serve per entrare a { $port }?
home-ask-chip-weather = Com'è il mare intorno a { $port }?
home-ask-chip-entry-generic = Quali documenti servono per entrare in un porto?
home-ask-chip-weather-generic = Com'è oggi il mare intorno a Rotterdam?
home-ask-chip-agents-generic = Quali agenti marittimi ci sono a Singapore?
home-ask-failed = Nessuna risposta per ora. Riprova tra poco.
home-ask-source = Fonte:
home-ask-ungrounded = Nessun dato verificato usato, basato su conoscenze generali
home-ask-from-app = Calcolo proprio di CAELUS
home-ask-why = Perché questa risposta?
home-ask-why-body = Queste informazioni sullo schermo sono state inviate con la domanda: { $context }
caelus-sea-greeting = Sono CAELUS. Chiedimi qualsiasi cosa sul mare.
caelus-sea-listen = Ascolta
caelus-sea-voice-off = Disattiva la voce
caelus-sea-voice-on = Attiva la voce
caelus-sea-no-voice = Questo dispositivo non ha una voce per questa lingua. Puoi leggere le risposte e sentire il mare.
caelus-sea-voice-failed = Il dispositivo non è riuscito ad avviare la voce.
caelus-sea-listening = Ti ascolto.
caelus-sea-mic = Chiedi a voce
caelus-sea-mic-title = Il browser può usare un proprio server per trasformare la voce in testo.
caelus-sea-mic-none = Questo browser non accetta domande a voce. Scrivila, per favore.
caelus-sea-mic-failed = Non sono riuscito a sentirti.
caelus-sea-placeholder = Scrivi la tua domanda
caelus-sea-wave = Onde { $height } m
caelus-sea-wave-unknown = Altezza delle onde sconosciuta
caelus-sea-wave-at = { $place } · onde di { $height } m al largo
caelus-sea-wave-unknown-at = { $place } · altezza delle onde sconosciuta
caelus-sea-roughest = Il mare più agitato in questo momento, { $height } m · { $place }
caelus-sea-more = Scorri per vedere altro
`,
  dictionary: {
    nav: {
      passage: 'Pianificazione rotte',
      fleet_studio: 'Flotta e studio 3D',
      agencies: 'Porti e autorità',
      manifests: 'Manifesti e commerciale',
      executive: 'Finanza',
      worldmonitor: 'Stretti',
      market_watch: 'Mercato',
      gbrain: 'Memoria e documenti',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: 'Pianifica una nuova rotta e verificane la fattibilità',
      heroSubtitle: 'Scegli il porto di partenza e di arrivo per nome o codice. Rotta, profondità degli stretti, agenti locali e stima dei ricavi vengono calcolati per te.',
      originLabel: 'Porto di partenza',
      destinationLabel: 'Porto di arrivo',
      selectOriginPlaceholder: 'Scegli il porto di partenza...',
      selectDestinationPlaceholder: 'Scegli il porto di arrivo...',
      launchPassageBtn: 'Apri mappa 3D e simulatore',
      juryDemoBtn: 'Sintesi in 3 min',
    },
  },
};
