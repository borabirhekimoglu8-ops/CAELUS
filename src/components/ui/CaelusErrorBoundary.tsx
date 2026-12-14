import React from 'react';
import { translate, pickLocaleText, type CaelusLocale } from '../../i18n';

function detectActiveLocale(): CaelusLocale {
  if (typeof document !== 'undefined') {
    const raw = (document.documentElement.lang || '').slice(0, 2).toLowerCase();
    if (raw === 'en' || raw === 'el' || raw === 'fr' || raw === 'tr') return raw;
  }
  return 'en';
}

interface CaelusErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
  onResetToHome?: () => void;
  /** Optional replacement view (e.g. a flat route drawing when the 3D map can't start). Gets a retry handle. */
  renderFallback?: (ctx: { errorMessage: string; retry: () => void }) => React.ReactNode;
}

interface CaelusErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isChunkError: boolean;
}

function detectChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? '');
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    msg
  );
}

export class CaelusErrorBoundary extends React.Component<
  CaelusErrorBoundaryProps,
  CaelusErrorBoundaryState
> {
  constructor(props: CaelusErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: unknown): CaelusErrorBoundaryState {
    const message = error instanceof Error ? error.message : String(error ?? 'Unknown error');
    return {
      hasError: true,
      errorMessage: message,
      isChunkError: detectChunkLoadError(error),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    if (typeof console !== 'undefined') {
      console.error('[CAELUS ErrorBoundary]', error, info.componentStack);
    }
  }

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '', isChunkError: false });
    this.props.onResetToHome?.();
  };

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '', isChunkError: false });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.renderFallback && !this.state.isChunkError) {
      return this.props.renderFallback({ errorMessage: this.state.errorMessage, retry: this.handleRetry });
    }

    const activeLoc = detectActiveLocale();
    const isWebGlError = /webgl/i.test(this.state.errorMessage);
    return (
      <div
        role="alert"
        data-testid="caelus-error-boundary"
        style={{
          width: '100%',
          minHeight: '220px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          background: '#070D19',
          color: '#F1F5F9',
        }}
      >
        <div
          className="caelus-frosted-panel"
          style={{
            maxWidth: '480px',
            width: '100%',
            padding: '20px',
            background: 'rgba(15, 25, 45, 0.94)',
            border: '1px solid rgba(56, 189, 248, 0.4)',
            borderRadius: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#F8FAFC' }}>
            {this.props.fallbackTitle ??
              pickLocaleText(
                {
                  tr: 'Bu bölüm şu an açılamadı',
                  en: 'This section could not open right now',
                  el: 'Αυτή η ενότητα δεν άνοιξε αυτή τη στιγμή',
                  fr: "Cette section n'a pas pu s'ouvrir pour le moment",
                },
                activeLoc
              )}
          </div>
          <div style={{ fontSize: '12.5px', color: '#CBD5E1', lineHeight: 1.5 }}>
            {this.state.isChunkError
              ? pickLocaleText(
                  {
                    tr: 'CAELUS büyük olasılıkla güncellendi. Sayfayı yenilediğinde yeni sürüm açılır; verilerin kaybolmaz.',
                    en: 'CAELUS was most likely updated. Reload the page to open the new version; your data stays as it was.',
                  },
                  activeLoc
                )
              : pickLocaleText(
                  {
                    tr: 'Sorun yalnızca bu bölümde, uygulamanın geri kalanı çalışıyor. Ana ekrana dönebilir ya da sayfayı yenileyebilirsin.',
                    en: 'The problem is only in this section; the rest of the app still works. You can go back home or reload the page.',
                  },
                  activeLoc
                )}
          </div>
          {isWebGlError && (
            <div data-testid="caelus-error-webgl-hint" style={{ fontSize: '12.5px', color: '#F8FAFC', lineHeight: 1.5 }}>
              {pickLocaleText(
                {
                  tr: 'Bu cihazda 3B harita açılamadı (tarayıcının 3B grafik desteği kapalı). Tarayıcıda donanım hızlandırmayı açıp sayfayı yenileyebilirsiniz.',
                  en: 'The 3D map could not start on this device (3D graphics support is off in the browser). Turn on hardware acceleration in your browser and reload the page.',
                  el: 'Ο τρισδιάστατος χάρτης δεν ξεκίνησε σε αυτή τη συσκευή (η υποστήριξη 3D γραφικών είναι απενεργοποιημένη). Ενεργοποιήστε την επιτάχυνση υλικού και ανανεώστε τη σελίδα.',
                  fr: "La carte 3D n'a pas pu démarrer sur cet appareil (prise en charge des graphismes 3D désactivée). Activez l'accélération matérielle du navigateur puis rechargez la page.",
                },
                activeLoc
              )}
            </div>
          )}
          {this.state.errorMessage && (
            // Ham hata metni (ör. WebGL JSON) varsayılan olarak katlı: kullanıcıya önce sade açıklama gösterilir
            <details className="caelus-error-details" data-testid="caelus-error-technical-details">
              <summary style={{ color: '#94A3B8' }}>
                {pickLocaleText(
                  { tr: 'Teknik ayrıntı', en: 'Technical details', el: 'Τεχνικές λεπτομέρειες', fr: 'Détails techniques' },
                  activeLoc
                )}
              </summary>
              <pre
                className="caelus-mono-num"
                style={{
                  margin: 0,
                  padding: '8px 10px',
                  borderRadius: '4px',
                  background: 'rgba(7, 13, 25, 0.85)',
                  border: '1px solid rgba(148, 163, 184, 0.2)',
                  color: '#94A3B8',
                  fontSize: '12px',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  maxHeight: '110px',
                  overflowY: 'auto',
                }}
              >
                {this.state.errorMessage}
              </pre>
            </details>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
            <button
              type="button"
              onClick={this.handleReload}
              className="caelus-btn-primary"
              style={{ padding: '7px 14px', fontSize: '12px', cursor: 'pointer' }}
            >
              {translate(detectActiveLocale(), 'ui.reloadPage')}
            </button>
            <button
              type="button"
              onClick={this.handleReset}
              className="caelus-btn-ghost"
              style={{ padding: '7px 14px', fontSize: '12px', cursor: 'pointer' }}
            >
              {translate(detectActiveLocale(), 'ui.backToHome')}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
