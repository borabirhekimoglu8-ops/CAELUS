/** What the emergency page says in the sky: the card in hand and how far it is. */
import type { CaelusLocale } from '../../i18n';

export const EMERGENCY_LEAD: Record<CaelusLocale, { readonly lead: (done: number, of: number) => string; readonly choose: string }> = {
  tr: { lead: (n, of) => `${of} adımdan ${n} tanesi tamam. Şirketin onaylı planı her zaman önce gelir.`, choose: 'Ne oldu?' },
  en: { lead: (n, of) => `${n} of ${of} steps done. The company’s approved plan always comes first.`, choose: 'What happened?' },
  el: { lead: (n, of) => `Έγιναν ${n} από τα ${of} βήματα. Το εγκεκριμένο σχέδιο της εταιρείας προηγείται πάντα.`, choose: 'Τι συνέβη;' },
  fr: { lead: (n, of) => `${n} étapes faites sur ${of}. Le plan approuvé de la compagnie passe toujours avant.`, choose: 'Que s’est-il passé ?' },
};
