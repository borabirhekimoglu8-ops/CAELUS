import { Suspense, useState, type ReactNode } from 'react';
import { pickLocaleText } from '../../i18n/activeLocale';

/** A section that loads its contents only once opened. */
export function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <details data-testid={id} onToggle={(e) => e.currentTarget.open && setOpened(true)}>
      <summary style={{ cursor: 'pointer', color: 'var(--sea-live)' }}>{title}</summary>
      {opened && (
        <Suspense fallback={<p>{pickLocaleText({ tr: 'Yükleniyor…', en: 'Loading…' })}</p>}>
          {children}
          <span hidden data-testid={`${id}-loaded`} />
        </Suspense>
      )}
    </details>
  );
}
