/**
 * Compact World-Stage port stop entry for Port-call Notary (`6.3`, `6.5`, `6.6`).
 * Opens the full Horizon-styled Notary workspace or the public accountless seal verification page.
 */
import type { CaelusLocale } from '../../i18n';
import { useK7DomainCopy } from '../../i18n/extra/k7/loader';
import type { NotaryPortPanelCopy } from '../../i18n/extra/k7/types';

export const NOTARY_PORT_PANEL_COPY: Readonly<Record<CaelusLocale, NotaryPortPanelCopy>> = {
  tr: {
    summary:
      'İki taraflı starya zaman çizelgesi, PDF/kanonik JSON çıktısı ve Ed25519 mühür doğrulama. Mühür kaynak doğruluğunu değil değişiklik yapılmadığını kanıtlar; hukuki tavsiye değildir.',
    openNotaryBtn: 'Deniz Noteri çalışma alanını aç',
    openVerifyBtn: 'Hesapsız yerel mühür doğrula',
  },
  en: {
    summary:
      'Two-sided laytime split timeline, PDF/canonical JSON export and Ed25519 seal check. The seal proves post-seal integrity only, not source truth, and is not legal advice.',
    openNotaryBtn: 'Open Port-call Notary',
    openVerifyBtn: 'Verify a seal locally',
  },
  el: {
    summary:
      'Διμερές χρονολόγιο σταλιών, εξαγωγή PDF/κανονικού JSON και έλεγχος σφραγίδας Ed25519. Η σφραγίδα αποδεικνύει μόνο ακεραιότητα μετά τη σφράγιση, όχι ακρίβεια πηγής, και δεν αποτελεί νομική συμβουλή.',
    openNotaryBtn: 'Άνοιγμα Ναυτικού Συμβολαιογράφου',
    openVerifyBtn: 'Τοπικός έλεγχος σφραγίδας',
  },
  fr: {
    summary:
      'Chronologie bilatérale des staries, export PDF/JSON canonique et vérification de sceau Ed25519. Le sceau prouve uniquement l’intégrité après scellement, non l’exactitude de la source, et ne constitue pas un avis juridique.',
    openNotaryBtn: 'Ouvrir le Notaire d’escale',
    openVerifyBtn: 'Vérifier un sceau localement',
  },
};

export function NotaryPortPanel({
  unlocode,
  portName,
  initialImo,
}: {
  readonly unlocode: string;
  readonly portName: string;
  readonly initialImo: string;
}) {
  const copy = useK7DomainCopy('notaryPortPanel', NOTARY_PORT_PANEL_COPY);
  const params = new URLSearchParams();
  if (unlocode) params.set('unlocode', unlocode);
  if (portName) params.set('port', portName);
  if (/^\d{7}$/.test(initialImo)) params.set('imo', initialImo);
  const notaryHref = `#/notary${params.toString() ? `?${params.toString()}` : ''}`;

  return (
    <div data-testid="world-notary-port-panel" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '6px 0' }}>
      <p style={{ margin: 0, fontSize: 14, color: 'var(--sea-quiet)' }}>{copy.summary}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <a
          href={notaryHref}
          data-testid="world-open-notary"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            minHeight: 44,
            padding: '0 14px',
            border: '1px solid var(--sea-live)',
            color: 'var(--sea-text)',
            textDecoration: 'none',
            fontSize: 14,
          }}
        >
          {copy.openNotaryBtn}
        </a>
        <a
          href="#/notary/verify"
          data-testid="world-open-notary-verify"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            minHeight: 44,
            padding: '0 14px',
            border: '1px solid var(--sea-line)',
            color: 'var(--sea-quiet)',
            textDecoration: 'none',
            fontSize: 14,
          }}
        >
          {copy.openVerifyBtn}
        </a>
      </div>
    </div>
  );
}
