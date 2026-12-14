import React from 'react';
import { UserRound } from 'lucide-react';
import { useI18n, type CaelusLocale } from '../i18n';
import { useBaseCaelus } from '../platform/CaelusContext';
import { ALL_ROLES, getRoleLabel, type ModuleId, type RoleId } from '../platform/types';
import { MODULES, getModuleRailLabel, getModuleTitle, modulesForRole } from './registry';

/** Modules outside the shell's built-in 5 buttons. */
const BUILT_IN_RAIL_MODULES: ReadonlySet<string> = new Set([
  'route_safety',
  'notebook',
  'agents_competitors',
  'commercial_class',
  'executive_report',
]);

const ROLE_SHORT_BY_LOCALE: Record<CaelusLocale, Record<RoleId, string>> = {
  tr: { executive: 'Y', operations_captain: 'O', compliance_class: 'U' },
  en: { executive: 'E', operations_captain: 'O', compliance_class: 'C' },
  el: { executive: 'Δ', operations_captain: 'Ε', compliance_class: 'Σ' },
  fr: { executive: 'D', operations_captain: 'O', compliance_class: 'C' },
};

const ROLE_SWITCH_TOOLTIP: Record<CaelusLocale, (roleLabel: string) => string> = {
  tr: (r) => `Rol görünümü: ${r} — değiştirmek için tıklayın`,
  en: (r) => `Role view: ${r} — click to switch`,
  el: (r) => `Προβολή ρόλου: ${r} — κλικ για αλλαγή`,
  fr: (r) => `Vue de rôle : ${r} — cliquer pour changer`,
};

/**
 * Additional module rail buttons + role switch rendered in the 56px left rail.
 */
export const ModuleRailButtons: React.FC<{
  activeDrawer: string | null;
  onToggle: (id: ModuleId) => void;
}> = ({ activeDrawer, onToggle }) => {
  const { locale } = useI18n();
  const { role, setRole } = useBaseCaelus();
  const modules = modulesForRole(MODULES, role).filter((m) => !BUILT_IN_RAIL_MODULES.has(m.id));
  const cycle = () => setRole(ALL_ROLES[(ALL_ROLES.indexOf(role) + 1) % ALL_ROLES.length]);
  const roleLabel = getRoleLabel(locale, role);
  const roleTip = (ROLE_SWITCH_TOOLTIP[locale] ?? ROLE_SWITCH_TOOLTIP.en)(roleLabel);
  return (
    <>
      {modules.map((m) => {
        const Icon = m.icon;
        const localizedLabel = getModuleRailLabel(m.id as ModuleId, locale);
        return (
          <button
            key={m.id}
            type="button"
            data-testid={`rail-btn-${m.id}`}
            className={`caelus-rail-btn ${activeDrawer === m.id ? 'active' : ''}`}
            onClick={() => onToggle(m.id as ModuleId)}
            title={localizedLabel}
            aria-label={localizedLabel}
            aria-pressed={activeDrawer === m.id}
          >
            <Icon size={19} />
          </button>
        );
      })}
      <button
        type="button"
        data-testid="rail-role-switch"
        className="caelus-rail-btn"
        onClick={cycle}
        title={roleTip}
        aria-label={roleTip}
        style={{ position: 'relative' }}
      >
        <UserRound size={17} />
        <span
          style={{
            position: 'absolute',
            right: 3,
            bottom: 3,
            fontSize: 12,
            fontWeight: 700,
            lineHeight: 1,
            color: 'var(--caelus-champagne, #e5ce9f)',
          }}
        >
          {(ROLE_SHORT_BY_LOCALE[locale] ?? ROLE_SHORT_BY_LOCALE.en)[role]}
        </span>
      </button>
    </>
  );
};

/** Drawer header title for registered modules (respecting explicit locale parameter, default English). */
export function moduleTitleFor(id: string, locale: CaelusLocale = 'en'): string | undefined {
  const found = MODULES.find((m) => m.id === id && !BUILT_IN_RAIL_MODULES.has(m.id));
  if (!found) return undefined;
  return getModuleTitle(id as ModuleId, locale);
}
