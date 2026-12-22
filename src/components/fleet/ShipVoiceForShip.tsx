import { useCallback } from 'react';
import { fetchAisVesselTrack } from '../../contracts/aisHistory';
import { loadShipCertificates } from '../../data/browserCertificateStore';
import { ShipVoiceCard } from './ShipVoiceCard';

/** Prompt 27 (Part B.1): the ship's own first-person lines (behind `ship_voice`). */
export function ShipVoiceForShip({ imo, mmsi }: { imo: string; mmsi: string | null }) {
  const loadCertificates = useCallback(() => loadShipCertificates(imo), [imo]);
  const loadLastFix = useCallback(async () => {
    if (!mmsi || !/^\d{9}$/.test(mmsi)) return null;
    const track = await fetchAisVesselTrack(mmsi, 24);
    return track.points.length > 0 ? track.points[track.points.length - 1] : null;
  }, [mmsi]);
  return <ShipVoiceCard loadCertificates={loadCertificates} loadLastFix={loadLastFix} />;
}
