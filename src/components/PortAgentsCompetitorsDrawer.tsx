import React from 'react';
import { getCompetitorsForRoute } from '../commercial/portAgentsAndCompetitors';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import { AgencySofHub } from './agency/AgencySofHub';

interface PortAgentsCompetitorsDrawerProps {
  route: ComputedSeaRoute;
  vesselImo?: string | null;
}

export const PortAgentsCompetitorsDrawer: React.FC<PortAgentsCompetitorsDrawerProps> = ({
  route,
  vesselImo = null,
}) => {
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
          background: '#FFFFFF',
          border: '1px solid #E2E8F0',
          borderRadius: '8px',
          padding: '12px',
          color: '#0F172A',
        }}
      >
        <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', marginBottom: '8px' }}>
          2026 Hat ve Rakip Tarife Kıyaslaması
        </div>
        {competitors.length === 0 ? (
          <div style={{ fontSize: '11.5px', color: '#475569' }}>
            Seçili koridorda doğrulanmış rakip tarife kaydı bulunmuyor.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {competitors.map((comp, i) => (
              <div
                key={i}
                style={{
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: '6px',
                  padding: '10px 12px',
                  fontSize: '11.5px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ color: '#0F172A', fontSize: '12.5px' }}>{comp.operatorName}</strong>
                  <span className="caelus-mono-num" style={{ color: '#1E3A8A', fontWeight: 600 }}>
                    {comp.durationMinutes} dk
                  </span>
                </div>
                <div style={{ color: '#475569', fontSize: '11px', margin: '2px 0 7px' }}>
                  {comp.routeLabelTr} • {comp.vesselTypeTr}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '6px',
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    padding: '6px 8px',
                    borderRadius: '4px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: '9.5px', color: '#475569' }}>Tek Yön</div>
                    <div className="caelus-mono-num" style={{ fontWeight: 700, color: '#0F172A' }}>
                      {comp.oneWayAdultEur} €
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '9.5px', color: '#475569' }}>Aynı Gün G-D</div>
                    <div className="caelus-mono-num" style={{ fontWeight: 700, color: '#0F172A' }}>
                      {comp.sameDayReturnEur} €
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '9.5px', color: '#475569' }}>Farklı Gün G-D</div>
                    <div className="caelus-mono-num" style={{ fontWeight: 700, color: '#0F172A' }}>
                      {comp.openReturnEur} €
                    </div>
                  </div>
                </div>
                <div style={{ color: '#475569', fontSize: '10.5px', marginTop: '6px' }}>{comp.notesTr}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
