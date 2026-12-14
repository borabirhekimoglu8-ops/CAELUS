/**
 * Klas belge takvimi ile gemi belge kasası arasındaki köprü.
 *
 * Klas takvimindeki her belge satırı, kasadaki (Liman Girişi ve P&I panosuyla ortak) bir belge
 * türüne karşılık gelir. Kasada o gemi için kayıtlı bir bitiş tarihi varsa takvim onu kullanır;
 * kullanıcı takvimde tarihi değiştirip kaydederse kayıt kasaya düşer ve sayfa kapansa da kalır.
 * Karşılığı olmayan satırlar (ör. HSC izinleri) yalnızca bu oturumda düzenlenir.
 */
import { latestOfKind, type ShipCertificate } from '../../domain/portEntry/certificateTracker';

export const CLASS_CERT_TO_VAULT_KIND: Readonly<Record<string, string>> = {
  pssc: 'pssc',
  class: 'class-hull',
  load_line: 'load-line',
  iopp: 'iopp',
  ism_doc: 'doc',
  ism_smc: 'smc',
  issc: 'issc',
  mlc: 'mlc',
  ispp: 'ispp',
  iapp: 'iapp',
  tonnage: 'itc',
  pi: 'pi-coe',
  bunker: 'bunkers',
  pax_liability: 'athens',
};

/** Kasadaki en güncel bitiş tarihleri, klas takvimi satır kimliğine göre. */
export function vaultExpiryOverrides(certs: readonly ShipCertificate[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [defId, kind] of Object.entries(CLASS_CERT_TO_VAULT_KIND)) {
    const latest = latestOfKind([...certs], kind);
    if (latest?.expiresOn) out[defId] = latest.expiresOn;
  }
  return out;
}
