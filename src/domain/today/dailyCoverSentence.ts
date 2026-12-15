import type { CaelusLocale } from '../../i18n';

/**
 * Daily 3D Fleet Cover sentence built strictly from real live counts (zero fabricated counts).
 * Kept in its own leaf module so `HomeHubScreen` does not pull the full 4-locale Bugün copy
 * table into the initial entry chunk (`<= 250 KB` gzip budget).
 */
export function formatDailyCoverSentence(
  locale: CaelusLocale,
  shipsAtSeaCount: number,
  alertCount: number
): string {
  const n = Math.max(0, Math.round(shipsAtSeaCount));
  const m = Math.max(0, Math.round(alertCount));
  if (locale === 'tr') {
    return `Bugün ${n} gemi seferde, ${m} uyarı`;
  }
  if (locale === 'el') {
    const shipWord = n === 1 ? 'πλοίο' : 'πλοία';
    const alertWord = m === 1 ? 'ειδοποίηση' : 'ειδοποιήσεις';
    return `Σήμερα: ${n} ${shipWord} εν πλω, ${m} ${alertWord}`;
  }
  if (locale === 'fr') {
    const shipWord = n === 1 ? 'navire' : 'navires';
    const alertWord = m === 1 ? 'alerte' : 'alertes';
    return `Aujourd’hui : ${n} ${shipWord} en mer, ${m} ${alertWord}`;
  }
  const shipWord = n === 1 ? 'ship' : 'ships';
  const alertWord = m === 1 ? 'alert' : 'alerts';
  return `Today: ${n} ${shipWord} at sea, ${m} ${alertWord}`;
}
