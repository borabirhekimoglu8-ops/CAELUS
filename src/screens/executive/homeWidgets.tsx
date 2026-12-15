import React from 'react';
import { getIntlLocale, useI18n, type CaelusLocale } from '../../i18n';
import { collectBriefingItemsLight as collectBriefingItems } from '../briefingRegistry';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { ALL_ROLES, getRoleLabel, type BriefingItem, type ModuleId } from '../../platform/types';
import { FreshnessBadge, Pill } from '../../ui/primitives';

/** Role switcher: Executive / Operations-Master / Compliance-Class. */
export const RoleSwitch: React.FC = () => {
  const { locale, t } = useI18n();
  const { role, setRole } = useBaseCaelus();
  return (
    <div className="cx" style={{ flex: 'none' }}>
      <div
        className="cx-seg"
        role="group"
        aria-label={t('screens.homeWidgets.roleSwitchAria')}
        data-testid="role-switch"
      >
        {ALL_ROLES.map((r) => (
          <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}>
            {getRoleLabel(locale, r)}
          </button>
        ))}
      </div>
    </div>
  );
};

const SEVERITY_RANK: Record<BriefingItem['severity'], number> = {
  critical: 0,
  attention: 1,
  info: 2,
};

const SEVERITY_LABEL_BY_LOCALE: Record<CaelusLocale, Record<BriefingItem['severity'], string>> = {
  tr: { critical: 'Kritik', attention: 'Dikkat', info: 'Bilgi' },
  en: { critical: 'Critical', attention: 'Attention', info: 'Info' },
  el: { critical: 'Κρίσιμο', attention: 'Προσοχή', info: 'Πληροφορία' },
  fr: { critical: 'Critique', attention: 'Attention', info: 'Info' },
};

const SELECT_PORTS_FIRST_BY_LOCALE: Record<CaelusLocale, string> = {
  tr: 'Önce kalkış ve varış limanı seçin',
  en: 'Select origin and destination ports first',
  el: 'Επιλέξτε πρώτα λιμάνια αφετηρίας και προορισμού',
  fr: 'Sélectionnez d’abord les ports de départ et d’arrivée',
};

const SEVERITY_TONE: Record<BriefingItem['severity'], 'risk' | 'warn' | 'info'> = {
  critical: 'risk',
  attention: 'warn',
  info: 'info',
};

const GREETING_BY_LOCALE: Record<CaelusLocale, [string, string, string, string]> = {
  tr: ['İyi geceler', 'Günaydın', 'İyi günler', 'İyi akşamlar'],
  en: ['Good night', 'Good morning', 'Good afternoon', 'Good evening'],
  el: ['Καλό βράδυ', 'Καλημέρα', 'Καλό απόγευμα', 'Καλησπέρα'],
  fr: ['Bonne nuit', 'Bonjour', 'Bon après-midi', 'Bonsoir'],
};

export function greetingForLocale(locale: CaelusLocale, now: Date): string {
  const h = now.getHours();
  const tuple = GREETING_BY_LOCALE[locale] ?? GREETING_BY_LOCALE.en;
  const hello = h < 5 ? tuple[0] : h < 12 ? tuple[1] : h < 18 ? tuple[2] : tuple[3];
  const date = now.toLocaleDateString(getIntlLocale(locale), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    weekday: 'long',
  });
  return `${hello} · ${date}`;
}

export function greetingTr(now: Date): string {
  return greetingForLocale('tr', now);
}

/** Daily morning briefing: screen group contributions filtered by role and sorted by severity. */
export const MorningBriefing: React.FC<{
  canOpenTargets: boolean;
  onOpenTarget: (target: { moduleId: ModuleId; screenId?: string }) => void;
  maxItems?: number;
  /** Task 11 PR 4: designed empty states hide panels that have no real items. */
  hideWhenEmpty?: boolean;
}> = ({ canOpenTargets, onOpenTarget, maxItems = 6, hideWhenEmpty = false }) => {
  const { locale, t } = useI18n();
  const ctx = useBaseCaelus();
  const sevLabels = SEVERITY_LABEL_BY_LOCALE[locale] ?? SEVERITY_LABEL_BY_LOCALE.en;
  const items = collectBriefingItems(ctx)
    .filter((i) => !i.roles || i.roles.includes(ctx.role))
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
    .slice(0, maxItems);

  if (hideWhenEmpty && items.length === 0) {
    return null;
  }

  return (
    <section
      className="cx cx-stack-sm caelus-frosted-panel"
      data-testid="morning-briefing"
      aria-label={t('screens.homeWidgets.briefingAria')}
      style={{
        padding: '14px 16px',
      }}
    >
      <div className="cx-between">
        <div>
          <h2 className="cx-h" style={{ fontSize: 15 }}>
            {t('screens.homeWidgets.briefingTitle')}
          </h2>
          <p className="cx-sub">
            {`${greetingForLocale(locale, ctx.now())} · ${t('screens.homeWidgets.viewSuffix', {
              role: getRoleLabel(locale, ctx.role),
            })}`}
          </p>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="cx-note" style={{ margin: 0 }}>
          {t('screens.homeWidgets.noAttentionItems')}
        </p>
      ) : (
        <ol
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {items.map((it) => (
            <li
              key={it.id}
              style={{ borderTop: '1px solid var(--cx-line)', paddingTop: 10 }}
              data-testid="briefing-item"
            >
              <div className="cx-row" style={{ gap: 8 }}>
                <Pill tone={SEVERITY_TONE[it.severity]}>{sevLabels[it.severity]}</Pill>
                <strong style={{ fontSize: 13 }}>{it.titleTr}</strong>
              </div>
              <p className="cx-note" style={{ margin: '4px 0 6px 0' }}>
                {it.detailTr}
              </p>
              <div className="cx-between" style={{ alignItems: 'center' }}>
                <FreshnessBadge provenance={it.provenance} evidence={it.evidence} />
                {it.target ? (
                  <button
                    type="button"
                    className="cx-btn"
                    disabled={!canOpenTargets}
                    title={
                      canOpenTargets
                        ? undefined
                        : SELECT_PORTS_FIRST_BY_LOCALE[locale] ?? SELECT_PORTS_FIRST_BY_LOCALE.en
                    }
                    onClick={() =>
                      onOpenTarget({
                        moduleId: it.target!.moduleId as ModuleId,
                        screenId: it.target!.screenId,
                      })
                    }
                  >
                    {t('screens.homeWidgets.openScreen')}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
