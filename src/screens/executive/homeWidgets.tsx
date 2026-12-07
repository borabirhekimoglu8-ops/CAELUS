import React from 'react';
import { useI18n } from '../../i18n';
import { collectBriefingItems } from '../registry';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { ALL_ROLES, ROLE_LABELS_TR, type BriefingItem, type ModuleId } from '../../platform/types';
import { FreshnessBadge, Pill } from '../../ui/primitives';

/** Rol görünümü anahtarı: Yönetici / Operasyon-Kaptan / Uyum-Klas. */
export const RoleSwitch: React.FC = () => {
  const { t } = useI18n();
  const { role, setRole } = useBaseCaelus();
  return (
    <div className="cx" style={{ flex: 'none' }}>
      <div className="cx-seg" role="group" aria-label={t('screens.homeWidgets.roleSwitchAria')} data-testid="role-switch">
        {ALL_ROLES.map((r) => (
          <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}>
            {ROLE_LABELS_TR[r]}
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

const SEVERITY_LABEL: Record<BriefingItem['severity'], string> = {
  critical: 'Kritik',
  attention: 'Dikkat',
  info: 'Bilgi',
};

const SEVERITY_TONE: Record<BriefingItem['severity'], 'risk' | 'warn' | 'info'> = {
  critical: 'risk',
  attention: 'warn',
  info: 'info',
};

export function greetingTr(now: Date): string {
  const h = now.getHours();
  const hello = h < 5 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : 'İyi akşamlar';
  const date = now.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    weekday: 'long',
  });
  return `${hello} · ${date}`;
}

/** Günlük sabah brifingi: ekran gruplarının katkıları, role göre süzülür ve önem sırasına dizilir. */
export const MorningBriefing: React.FC<{
  canOpenTargets: boolean;
  onOpenTarget: (target: { moduleId: ModuleId; screenId?: string }) => void;
  maxItems?: number;
}> = ({ canOpenTargets, onOpenTarget, maxItems = 6 }) => {
  const { t } = useI18n();
  const ctx = useBaseCaelus();
  const items = collectBriefingItems(ctx)
    .filter((i) => !i.roles || i.roles.includes(ctx.role))
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
    .slice(0, maxItems);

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
            {greetingTr(ctx.now())} · {t('screens.homeWidgets.viewSuffix', { role: ROLE_LABELS_TR[ctx.role] })}
          </p>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="cx-note" style={{ margin: 0 }}>
          {t('screens.homeWidgets.noAttentionItems')}
        </p>
      ) : (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.map((it) => (
            <li
              key={it.id}
              style={{ borderTop: '1px solid var(--cx-line)', paddingTop: 10 }}
              data-testid="briefing-item"
            >
              <div className="cx-row" style={{ gap: 8 }}>
                <Pill tone={SEVERITY_TONE[it.severity]}>{SEVERITY_LABEL[it.severity]}</Pill>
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
                    title={canOpenTargets ? undefined : 'Önce kalkış ve varış limanı seçin'}
                    onClick={() => onOpenTarget({ moduleId: it.target!.moduleId as ModuleId, screenId: it.target!.screenId })}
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
