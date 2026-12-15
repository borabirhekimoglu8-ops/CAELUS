/**
 * Su çekimi bilinmeyen gemi: kayıtta su çekimi yoksa (0 ya da çok küçük) rota motoru
 * varsayılan bir değerle hesap yapar. Bu varsayıma dayanan UKC, su payı ve sığ su
 * uyarısı ekranda gösterilmez; yerine "su çekimi eksik" yazılır.
 */
export const MIN_KNOWN_DRAFT_METERS = 0.5;

export function hasKnownDraft(vessel: { draftMeters?: number | null } | null | undefined): boolean {
  const d = vessel?.draftMeters;
  return typeof d === 'number' && Number.isFinite(d) && d > MIN_KNOWN_DRAFT_METERS;
}
