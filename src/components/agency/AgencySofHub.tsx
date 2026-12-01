import React, { useState } from 'react';
import { Building2, Award, ClipboardList } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { GlobalAgencyRecord } from '../../data/globalAgencySofClient';
import { GlobalAgencyDirectoryView } from './GlobalAgencyDirectoryView';
import { AgencyScorecardView } from './AgencyScorecardView';
import { BimcoSofTallyView } from './BimcoSofTallyView';

export type AgencySofTab = 'directory' | 'scorecard' | 'sof';

interface AgencySofHubProps {
  initialUnlocode?: string;
  initialVesselImo?: string;
  compact?: boolean;
}

export const AgencySofHub: React.FC<AgencySofHubProps> = ({
  initialUnlocode = '',
  initialVesselImo = '',
  compact = false,
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<AgencySofTab>('directory');
  const [selectedAgency, setSelectedAgency] = useState<GlobalAgencyRecord | null>(null);

  const tabs: Array<{ id: AgencySofTab; label: string; icon: React.ComponentType<{ size?: number }> }> = [
    { id: 'directory', label: t('agency.tabDirectory'), icon: Building2 },
    { id: 'scorecard', label: t('agency.tabScorecard'), icon: Award },
    { id: 'sof', label: t('agency.tabSof'), icon: ClipboardList },
  ];

  return (
    <div
      data-testid="agency-sof-hub"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        background: '#F8FAFC',
        color: '#0F172A',
        padding: compact ? '10px' : '18px',
        borderRadius: '8px',
        border: '1px solid #E2E8F0',
        width: '100%',
        maxWidth: compact ? '100%' : '1240px',
        margin: compact ? '0' : '0 auto',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <h2 style={{ margin: 0, fontSize: compact ? '14px' : '18px', fontWeight: 700, color: '#0F172A' }}>
          {t('agency.hubTitle')}
        </h2>
        <p style={{ margin: 0, fontSize: '12px', color: '#475569', lineHeight: 1.5 }}>
          {t('agency.hubSubtitle')}
        </p>
      </div>

      {/* Institutional Tab Switcher */}
      <div
        role="tablist"
        aria-label={t('agency.hubTitle')}
        className="no-print"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '6px',
          borderBottom: '1px solid #E2E8F0',
          paddingBottom: '8px',
        }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`agency-hub-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '7px 12px',
                borderRadius: '6px',
                border: active ? '1px solid #1E3A8A' : '1px solid #CBD5E1',
                background: active ? '#1E3A8A' : '#FFFFFF',
                color: active ? '#FFFFFF' : '#0F172A',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Icon size={13} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'directory' && (
        <GlobalAgencyDirectoryView
          initialUnlocode={initialUnlocode}
          onSelectAgencyForScorecard={(ag) => {
            setSelectedAgency(ag);
            setActiveTab('scorecard');
          }}
        />
      )}

      {activeTab === 'scorecard' && <AgencyScorecardView agency={selectedAgency} />}

      {activeTab === 'sof' && (
        <BimcoSofTallyView
          initialUnlocode={initialUnlocode}
          initialVesselImo={initialVesselImo}
          selectedAgencyId={selectedAgency?.agency_id ?? null}
        />
      )}
    </div>
  );
};
