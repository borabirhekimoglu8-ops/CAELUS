import React from 'react';
import { getCompetitorsForRoute } from '../commercial/portAgentsAndCompetitors';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { AgencySofHub } from './agency/AgencySofHub';
import { useI18n } from '../i18n';

interface PortAgentsCompetitorsDrawerProps {
  route: ComputedSeaRoute;
  vesselImo?: string | null;
}

export const PortAgentsCompetitorsDrawer: React.FC<PortAgentsCompetitorsDrawerProps> = ({
  route,
  vesselImo = null,
}) => {
  const { t } = useI18n();
  const competitors = getCompetitorsForRoute(
    route.origin.unlocode,
    route.destination.unlocode
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* 1. Küresel Liman Acenteleri, Çok Eksenli Karne ve BIMCO SOF (CARBON 127.0.0.1:8787) */}
      <AgencySofHub
        initialUnlocode={route.destination.unlocode}
        initialVesselImo={vesselImo ?? ''}
        compact
      />

      {/* 2. 2026 Küresel ve Bölgesel Hat Kıyaslaması */}
      <div
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '8px',
          padding: '12px',
          color: '#F1F5F9',
        }}
      >
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#F1F5F9', marginBottom: '8px' }}>
          {t('ui.routeCompTariff2026')}
        </div>
        {competitors.length === 0 ? (
          <div style={{ fontSize: '11.5px', color: '#94A3B8' }}>
            {t('ui.noVerifiedCompTariff')}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {competitors.map((comp, i) => (
              <div
                key={i}
                style={{
                  background: 'rgba(11, 20, 38, 0.84)',
                  border: '1px solid var(--caelus-border-subtle)',
                  borderRadius: '6px',
                  padding: '10px 12px',
                  fontSize: '11.5px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ color: '#F1F5F9', fontSize: '12.5px' }}>{comp.operatorName}</strong>
                  <span className="caelus-mono-num" style={{ color: '#38BDF8', fontWeight: 600 }}>
                    {comp.durationMinutes} {t('ui.unitDk')}
                  </span>
                </div>
                <div style={{ color: '#94A3B8', fontSize: '11px', margin: '2px 0 7px' }}>
                  {comp.routeLabelTr} • {comp.vesselTypeTr}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '6px',
                    background: 'rgba(7, 13, 25, 0.72)',
                    border: '1px solid var(--caelus-border-subtle)',
                    padding: '6px 8px',
                    borderRadius: '4px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '9.5px', color: '#94A3B8' }}>{t('ui.oneWayHeader')}</div>
                    <div className="caelus-mono-num" style={{ fontWeight: 700, color: '#F1F5F9' }}>
                      {comp.oneWayAdultEur} €
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '9.5px', color: '#94A3B8' }}>{t('ui.sameDayRt')}</div>
                    <div className="caelus-mono-num" style={{ fontWeight: 700, color: '#F1F5F9' }}>
                      {comp.sameDayReturnEur} €
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '9.5px', color: '#94A3B8' }}>{t('ui.diffDayRt')}</div>
                    <div className="caelus-mono-num" style={{ fontWeight: 700, color: '#F1F5F9' }}>
                      {comp.openReturnEur} €
                    </div>
                  </div>
                </div>
                <div style={{ color: '#94A3B8', fontSize: '10.5px', marginTop: '6px' }}>{comp.notesTr}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
