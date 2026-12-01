import React from 'react';
import { UserRound } from 'lucide-react';
import { useBaseCaelus } from '../platform/CaelusContext';
import { ALL_ROLES, ROLE_LABELS_TR, type ModuleId, type RoleId } from '../platform/types';
import { MODULES, modulesForRole } from './registry';

/** Kabuğun mevcut 5 düğmesinin dışında kalan modüller. */
const BUILT_IN_RAIL_MODULES: ReadonlySet<string> = new Set([
  'route_safety',
  'notebook',
  'agents_competitors',
  'commercial_class',
  'executive_report',
]);

const ROLE_SHORT: Record<RoleId, string> = {
  executive: 'Y',
  operations_captain: 'O',
  compliance_class: 'U',
};

/**
 * 56px sol çubuğa tek satırla eklenen yeni modül düğmeleri + rol görünümü düğmesi.
 * Kabuk yalnızca `<ModuleRailButtons activeDrawer onToggle />` render eder.
 */
export const ModuleRailButtons: React.FC<{
  activeDrawer: string | null;
  onToggle: (id: ModuleId) => void;
}> = ({ activeDrawer, onToggle }) => {
  const { role, setRole } = useBaseCaelus();
  const modules = modulesForRole(MODULES, role).filter((m) => !BUILT_IN_RAIL_MODULES.has(m.id));
  const cycle = () => setRole(ALL_ROLES[(ALL_ROLES.indexOf(role) + 1) % ALL_ROLES.length]);
  return (
    <>
      {modules.map((m) => {
        const Icon = m.icon;
        return (
          <button
            key={m.id}
            type="button"
            data-testid={`rail-btn-${m.id}`}
            className={`caelus-rail-btn ${activeDrawer === m.id ? 'active' : ''}`}
            onClick={() => onToggle(m.id as ModuleId)}
            title={m.railLabelTr}
            aria-label={m.railLabelTr}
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
        title={`Rol görünümü: ${ROLE_LABELS_TR[role]} — değiştirmek için tıklayın`}
        aria-label={`Rol görünümü: ${ROLE_LABELS_TR[role]}. Değiştirmek için tıklayın`}
        style={{ position: 'relative' }}
      >
        <UserRound size={17} />
        <span
          style={{
            position: 'absolute',
            right: 3,
            bottom: 3,
            fontSize: 9,
            fontWeight: 700,
            lineHeight: 1,
            color: 'var(--caelus-champagne, #e5ce9f)',
          }}
        >
          {ROLE_SHORT[role]}
        </span>
      </button>
    </>
  );
};

/** Çekmece başlığı: yeni modüller için registry, diğerleri için kabuğun kendi tablosu. */
export function moduleTitleFor(id: string): string | undefined {
  return MODULES.find((m) => m.id === id && !BUILT_IN_RAIL_MODULES.has(m.id))?.titleTr;
}
