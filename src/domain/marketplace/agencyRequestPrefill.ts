/**
 * Prompt 27 (Part A.10): one-click agency request. The port page hands the port (and the selected
 * ship, when there is one) to the port-call marketplace form; the user reviews it and presses
 * Publish themselves. Nothing is sent from here.
 */
import type { CaelusLocale } from '../../i18n';

export interface AgencyRequestPrefill {
  readonly unlocode: string;
  readonly shipImo: string | null;
}

type Listener = (p: AgencyRequestPrefill) => void;

const listeners = new Set<Listener>();
let pending: AgencyRequestPrefill | null = null;

const UNLOCODE_RE = /^[A-Z]{2}[A-Z0-9]{3}$/;
const IMO_RE = /^\d{7}$/;

/** Returns false when the port code is not a UN/LOCODE; the ship is dropped when it is not an IMO number. */
export function requestAgencyPrefill(input: { unlocode: string; shipImo?: string | null }): boolean {
  const unlocode = input.unlocode.trim().toUpperCase();
  if (!UNLOCODE_RE.test(unlocode)) return false;
  const imo = input.shipImo && IMO_RE.test(input.shipImo.trim()) ? input.shipImo.trim() : null;
  const prefill = { unlocode, shipImo: imo };
  if (listeners.size === 0) pending = prefill;
  for (const l of listeners) l(prefill);
  return true;
}

/** The marketplace form subscribes while it is mounted; a request made before it mounted is delivered once. */
export function subscribeAgencyPrefill(listener: Listener): () => void {
  listeners.add(listener);
  if (pending) {
    const p = pending;
    pending = null;
    listener(p);
  }
  return () => {
    listeners.delete(listener);
  };
}

/** Picks the company ship with that IMO number, if the company has entered one. */
export function matchShipByImo<T extends { id: string; imo: string }>(ships: readonly T[], imo: string | null): T | null {
  if (!imo) return null;
  return ships.find((s) => s.imo === imo) ?? null;
}

export interface AgencyPrefillCopy {
  readonly buttonLabel: string;
  readonly buttonAria: string;
  readonly banner: string;
  readonly shipNotInCompany: string;
}

export const AGENCY_PREFILL_COPY: Record<CaelusLocale, AgencyPrefillCopy> = {
  tr: {
    buttonLabel: 'Acente talebi hazırla',
    buttonAria: 'Bu liman için pazar yerinde acente talebi formunu doldur',
    banner: 'Talep formu bu liman için dolduruldu. Varış penceresini ve hizmetleri girip kontrol edin; Yayınla düğmesine basana kadar hiçbir şey gönderilmez.',
    shipNotInCompany: 'Seçili gemi şirket filonuzda kayıtlı değil; gemiyi listeden seçin.',
  },
  en: {
    buttonLabel: 'Prepare agency request',
    buttonAria: 'Fill in the marketplace agency request form for this port',
    banner: 'The request form is filled in for this port. Enter the arrival window and services and check them; nothing is sent until you press Publish.',
    shipNotInCompany: "The selected ship is not in your company's fleet; choose the ship from the list.",
  },
  el: {
    buttonLabel: 'Προετοιμασία αιτήματος πρακτόρευσης',
    buttonAria: 'Συμπλήρωση της φόρμας αιτήματος πρακτόρευσης για αυτό το λιμάνι',
    banner: 'Η φόρμα συμπληρώθηκε για αυτό το λιμάνι. Εισαγάγετε το παράθυρο άφιξης και τις υπηρεσίες και ελέγξτε τα· τίποτα δεν αποστέλλεται πριν πατήσετε Δημοσίευση.',
    shipNotInCompany: 'Το επιλεγμένο πλοίο δεν είναι στον στόλο της εταιρείας σας· επιλέξτε το από τη λίστα.',
  },
  fr: {
    buttonLabel: "Préparer une demande d'agence",
    buttonAria: "Remplir le formulaire de demande d'agence pour ce port",
    banner: "Le formulaire est rempli pour ce port. Saisissez la fenêtre d'arrivée et les services puis vérifiez-les ; rien n'est envoyé avant que vous appuyiez sur Publier.",
    shipNotInCompany: "Le navire sélectionné n'est pas dans la flotte de votre société ; choisissez-le dans la liste.",
  },
};
