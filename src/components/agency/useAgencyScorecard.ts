/** One agency's scorecard, for the old hub and the agents' page. */
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { fetchAgencyScorecard, type GlobalAgencyRecord, type GlobalAgencyScorecard } from '../../data/globalAgencySofClient';
import { classifyCarbonClientError, type CarbonQueryStatus } from '../../lib/agencySofClient';

export function useAgencyScorecard(agency: GlobalAgencyRecord | null) {
  const { t } = useI18n();
  const [selectedUnlocode, setSelectedUnlocode] = useState<string>('');
  const [scorecard, setScorecard] = useState<GlobalAgencyScorecard | null>(null);
  const [status, setStatus] = useState<CarbonQueryStatus>('EMPTY');
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const scopePorts = useMemo(() => {
    if (!agency) return [];
    const set = new Set<string>();
    if (agency.headquarters_unlocode) set.add(agency.headquarters_unlocode);
    for (const cov of agency.port_coverage) {
      if (cov.unlocode) set.add(cov.unlocode);
    }
    return Array.from(set).sort();
  }, [agency]);

  useEffect(() => {
    setSelectedUnlocode('');
  }, [agency?.agency_id]);

  useEffect(() => {
    if (!agency) {
      setScorecard(null);
      setStatus('EMPTY');
      setErrorCode(null);
      return;
    }
    let cancelled = false;
    fetchAgencyScorecard(agency.agency_id, selectedUnlocode || undefined)
      .then((card) => {
        if (cancelled) return;
        setScorecard(card);
        setStatus('OK');
        setErrorCode(null);
      })
      .catch((err) => {
        if (cancelled) return;
        const classified = classifyCarbonClientError(err);
        setScorecard(null);
        setStatus(classified.status);
        setErrorCode(classified.errorCode);
      });
    return () => {
      cancelled = true;
    };
  }, [agency, selectedUnlocode]);

  const axes: Array<{ key: string; label: string; value: number | null }> = [
    { key: 'accreditation', label: t('agency.axisAccreditation'), value: scorecard?.accreditation_score ?? null },
    { key: 'service_breadth', label: t('agency.axisServiceBreadth'), value: scorecard?.service_breadth_score ?? null },
    { key: 'port_network', label: t('agency.axisPortNetwork'), value: scorecard?.port_network_score ?? null },
    { key: 'reliability', label: t('agency.axisReliability'), value: scorecard?.operational_reliability_score ?? null },
    { key: 'composite', label: t('agency.axisComposite'), value: scorecard?.composite_score ?? null },
  ];

  return { selectedUnlocode, setSelectedUnlocode, scorecard, status, errorCode, scopePorts, axes };
}
