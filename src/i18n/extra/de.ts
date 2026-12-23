import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = Frag CAELUS
home-ask-open-full = Vollansicht
home-ask-lead = Beantwortet Fragen zu Häfen, Schiffen, Wetter und Routen und zeigt, woher jede Antwort stammt.
home-ask-lead-route = Die Route { $from } → { $to } wird mit deiner Frage gesendet.
home-ask-input-label = Deine Frage
home-ask-placeholder = Zum Beispiel: Welche Dokumente braucht man, um diesen Hafen anzulaufen?
home-ask-submit = Fragen
home-ask-busy = Antwortet
home-ask-chips-label = Vorbereitete Fragen
home-ask-chip-straits = Durch welche Meerengen führt diese Route?
home-ask-chip-entry = Was braucht man, um { $port } anzulaufen?
home-ask-chip-weather = Wie ist die See vor { $port }?
home-ask-chip-entry-generic = Welche Dokumente braucht man, um einen Hafen anzulaufen?
home-ask-chip-weather-generic = Wie ist heute die See vor Rotterdam?
home-ask-chip-agents-generic = Welche Schiffsagenten gibt es in Singapur?
home-ask-failed = Gerade keine Antwort. Bitte versuch es gleich noch einmal.
home-ask-source = Quelle:
home-ask-ungrounded = Keine geprüften Daten verwendet, beruht auf allgemeinem Wissen
home-ask-from-app = Eigene Berechnung von CAELUS
home-ask-why = Warum diese Antwort?
home-ask-why-body = Diese Angaben vom Bildschirm wurden mit deiner Frage gesendet: { $context }
caelus-sea-greeting = Ich bin CAELUS. Frag mich alles über das Meer.
caelus-sea-listen = Anhören
caelus-sea-voice-off = Stimme aus
caelus-sea-voice-on = Stimme an
caelus-sea-no-voice = Dieses Gerät hat keine Sprechstimme für diese Sprache. Du kannst die Antworten lesen und das Meer hören.
caelus-sea-voice-failed = Das Gerät konnte seine Stimme nicht starten.
caelus-sea-listening = Ich höre zu.
caelus-sea-mic = Per Sprache fragen
caelus-sea-mic-title = Dein Browser nutzt zur Umwandlung deiner Stimme in Text möglicherweise einen eigenen Server.
caelus-sea-mic-none = Dieser Browser nimmt keine gesprochenen Fragen an. Bitte tippe sie ein.
caelus-sea-mic-failed = Ich konnte dich nicht hören.
caelus-sea-placeholder = Schreib deine Frage
caelus-sea-wave = Wellen { $height } m
caelus-sea-wave-unknown = Wellenhöhe unbekannt
caelus-sea-wave-at = { $place } · { $height } m Seegang auf offener See
caelus-sea-wave-unknown-at = { $place } · Wellenhöhe unbekannt
caelus-sea-roughest = Raueste See gerade, { $height } m · { $place }
caelus-sea-more = Für mehr nach unten wischen
`,
  dictionary: {
    nav: {
      passage: 'Routenplanung',
      fleet_studio: 'Flotte und 3D-Studio',
      agencies: 'Häfen und Behörden',
      manifests: 'Manifeste und Handel',
      executive: 'Finanzen',
      worldmonitor: 'Meerengen',
      market_watch: 'Marktbeobachtung',
      gbrain: 'Firmengedächtnis und Dokumente',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: 'Neue Seeroute planen und auf Machbarkeit prüfen',
      heroSubtitle: 'Wähle Abgangs- und Zielhafen nach Name oder Hafencode. Route, Tiefen der Meerengen, örtliche Agenten und eine Erlösschätzung werden für dich berechnet.',
      originLabel: 'Abgangshafen',
      destinationLabel: 'Zielhafen',
      selectOriginPlaceholder: 'Abgangshafen wählen...',
      selectDestinationPlaceholder: 'Zielhafen wählen...',
      launchPassageBtn: '3D-Karte und Simulator öffnen',
      juryDemoBtn: '3-Min.-Überblick',
    },
  },
};
