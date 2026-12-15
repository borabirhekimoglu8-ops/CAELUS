import React from 'react';
import { Sparkles } from 'lucide-react';
import { useI18n } from '../../i18n';
import { TRUST_UI_COPY } from '../../domain/trust/trustCopy';

export interface CoreScreenContextPayload {
  readonly screenId: string;
  readonly shipImo?: string | null;
  readonly shipName?: string | null;
  readonly portUnlocode?: string | null;
  readonly portName?: string | null;
  readonly voyageId?: string | null;
}

interface AskCoreContextButtonProps {
  readonly context: CoreScreenContextPayload;
  readonly onAskCore: (context: CoreScreenContextPayload) => void;
  readonly className?: string;
}

/**
 * Shared "Çekirdek'e sor" ("Ask Core") button mounted on every operational screen
 * so the user's question automatically includes active ship / port / voyage context.
 */
export const AskCoreContextButton: React.FC<AskCoreContextButtonProps> = ({
  context,
  onAskCore,
  className = '',
}) => {
  const { locale } = useI18n();
  const copy = TRUST_UI_COPY[locale] ?? TRUST_UI_COPY.en;

  return (
    <button
      type="button"
      data-testid="ask-core-context-btn"
      data-screen-id={context.screenId}
      aria-label={copy.askCoreAria}
      title={copy.askCoreAria}
      onClick={() => onAskCore(context)}
      className={`caelus-btn-ghost ${className}`.trim()}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        height: '30px',
        padding: '0 10px',
        fontSize: '12px',
        fontWeight: 600,
        borderRadius: '0px',
        borderColor: 'rgba(196, 166, 111, 0.45)',
        color: 'var(--caelus-gold-text, #F5E7C6)',
        flexShrink: 0,
      }}
    >
      <Sparkles size={12} style={{ color: 'var(--caelus-gold, #C4A66F)', flexShrink: 0 }} />
      <span>{copy.askCoreLabel}</span>
    </button>
  );
};
