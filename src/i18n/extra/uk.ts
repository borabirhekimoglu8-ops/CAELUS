import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = Запитайте CAELUS
home-ask-open-full = Повний вигляд
home-ask-lead = Відповідає на запитання про порти, судна, погоду й маршрути та показує, звідки взято кожну відповідь.
home-ask-lead-route = Маршрут { $from } → { $to } надсилається разом із запитанням.
home-ask-input-label = Ваше запитання
home-ask-placeholder = Наприклад: які документи потрібні для заходу в цей порт?
home-ask-submit = Запитати
home-ask-busy = Відповідаю
home-ask-chips-label = Готові запитання
home-ask-chip-straits = Якими протоками проходить цей маршрут?
home-ask-chip-entry = Що потрібно для заходу в порт { $port }?
home-ask-chip-weather = Яке море біля порту { $port }?
home-ask-chip-entry-generic = Які документи потрібні для заходу в порт?
home-ask-chip-weather-generic = Яке сьогодні море біля Роттердама?
home-ask-chip-agents-generic = Які суднові агенти є в Сінгапурі?
home-ask-failed = Зараз відповіді немає. Спробуйте трохи згодом.
home-ask-source = Джерело:
home-ask-ungrounded = Перевірені дані не використано, відповідь спирається на загальні знання
home-ask-from-app = Власний розрахунок CAELUS
home-ask-why = Чому така відповідь?
home-ask-why-body = Разом із запитанням надіслано цю інформацію з екрана: { $context }
caelus-sea-greeting = Я CAELUS. Питайте мене про море.
caelus-sea-listen = Слухати
caelus-sea-voice-off = Вимкнути голос
caelus-sea-voice-on = Увімкнути голос
caelus-sea-no-voice = На цьому пристрої немає голосу для цієї мови. Відповіді можна читати, а море слухати.
caelus-sea-voice-failed = Пристрій не зміг запустити голос.
caelus-sea-listening = Слухаю.
caelus-sea-mic = Запитати голосом
caelus-sea-mic-title = Браузер може використовувати власний сервер, щоб перетворити мовлення на текст.
caelus-sea-mic-none = Цей браузер не приймає голосових запитань. Напишіть запитання.
caelus-sea-mic-failed = Я вас не почув.
caelus-sea-placeholder = Напишіть запитання
caelus-sea-wave = Хвилі { $height } м
caelus-sea-wave-unknown = Висота хвилі невідома
caelus-sea-wave-at = { $place } · хвилі { $height } м у відкритому морі
caelus-sea-wave-unknown-at = { $place } · висота хвилі невідома
caelus-sea-roughest = Найбурхливіше море зараз, { $height } м · { $place }
caelus-sea-more = Прокрутіть, щоб побачити більше
`,
  dictionary: {
    nav: {
      passage: 'Планування маршрутів',
      fleet_studio: 'Флот і 3D-студія',
      agencies: 'Порти та портова влада',
      manifests: 'Маніфести й комерція',
      executive: 'Фінанси',
      worldmonitor: 'Протоки',
      market_watch: 'Ринок',
      gbrain: 'Пам’ять компанії та документи',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: 'Прокладіть новий морський маршрут і перевірте, чи він здійсненний',
      heroSubtitle: 'Оберіть порт відходу та порт призначення за назвою чи кодом. Маршрут, глибини проток, місцеві агенти й оцінка доходу розрахуються за вас.',
      originLabel: 'Порт відходу',
      destinationLabel: 'Порт призначення',
      selectOriginPlaceholder: 'Оберіть порт відходу...',
      selectDestinationPlaceholder: 'Оберіть порт призначення...',
      launchPassageBtn: 'Відкрити 3D-карту й симулятор',
      juryDemoBtn: 'Огляд за 3 хвилини',
    },
  },
};
