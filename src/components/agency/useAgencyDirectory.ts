/** Agencies of a port or a country from the open registers. For the old hub and the agents' page. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isBrowserVaultMode, queryGlobalAgencies, searchSeaports, type GlobalAgencyRecord, type SeaportHit } from '../../data/globalAgencySofClient';
import { classifyCarbonClientError, type CarbonQueryStatus } from '../../lib/agencySofClient';

export const ACCREDITATION_OPTIONS = [
  'FONASBA_QUALITY_STANDARD',
  'ISO_9001',
  'ISO_14001',
  'ISO_45001',
  'ISO_28000',
  'BIMCO_MEMBER',
  'INTERTANKO_ASSOCIATE',
  'NATIONAL_MARITIME_LICENSE',
] as const;

export const SERVICE_OPTIONS = [
  'PORT_AGENCY',
  'HUSBANDRY',
  'CREW_CHANGE',
  'CUSTOMS_CLEARANCE',
  'BUNKER_COORDINATION',
  'PROVISIONS_SPARES',
  'SCHENGEN_VISA_MANIFEST',
  'RORO_STEVEDORING',
  'SURVEY_CLASS_LIAISON',
  'EMERGENCY_MEDICAL',
  'PROTECTING_AGENCY',
  'CHARTERERS_AGENCY',
  'BUNKERING_COORDINATION',
  'CUSTOMS_IMMIGRATION',
  'ROPAX_PASSENGER_OPS',
  'CARGO_DOCUMENTATION',
  'OFFSHORE_SUPPORT',
  'DRYDOCK_REPAIR_AGENCY',
  'CANAL_TRANSIT_AGENCY',
] as const;

export function useAgencyDirectory(initialUnlocode: string) {
  const [unlocode, setUnlocode] = useState(initialUnlocode);
  const [country, setCountry] = useState('');
  const [accreditation, setAccreditation] = useState('');
  const [service, setService] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [agencies, setAgencies] = useState<GlobalAgencyRecord[]>([]);
  const [needPort, setNeedPort] = useState(false);
  const [portQuery, setPortQuery] = useState('');
  const [portHits, setPortHits] = useState<SeaportHit[]>([]);

  // Port name search over the UN/LOCODE index (seaports only).
  useEffect(() => {
    const q = portQuery.trim();
    if (q.length < 2 || /jsdom/i.test(typeof navigator !== 'undefined' ? navigator.userAgent || '' : '')) {
      setPortHits([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchSeaports(q)
        .then((hits) => {
          if (!cancelled) setPortHits(hits);
        })
        .catch(() => !cancelled && setPortHits([]));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [portQuery]);

  useEffect(() => {
    setUnlocode(initialUnlocode);
  }, [initialUnlocode]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [status, setStatus] = useState<CarbonQueryStatus>('EMPTY');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const etagCacheRef = useRef<{ filterKey: string; etag: string } | null>(null);
  const reqSeqRef = useRef(0);

  const loadAgencies = useCallback(
    async (opts: { cursor?: string; append?: boolean; bypassEtag?: boolean } = {}) => {
      const seq = ++reqSeqRef.current;
      setLoading(true);
      const cleanUnlocode = unlocode.trim().toUpperCase() || undefined;
      const cleanCountry = country.trim().toUpperCase() || undefined;
      const cleanQuery = debouncedQuery.trim() || undefined;
      // The public registries are searched per port or country; ask for one instead of erroring.
      if (!cleanUnlocode && !cleanCountry && isBrowserVaultMode()) {
        setAgencies([]);
        setNextCursor(null);
        setTotalCount(0);
        setStatus('EMPTY');
        setErrorCode(null);
        setNeedPort(true);
        setLoading(false);
        return;
      }
      setNeedPort(false);
      const filterKey = JSON.stringify({
        unlocode: cleanUnlocode,
        country: cleanCountry,
        accreditation: accreditation || undefined,
        service: service || undefined,
        q: cleanQuery,
        cursor: opts.cursor || undefined,
      });
      const cachedEtag =
        !opts.bypassEtag && !opts.append && etagCacheRef.current?.filterKey === filterKey
          ? etagCacheRef.current.etag
          : undefined;

      try {
        const res = await queryGlobalAgencies(
          {
            unlocode: cleanUnlocode,
            country: cleanCountry,
            accreditation: accreditation || undefined,
            service: service || undefined,
            q: cleanQuery,
            cursor: opts.cursor,
            limit: 25,
          },
          cachedEtag ? { ifNoneMatch: cachedEtag } : {}
        );
        if (seq !== reqSeqRef.current) return;

        if (res.status === 304) {
          setStatus((prev) => (prev === 'OFFLINE' || prev === 'VALIDATION_ERROR' ? 'OK' : prev));
          setErrorCode(null);
          setLoading(false);
          return;
        }

        const payload = res.data;
        const items = payload?.items ?? [];
        if (res.etag && !opts.append) {
          etagCacheRef.current = { filterKey, etag: res.etag };
        }
        let prevCount = 0;
        setAgencies((prev) => {
          prevCount = prev.length;
          return opts.append ? [...prev, ...items] : items;
        });
        setNextCursor(payload?.next_cursor ?? null);
        setTotalCount((prev) => (opts.append ? prev + items.length : payload?.count ?? items.length));
        setStatus(items.length > 0 || (opts.append && prevCount > 0) ? 'OK' : 'EMPTY');
        setErrorCode(null);
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        const classified = classifyCarbonClientError(err);
        if (!opts.append) {
          setAgencies([]);
          setNextCursor(null);
          setTotalCount(0);
        }
        setStatus(classified.status);
        setErrorCode(classified.errorCode);
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [unlocode, country, accreditation, service, debouncedQuery]
  );

  useEffect(() => {
    void loadAgencies();
  }, [loadAgencies]);

  return {
    unlocode, setUnlocode, country, setCountry, accreditation, setAccreditation, service, setService, searchQuery, setSearchQuery,
    agencies, needPort, portQuery, setPortQuery, portHits, setPortHits, nextCursor, totalCount, status, errorCode, loading, loadAgencies,
  };
}
