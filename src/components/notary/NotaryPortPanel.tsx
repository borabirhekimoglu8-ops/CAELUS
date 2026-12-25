/**
 * Compact World-Stage port stop entry for Port-call Notary (`6.3`, `6.5`, `6.6`).
 * Opens the full Horizon-styled Notary workspace or the public accountless seal verification page.
 */
import { pickLocaleText } from '../../i18n/activeLocale';

export function NotaryPortPanel({
  unlocode,
  portName,
  initialImo,
}: {
  readonly unlocode: string;
  readonly portName: string;
  readonly initialImo: string;
}) {
  const params = new URLSearchParams();
  if (unlocode) params.set('unlocode', unlocode);
  if (portName) params.set('port', portName);
  if (/^\d{7}$/.test(initialImo)) params.set('imo', initialImo);
  const notaryHref = `#/notary${params.toString() ? `?${params.toString()}` : ''}`;

  return (
    <div data-testid="world-notary-port-panel" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '6px 0' }}>
      <p style={{ margin: 0, fontSize: 14, color: 'var(--sea-quiet)' }}>
        {pickLocaleText({
          tr: 'İki taraflı starya zaman çizelgesi, PDF/kanonik JSON çıktısı ve Ed25519 mühür doğrulama. Mühür kaynak doğruluğunu değil değişiklik yapılmadığını kanıtlar; hukuki tavsiye değildir.',
          en: 'Two-sided laytime split timeline, PDF/canonical JSON export and Ed25519 seal check. The seal proves post-seal integrity only, not source truth, and is not legal advice.',
        })}
      </p>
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
          {pickLocaleText({ tr: 'Deniz Noteri çalışma alanını aç', en: 'Open Port-call Notary' })}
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
          {pickLocaleText({ tr: 'Hesapsız yerel mühür doğrula', en: 'Verify a seal locally' })}
        </a>
      </div>
    </div>
  );
}
