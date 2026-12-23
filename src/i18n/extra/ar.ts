import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = اسأل CAELUS
home-ask-open-full = العرض الكامل
home-ask-lead = يجيب عن الأسئلة حول الموانئ والسفن والطقس والمسارات، ويبيّن مصدر كل إجابة.
home-ask-lead-route = يُرسل المسار { $from } → { $to } مع سؤالك.
home-ask-input-label = سؤالك
home-ask-placeholder = مثلاً: ما المستندات المطلوبة لدخول هذا الميناء؟
home-ask-submit = اسأل
home-ask-busy = جارٍ الرد
home-ask-chips-label = أسئلة جاهزة
home-ask-chip-straits = ما المضائق التي يمر بها هذا المسار؟
home-ask-chip-entry = ما المطلوب لدخول ميناء { $port }؟
home-ask-chip-weather = كيف حال البحر قرب { $port }؟
home-ask-chip-entry-generic = ما المستندات المطلوبة لدخول ميناء؟
home-ask-chip-weather-generic = كيف حال البحر قرب روتردام اليوم؟
home-ask-chip-agents-generic = من هم وكلاء السفن في سنغافورة؟
home-ask-failed = لا توجد إجابة الآن. حاول مرة أخرى بعد قليل.
home-ask-source = المصدر:
home-ask-ungrounded = لم تُستخدم بيانات موثقة، الإجابة من المعرفة العامة
home-ask-from-app = حساب CAELUS نفسه
home-ask-why = لماذا هذه الإجابة؟
home-ask-why-body = أُرسلت معلومات الشاشة هذه مع سؤالك: { $context }
caelus-sea-greeting = أنا CAELUS. اسألني أي شيء عن البحر.
caelus-sea-listen = استمع
caelus-sea-voice-off = إيقاف الصوت
caelus-sea-voice-on = تشغيل الصوت
caelus-sea-no-voice = لا يوجد في هذا الجهاز صوت لهذه اللغة. يمكنك قراءة الإجابات وسماع البحر.
caelus-sea-voice-failed = تعذّر على الجهاز تشغيل صوته.
caelus-sea-listening = أنا أستمع.
caelus-sea-mic = اسأل بصوتك
caelus-sea-mic-title = قد يستخدم متصفحك خادمه الخاص لتحويل صوتك إلى نص.
caelus-sea-mic-none = هذا المتصفح لا يقبل الأسئلة الصوتية. اكتب سؤالك من فضلك.
caelus-sea-mic-failed = لم أتمكن من سماعك.
caelus-sea-placeholder = اكتب سؤالك
caelus-sea-wave = الأمواج { $height } م
caelus-sea-wave-unknown = ارتفاع الموج غير معروف
caelus-sea-wave-at = { $place } · أمواج البحر المفتوح { $height } م
caelus-sea-wave-unknown-at = { $place } · ارتفاع الموج غير معروف
caelus-sea-roughest = أشد البحار اضطرابًا الآن، { $height } م · { $place }
caelus-sea-more = مرّر للمزيد
`,
  dictionary: {
    nav: {
      passage: 'تخطيط المسارات',
      fleet_studio: 'الأسطول والاستوديو ثلاثي الأبعاد',
      agencies: 'الموانئ والسلطات',
      manifests: 'بيانات الشحن والتجارة',
      executive: 'المالية',
      worldmonitor: 'المضائق',
      market_watch: 'السوق',
      gbrain: 'ذاكرة الشركة والمستندات',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: 'خطط لمسار بحري جديد وتحقق من جدواه',
      heroSubtitle: 'اختر ميناء المغادرة وميناء الوصول بالاسم أو الرمز. يُحسب لك المسار وأعماق المضائق والوكلاء المحليون وتقدير الإيراد.',
      originLabel: 'ميناء المغادرة',
      destinationLabel: 'ميناء الوصول',
      selectOriginPlaceholder: 'اختر ميناء المغادرة...',
      selectDestinationPlaceholder: 'اختر ميناء الوصول...',
      launchPassageBtn: 'افتح الخريطة ثلاثية الأبعاد والمحاكي',
      juryDemoBtn: 'ملخص في 3 دقائق',
    },
  },
};
