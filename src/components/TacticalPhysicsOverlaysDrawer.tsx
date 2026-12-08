import React, { useMemo } from 'react';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import {
  evaluateColregsTrafficBatch,
  synthesizeCorridorAisTraffic,
} from '../map/ColregsCpaLayer';
import { evaluateIso15016WaveWindLoss } from '../map/Iso15016WaveLoss';
import { evaluateBathymetryUkcCrossSection } from '../map/BathymetryUKCLayer';
import { evaluateHarborTurningBasin } from '../map/TurningBasinLayer';
import { evaluateGreenBerthSavings } from '../map/GreenCorridorLayer';
import { evaluateSubseaInfrastructureProximity } from '../map/SubseaInfraLayer';
import { computeSynchronizedConvoyFormation } from '../map/ConvoyTacticalLayer';
import { useI18n } from '../i18n';

export interface Wave2MapLayerFlags {
  colregsCpa: boolean;
  iso15016WaveLoss: boolean;
  bathymetryUkc: boolean;
  turningBasin: boolean;
  anchorageHeat: boolean;
  greenCorridor: boolean;
  subseaInfra: boolean;
  spoofingAnomaly: boolean;
  convoyTactical: boolean;
}

export const DEFAULT_WAVE2_MAP_LAYERS: Wave2MapLayerFlags = {
  colregsCpa: true,
  iso15016WaveLoss: true,
  bathymetryUkc: true,
  turningBasin: true,
  anchorageHeat: false,
  greenCorridor: true,
  subseaInfra: true,
  spoofingAnomaly: false,
  convoyTactical: false,
};

interface TacticalPhysicsOverlaysDrawerProps {
  route: ComputedSeaRoute;
  vessel: VerifiedImoVessel | null;
  voyageProgress: number;
  windSpeedKnots: number;
  windDirectionDeg: number;
  flags: Wave2MapLayerFlags;
  onToggleFlag: (key: keyof Wave2MapLayerFlags) => void;
}

export const TacticalPhysicsOverlaysDrawer: React.FC<TacticalPhysicsOverlaysDrawerProps> = ({
  route,
  vessel,
  voyageProgress,
  windSpeedKnots,
  windDirectionDeg,
  flags,
  onToggleFlag,
}) => {
  const { locale, t } = useI18n();
  const loa = vessel?.loaMeters ?? 120;
  const draft = vessel?.draftMeters ?? 5.5;
  const speed = vessel?.serviceSpeedKnots ?? 20;

  const colregsSummary = useMemo(() => {
    const { ownShip, targets } = synthesizeCorridorAisTraffic(route, voyageProgress);
    const list = evaluateColregsTrafficBatch(ownShip, targets);
    const criticalOrWarn = list.filter((a) => a.riskLevel !== 'safe');
    return { list, criticalOrWarn };
  }, [route, voyageProgress]);

  const isoSummary = useMemo(
    () =>
      evaluateIso15016WaveWindLoss({
        pathCoords: route.pathCoords,
        calmWaterSpeedKnots: speed,
        displacementTons: Math.max(250, loa * (vessel?.beamMeters ?? 18) * draft * 0.58 * 1.025),
        loaMeters: loa,
        waveHeightMeters: Math.max(0.6, windSpeedKnots * 0.085),
        waveFromDirectionDeg: windDirectionDeg,
        windSpeedKnots,
        windFromDirectionDeg: windDirectionDeg,
      }),
    [route.pathCoords, speed, loa, vessel?.beamMeters, draft, windSpeedKnots, windDirectionDeg]
  );

  const ukcAudit = useMemo(
    () =>
      evaluateBathymetryUkcCrossSection({
        route,
        vesselDraftMeters: draft,
        speedKnots: speed,
      }),
    [route, draft, speed]
  );

  const basinAudit = useMemo(
    () =>
      evaluateHarborTurningBasin({
        port: route.destination,
        vesselLoaMeters: loa,
        windSpeedKnots,
        windFromDirectionDeg: windDirectionDeg,
      }),
    [route.destination, loa, windSpeedKnots, windDirectionDeg]
  );

  const greenSavings = useMemo(
    () =>
      evaluateGreenBerthSavings({
        destinationUnlocode: route.destination.unlocode,
        berthHours: 6,
      }),
    [route.destination.unlocode]
  );

  const subseaNearest = useMemo(() => {
    const samplePts = [
      route.origin.breakwaterExit,
      route.destination.breakwaterExit,
      route.pathCoords[Math.floor(route.pathCoords.length * 0.5)] || route.origin.breakwaterExit,
    ];
    return evaluateSubseaInfrastructureProximity(samplePts)[0];
  }, [route]);

  const convoySnap = useMemo(
    () =>
      computeSynchronizedConvoyFormation({
        route,
        voyageProgress,
        leadVessel: vessel,
      }),
    [route, voyageProgress, vessel]
  );

  const items: Array<{
    key: keyof Wave2MapLayerFlags;
    titleTr: string;
    detailTr: string;
  }> = [
    {
      key: 'colregsCpa',
      titleTr: 'COLREGs Çarpışma Önleme Konileri (CPA / TCPA)',
      detailTr:
        colregsSummary.criticalOrWarn.length > 0
          ? `${colregsSummary.criticalOrWarn.length} yakın geçiş izleniyor • ${colregsSummary.criticalOrWarn[0].ruleCitationTr}`
          : `${colregsSummary.list.length} koridor hedefi emniyetli mesafede`,
    },
    {
      key: 'iso15016WaveLoss',
      titleTr: 'ISO 15016 Dalga & Rüzgâr Hız Kaybı',
      detailTr: `Ort. hız ${isoSummary.averageEffectiveSpeedKnots} kn (azami kayıp -${isoSummary.maxSpeedLossKnots} kn) • Ek yakıt +${Math.round(isoSummary.totalExtraFuelKg)} kg`,
    },
    {
      key: 'bathymetryUkc',
      titleTr: 'Deniz Tabanı Batimetri & Karina Altı Emniyeti',
      detailTr: ukcAudit.summaryTr,
    },
    {
      key: 'turningBasin',
      titleTr: '2.5× LOA Dönüş Havzası & Yan Rüzgâr Sürüklenmesi',
      detailTr: basinAudit.advisoryTr,
    },
    {
      key: 'anchorageHeat',
      titleTr: 'Demirleme Sahası 3B Bekleme Sütunları',
      detailTr: 'Küresel ve varış limanı demirleme yoğunluğu ve bekleme saatleri',
    },
    {
      key: 'greenCorridor',
      titleTr: 'Kıyı Elektriği (OPS) & Yeşil Yakıt İkmal Noktaları',
      detailTr: greenSavings.portHasOps
        ? `${route.destination.unlocode} kıyı elektriği aktif: 6 saatte -${greenSavings.avoidedCo2Tons} ton CO2`
        : 'Küresel kıyı elektriği, LNG ve yeşil metanol istasyonları',
    },
    {
      key: 'subseaInfra',
      titleTr: 'Denizaltı Fiber Kablo & Boru Hattı Koruması',
      detailTr: subseaNearest ? subseaNearest.warningTr : 'Küresel denizaltı altyapı koruma kuşağı',
    },
    {
      key: 'spoofingAnomaly',
      titleTr: 'Uydu Karıştırma & Sahte Konum Sıçrama Haritası',
      detailTr: 'Elektronik sinyal karıştırma bölgeleri ve sahte AIS sıçrama okları',
    },
    {
      key: 'convoyTactical',
      titleTr: 'Çoklu Gemi Filo / Konvoy 3B Operasyon Görünümü',
      detailTr: `4 gemili kademeli konvoy • Çizim yükü ${convoySnap.estimatedDrawCalls}/120 bütçe içinde`,
    },
  ];

  return (
    <div
      data-testid="tactical-physics-drawer"
      style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
    >
      <div
        style={{
          fontSize: '12px',
          color: '#94A3B8',
          lineHeight: 1.5,
          paddingBottom: '6px',
          borderBottom: '1px solid var(--caelus-border-subtle)',
        }}
      >
        {t('ui.tacticalSingleBudgetNote')}
      </div>

      {items.map((item) => {
        const active = flags[item.key];
        return (
          <div
            key={item.key}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '10px',
              padding: '10px 12px',
              borderRadius: '10px',
              background: active ? 'rgba(56, 189, 248, 0.12)' : 'rgba(15, 25, 45, 0.72)',
              border: active
                ? '1px solid rgba(56, 189, 248, 0.35)'
                : '1px solid var(--caelus-border-subtle)',
            }}
          >
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#F1F5F9' }}>
                {item.titleTr}
              </div>
              <div style={{ fontSize: '11px', color: '#CBD5E1', marginTop: '3px', lineHeight: 1.45 }}>
                {item.detailTr}
              </div>
            </div>
            <button
              type="button"
              data-testid={`toggle-layer-${item.key}`}
              aria-pressed={active}
              onClick={() => onToggleFlag(item.key)}
              style={{
                padding: '5px 10px',
                borderRadius: '7px',
                border: active ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid var(--caelus-border-strong)',
                background: active ? 'var(--caelus-accent-btn-gradient)' : 'rgba(11, 20, 38, 0.84)',
                color: active ? '#F8FAFC' : '#CBD5E1',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {active
                ? locale === 'tr'
                  ? 'Açık'
                  : locale === 'el'
                    ? 'Ενεργό'
                    : locale === 'fr'
                      ? 'Actif'
                      : 'On'
                : locale === 'tr'
                  ? 'Kapalı'
                  : locale === 'el'
                    ? 'Ανενεργό'
                    : locale === 'fr'
                      ? 'Inactif'
                      : 'Off'}
            </button>
          </div>
        );
      })}
    </div>
  );
};
