import React from 'react';
import { useI18n, type CaelusLocale } from '../i18n';
import { useBaseCaelus } from '../platform/CaelusContext';
import { ALL_ROLES, getRoleLabel, type ModuleId } from '../platform/types';
import { RAIL_MODULE_ENTRIES, getModuleRailLabel, getModuleTitle } from './moduleMeta';

/** Modules outside the shell's built-in 5 buttons. */
const BUILT_IN_RAIL_MODULES: ReadonlySet<string> = new Set([
  'route_safety',
  'notebook',
  'agents_competitors',
  'commercial_class',
  'executive_report',
]);

const ROLE_SWITCH_TOOLTIP: Record<CaelusLocale, (roleLabel: string) => string> = {
  tr: (r) => `Rol görünümü: ${r} — değiştirmek için tıklayın`,
  en: (r) => `Role view: ${r} — click to switch`,
  el: (r) => `Προβολή ρόλου: ${r} — κλικ για αλλαγή`,
  fr: (r) => `Vue de rôle : ${r} — cliquer pour changer`,
};

/**
 * Additional module rail buttons + role switch listed among the route map's tools.
 * Imports only lightweight `moduleMeta` so initial Passage paint never evaluates the screen registry.
 */
export const ModuleRailButtons: React.FC<{
  activeDrawer: string | null;
  onToggle: (id: ModuleId) => void;
}> = ({ activeDrawer, onToggle }) => {
  const { locale } = useI18n();
  const { role, setRole } = useBaseCaelus();
  const modules = RAIL_MODULE_ENTRIES.filter(
    (m) => !BUILT_IN_RAIL_MODULES.has(m.id) && m.focusRoles.includes(role)
  );
  const cycle = () => setRole(ALL_ROLES[(ALL_ROLES.indexOf(role) + 1) % ALL_ROLES.length]);
  const roleLabel = getRoleLabel(locale, role);
  const roleTip = (ROLE_SWITCH_TOOLTIP[locale] ?? ROLE_SWITCH_TOOLTIP.en)(roleLabel);
  return (
    <>
      {modules.map((m) => {
        const localizedLabel = getModuleRailLabel(m.id, locale);
        return (
          <button
            key={m.id}
            type="button"
            data-testid={`rail-btn-${m.id}`}
            onClick={() => onToggle(m.id)}
            aria-pressed={activeDrawer === m.id}
          >
            {localizedLabel}
          </button>
        );
      })}
      <button
        type="button"
        data-testid="rail-role-switch"
        onClick={cycle}
      >
        {roleTip}
      </button>
    </>
  );
};

/** Drawer header title for registered modules (respecting explicit locale parameter, default English). */
export function moduleTitleFor(id: string, locale: CaelusLocale = 'en'): string | undefined {
  const found = RAIL_MODULE_ENTRIES.find((m) => m.id === id && !BUILT_IN_RAIL_MODULES.has(m.id));
  if (!found) return undefined;
  return getModuleTitle(found.id, locale);
}
