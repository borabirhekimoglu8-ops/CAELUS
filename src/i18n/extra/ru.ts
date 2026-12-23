import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = Спросите CAELUS
home-ask-open-full = Полный вид
home-ask-lead = Отвечает на вопросы о портах, судах, погоде и маршрутах и показывает, откуда взят каждый ответ.
home-ask-lead-route = Маршрут { $from } → { $to } отправляется вместе с вопросом.
home-ask-input-label = Ваш вопрос
home-ask-placeholder = Например: какие документы нужны для захода в этот порт?
home-ask-submit = Спросить
home-ask-busy = Отвечаю
home-ask-chips-label = Готовые вопросы
home-ask-chip-straits = Через какие проливы проходит этот маршрут?
home-ask-chip-entry = Что нужно для захода в порт { $port }?
home-ask-chip-weather = Какое море у порта { $port }?
home-ask-chip-entry-generic = Какие документы нужны для захода в порт?
home-ask-chip-weather-generic = Какое сегодня море у Роттердама?
home-ask-chip-agents-generic = Какие судовые агенты есть в Сингапуре?
home-ask-failed = Сейчас ответа нет. Попробуйте чуть позже.
home-ask-source = Источник:
home-ask-ungrounded = Проверенные данные не использованы, ответ основан на общих знаниях
home-ask-from-app = Собственный расчёт CAELUS
home-ask-why = Почему такой ответ?
home-ask-why-body = Вместе с вопросом отправлена эта информация с экрана: { $context }
caelus-sea-greeting = Я CAELUS. Спрашивайте меня о море.
caelus-sea-listen = Слушать
caelus-sea-voice-off = Выключить голос
caelus-sea-voice-on = Включить голос
caelus-sea-no-voice = На этом устройстве нет голоса для этого языка. Ответы можно читать, а море слушать.
caelus-sea-voice-failed = Устройство не смогло запустить голос.
caelus-sea-listening = Слушаю.
caelus-sea-mic = Спросить голосом
caelus-sea-mic-title = Браузер может использовать свой сервер, чтобы превратить речь в текст.
caelus-sea-mic-none = Этот браузер не принимает голосовые вопросы. Напишите вопрос.
caelus-sea-mic-failed = Я вас не расслышал.
caelus-sea-placeholder = Напишите вопрос
caelus-sea-wave = Волны { $height } м
caelus-sea-wave-unknown = Высота волны неизвестна
caelus-sea-wave-at = { $place } · волны { $height } м в открытом море
caelus-sea-wave-unknown-at = { $place } · высота волны неизвестна
caelus-sea-roughest = Самое бурное море сейчас, { $height } м · { $place }
caelus-sea-more = Прокрутите, чтобы увидеть больше
`,
  dictionary: {
    nav: {
      passage: 'Планирование маршрутов',
      fleet_studio: 'Флот и 3D-студия',
      agencies: 'Порты и портовые власти',
      manifests: 'Манифесты и коммерция',
      executive: 'Финансы',
      worldmonitor: 'Проливы',
      market_watch: 'Рынок',
      gbrain: 'Память компании и документы',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: 'Постройте новый морской маршрут и проверьте, выполним ли он',
      heroSubtitle: 'Выберите порт отхода и порт назначения по названию или коду. Маршрут, глубины проливов, местные агенты и оценка дохода рассчитаются за вас.',
      originLabel: 'Порт отхода',
      destinationLabel: 'Порт назначения',
      selectOriginPlaceholder: 'Выберите порт отхода...',
      selectDestinationPlaceholder: 'Выберите порт назначения...',
      launchPassageBtn: 'Открыть 3D-карту и симулятор',
      juryDemoBtn: 'Обзор за 3 минуты',
    },
  },
};
