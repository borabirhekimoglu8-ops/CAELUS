import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = Pregunta a CAELUS
home-ask-open-full = Vista completa
home-ask-lead = Responde preguntas sobre puertos, buques, tiempo y rutas, y muestra de dónde sale cada respuesta.
home-ask-lead-route = La ruta { $from } → { $to } se envía con tu pregunta.
home-ask-input-label = Tu pregunta
home-ask-placeholder = Por ejemplo: ¿Qué documentos hacen falta para entrar en este puerto?
home-ask-submit = Preguntar
home-ask-busy = Respondiendo
home-ask-chips-label = Preguntas listas
home-ask-chip-straits = ¿Por qué estrechos pasa esta ruta?
home-ask-chip-entry = ¿Qué se necesita para entrar en { $port }?
home-ask-chip-weather = ¿Cómo está el mar cerca de { $port }?
home-ask-chip-entry-generic = ¿Qué documentos hacen falta para entrar en un puerto?
home-ask-chip-weather-generic = ¿Cómo está hoy el mar cerca de Róterdam?
home-ask-chip-agents-generic = ¿Qué agentes marítimos hay en Singapur?
home-ask-failed = No hay respuesta ahora. Inténtalo de nuevo en un momento.
home-ask-source = Fuente:
home-ask-ungrounded = Sin datos verificados, basado en conocimiento general
home-ask-from-app = Cálculo propio de CAELUS
home-ask-why = ¿Por qué esta respuesta?
home-ask-why-body = Esta información de la pantalla se envió con tu pregunta: { $context }
caelus-sea-greeting = Soy CAELUS. Pregúntame lo que quieras sobre el mar.
caelus-sea-listen = Escuchar
caelus-sea-voice-off = Apagar la voz
caelus-sea-voice-on = Activar la voz
caelus-sea-no-voice = Este dispositivo no tiene voz para este idioma. Puedes leer las respuestas y oír el mar.
caelus-sea-voice-failed = El dispositivo no pudo iniciar su voz.
caelus-sea-listening = Te escucho.
caelus-sea-mic = Preguntar hablando
caelus-sea-mic-title = Tu navegador puede usar su propio servidor para convertir tu voz en texto.
caelus-sea-mic-none = Este navegador no admite preguntas habladas. Escríbela, por favor.
caelus-sea-mic-failed = No pude oírte.
caelus-sea-placeholder = Escribe tu pregunta
caelus-sea-wave = Olas { $height } m
caelus-sea-wave-unknown = Altura de ola desconocida
caelus-sea-wave-at = { $place } · olas de { $height } m mar adentro
caelus-sea-wave-unknown-at = { $place } · altura de ola desconocida
caelus-sea-roughest = El mar más bravo ahora mismo, { $height } m · { $place }
caelus-sea-more = Desliza para ver más
`,
  dictionary: {
    nav: {
      passage: 'Planificación de rutas',
      fleet_studio: 'Flota y estudio 3D',
      agencies: 'Puertos y autoridades',
      manifests: 'Manifiestos y comercial',
      executive: 'Finanzas',
      worldmonitor: 'Estrechos',
      market_watch: 'Mercado',
      gbrain: 'Memoria y documentos',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: 'Planifica una nueva ruta marítima y comprueba su viabilidad',
      heroSubtitle: 'Elige el puerto de origen y el de destino por nombre o código. La ruta, la profundidad de los estrechos, los agentes locales y una estimación de ingresos se calculan por ti.',
      originLabel: 'Puerto de origen',
      destinationLabel: 'Puerto de destino',
      selectOriginPlaceholder: 'Elige el puerto de origen...',
      selectDestinationPlaceholder: 'Elige el puerto de destino...',
      launchPassageBtn: 'Abrir mapa 3D y simulador',
      juryDemoBtn: 'Resumen de 3 min',
    },
  },
};
