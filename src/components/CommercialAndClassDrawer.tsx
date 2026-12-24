import React from 'react';
import {
  FIVE_CLASS_SOCIETIES,
  type AnnualMaintenanceBreakdown,
  type MaintenanceScenarioId,
  type SixChannelCommercialSummary,
} from '../commercial/salesAndClassMaintenance';
import type { ClassificationSocietyId } from '../data/imoVesselsRegistry';
import { useI18n } from '../i18n';
import { CHANNEL_TITLES_BY_LOCALE, CLASS_SOCIETY_I18N, MAINT_LINE_LABELS_BY_LOCALE, SCENARIO_LABELS_BY_LOCALE } from './commercialClassCopy';

interface CommercialAndClassDrawerProps {
  commercial: SixChannelCommercialSummary;
  maintenance: AnnualMaintenanceBreakdown;
  selectedClassId: ClassificationSocietyId;
  selectedScenario: MaintenanceScenarioId;
  onChangeClassId: (id: ClassificationSocietyId) => void;
  onChangeScenario: (sc: MaintenanceScenarioId) => void;
}

export const CommercialAndClassDrawer: React.FC<CommercialAndClassDrawerProps> = ({
  commercial,
  maintenance,
  selectedClassId,
  selectedScenario,
  onChangeClassId,
  onChangeScenario,
}) => {
  const { locale, intlLocale, t } = useI18n();
  const chanTitles = CHANNEL_TITLES_BY_LOCALE[locale] ?? CHANNEL_TITLES_BY_LOCALE.tr;
  const scenLabels = SCENARIO_LABELS_BY_LOCALE[locale] ?? SCENARIO_LABELS_BY_LOCALE.tr;
  const classDict = CLASS_SOCIETY_I18N[locale] ?? CLASS_SOCIETY_I18N.tr;
  const activeClassCopy = classDict[maintenance.society.id] ?? {
    name: maintenance.society.nameTr,
    cycle: maintenance.society.hscBottomInspectionCycle,
    note: maintenance.society.waterjetRuleNoteTr,
  };
  const maintLines = MAINT_LINE_LABELS_BY_LOCALE[locale] ?? MAINT_LINE_LABELS_BY_LOCALE.tr;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* 1. 6 Kanallı Ticari Satış Modeli */}
      <div
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '11px',
          padding: '13px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <span style={{ fontSize: '13px', fontWeight: 700, color: '#F1F5F9' }}>
            {t('ui.sixChannelModelTitle')}
          </span>
          <span style={{ fontSize: '12px', color: '#38BDF8', fontWeight: 600 }}>
            {t('ui.netAvgLabel')} {commercial.weightedNetTicketYieldEur} {t('ui.eurPerPax')}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '10px' }}>
          <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid var(--caelus-border-subtle)', padding: '8px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '12px', color: '#94A3B8' }}>{t('ui.annualTotalPax')}</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#F1F5F9' }}>
              {commercial.totalAnnualPassengers.toLocaleString(intlLocale)}
            </div>
          </div>
          <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid var(--caelus-border-subtle)', padding: '8px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '12px', color: '#94A3B8' }}>{t('ui.annualNetTotalRev')}</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#34D399' }}>
              {commercial.annualTotalNetRevenueEur.toLocaleString(intlLocale)} €
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {commercial.channels.map((ch) => (
            <div
              key={ch.id}
              style={{
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid var(--caelus-border-subtle)',
                borderRadius: '8px',
                padding: '8px 10px',
                fontSize: '12px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#F1F5F9', fontWeight: 600 }}>
                <span>{chanTitles[ch.id] ?? ch.channelNameTr}</span>
                <span style={{ color: '#7DD3FC' }}>%{ch.sharePct} {t('ui.shareLabel')}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94A3B8', marginTop: '3px' }}>
                <span>{t('ui.commissionPctLabel')}{ch.commissionAndFeePct}</span>
                <strong style={{ color: '#F1F5F9' }}>
                  {t('ui.netLabel')} {ch.annualNetRevenueEur.toLocaleString(intlLocale)} €
                </strong>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2. 5 Klas Kuruluşu Sörvey, Havuzlama ve Makine/Su Jeti Bakım Maliyeti */}
      <div
        style={{
          background: 'rgba(15, 25, 45, 0.72)',
          border: '1px solid var(--caelus-border-subtle)',
          borderRadius: '11px',
          padding: '13px',
        }}
      >
        <div style={{ fontSize: '13px', fontWeight: 700, color: '#F1F5F9', marginBottom: '8px' }}>
          {t('ui.classMaintModelTitle')}
        </div>

        {/* 5 Klas Kuruluşu Seçici */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginBottom: '8px' }}>
          {(Object.keys(FIVE_CLASS_SOCIETIES) as ClassificationSocietyId[]).map((cid) => {
            const soc = FIVE_CLASS_SOCIETIES[cid];
            const active = selectedClassId === cid;
            return (
              <button
                key={cid}
                type="button"
                onClick={() => onChangeClassId(cid)}
                style={{
                  padding: '5px 9px',
                  borderRadius: '6px',
                  border: active
                    ? '1px solid rgba(56, 189, 248, 0.45)'
                    : '1px solid var(--caelus-border-subtle)',
                  background: active ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.78)',
                  color: active ? '#F8FAFC' : '#CBD5E1',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {classDict[cid]?.name ?? soc.nameTr}
              </button>
            );
          })}
        </div>

        {/* 3 Bakım Senaryosu */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '5px', marginBottom: '10px' }}>
          {[
            { id: 'optimistic' as const, label: scenLabels.optimistic },
            { id: 'baseline' as const, label: scenLabels.baseline },
            { id: 'conservative_overhaul' as const, label: scenLabels.conservative_overhaul },
          ].map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => onChangeScenario(sc.id)}
              style={{
                padding: '6px 8px',
                borderRadius: '6px',
                border: selectedScenario === sc.id ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--caelus-border-subtle)',
                background: selectedScenario === sc.id ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.78)',
                color: selectedScenario === sc.id ? '#F8FAFC' : '#CBD5E1',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {sc.label}
            </button>
          ))}
        </div>

        <div style={{ fontSize: '12px', color: '#94A3B8', marginBottom: '10px', lineHeight: 1.45 }}>
          <div>• {activeClassCopy.cycle}</div>
          <div>• {activeClassCopy.note}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '12px' }}>
          {[
            { label: maintLines[0], val: maintenance.annualClassSurveyEur },
            { label: maintLines[1], val: maintenance.annualDryDockHullCoatingsEur },
            { label: maintLines[2], val: maintenance.annualMainEngineOverhaulReserveEur },
            { label: maintLines[3], val: maintenance.annualWaterjetPropulsionEur },
            { label: maintLines[4], val: maintenance.annualSolasSafetyCertEur },
          ].map((item) => (
            <div
              key={item.label}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '6px 9px',
                background: 'rgba(11, 20, 38, 0.84)',
                border: '1px solid var(--caelus-border-subtle)',
                borderRadius: '6px',
              }}
            >
              <span style={{ color: '#CBD5E1' }}>{item.label}</span>
              <strong style={{ color: '#F1F5F9' }}>{item.val.toLocaleString(intlLocale)} €</strong>
            </div>
          ))}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              padding: '8px 10px',
              background: 'rgba(56, 189, 248, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              borderRadius: '7px',
              marginTop: '4px',
              color: '#F1F5F9',
              fontWeight: 700,
            }}
          >
            <span>{t('ui.totalAnnualMaintBudget')}</span>
            <span>{maintenance.totalAnnualMaintenanceEur.toLocaleString(intlLocale)} €</span>
          </div>
        </div>
      </div>
    </div>
  );
};
