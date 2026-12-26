import React, { useMemo } from 'react';
import type { ComputedSeaRoute } from '../routing/maritimeSeaRouter';
import type { VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { evaluateIso15016WaveWindLoss } from '../map/Iso15016WaveLoss';
import { evaluateBathymetryUkcCrossSection } from '../map/BathymetryUKCLayer';
import { evaluateHarborTurningBasin } from '../map/TurningBasinLayer';
import { evaluateGreenBerthSavings } from '../map/GreenCorridorLayer';
import { evaluateSubseaInfrastructureProximity } from '../map/SubseaInfraLayer';
import { computeSynchronizedConvoyFormation } from '../map/ConvoyTacticalLayer';
import type { MapReadings } from '../map/MaritimeMapScene';
import { useI18n } from '../i18n';
import { pickLocaleText } from '../i18n/activeLocale';
import { hasKnownDraft } from './route/vesselDraft';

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
  /** Null when no source gave a reading; what rests on it is then not worked out. */
  windSpeedKnots: number | null;
  windDirectionDeg: number | null;
  /** What the map measured or received; null until it has reported. */
  readings?: MapReadings | null;
  flags: Wave2MapLayerFlags;
  onToggleFlag: (key: keyof Wave2MapLayerFlags) => void;
}

export const TacticalPhysicsOverlaysDrawer: React.FC<TacticalPhysicsOverlaysDrawerProps> = ({
  route,
  vessel,
  voyageProgress,
  windSpeedKnots,
  windDirectionDeg,
  readings = null,
  flags,
  onToggleFlag,
}) => {
  const { locale, t } = useI18n();
  const loa = vessel && vessel.loaMeters > 0 ? vessel.loaMeters : null;
  const beam = vessel && vessel.beamMeters > 0 ? vessel.beamMeters : null;
  const draft = vessel && hasKnownDraft(vessel) ? vessel.draftMeters : null;
  const speed = vessel && vessel.serviceSpeedKnots > 0 ? vessel.serviceSpeedKnots : null;
  const fuelRate = vessel && vessel.fuelBurnKgPerHourAtService > 0 ? vessel.fuelBurnKgPerHourAtService : null;
  const windKn = windSpeedKnots ?? readings?.windSpeedKnots ?? null;
  const windFrom = windDirectionDeg ?? readings?.windFromDeg ?? null;
  const waveM = readings?.waveHeightMeters ?? null;
  const waveFrom = readings?.waveFromDeg ?? null;

  const isoSummary = useMemo(() => {
    if (loa === null || beam === null || draft === null || speed === null) return null;
    if (windKn === null || windFrom === null || waveM === null || waveFrom === null) return null;
    return evaluateIso15016WaveWindLoss({
      pathCoords: route.pathCoords,
      calmWaterSpeedKnots: speed,
      displacementTons: Math.max(250, loa * beam * draft * 0.58 * 1.025),
      loaMeters: loa,
      waveHeightMeters: waveM,
      waveFromDirectionDeg: waveFrom,
      windSpeedKnots: windKn,
      windFromDirectionDeg: windFrom,
      baseFuelRateKgPerHour: fuelRate ?? undefined,
    });
  }, [route.pathCoords, speed, loa, beam, draft, fuelRate, windKn, windFrom, waveM, waveFrom]);

  const ukcAudit = useMemo(
    () =>
      draft === null || speed === null
        ? null
        : evaluateBathymetryUkcCrossSection({ route, vesselDraftMeters: draft, speedKnots: speed }),
    [route, draft, speed]
  );

  const basinAudit = useMemo(
    () =>
      loa === null || windKn === null || windFrom === null
        ? null
        : evaluateHarborTurningBasin({
            port: route.destination,
            vesselLoaMeters: loa,
            windSpeedKnots: windKn,
            windFromDirectionDeg: windFrom,
          }),
    [route.destination, loa, windKn, windFrom]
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

  const pickShip = pickLocaleText({
    tr: 'Gemi seçilmedi; hesaplanmadı.',
    en: 'No ship is chosen; not worked out.',
    el: 'Δεν επιλέχθηκε πλοίο· δεν υπολογίστηκε.',
    fr: 'Aucun navire choisi ; non calculé.',
  });

  const trafficText = (): string => {
    const traffic = readings?.traffic ?? null;
    if (!vessel) return pickShip;
    if (!traffic || traffic.status !== 'assessed') {
      return pickLocaleText({
        tr: 'Seçili geminin güncel AIS konumu yok; yakın geçiş hesaplanmadı.',
        en: 'The chosen ship has no fresh AIS position; close passes were not worked out.',
        el: 'Το επιλεγμένο πλοίο δεν έχει πρόσφατη θέση AIS· δεν υπολογίστηκαν κοντινές διελεύσεις.',
        fr: "Le navire choisi n'a pas de position AIS récente ; les passages proches n'ont pas été calculés.",
      });
    }
    const close = traffic.assessments.filter((a) => a.riskLevel !== 'safe');
    const seen = traffic.assessments.length;
    if (close.length > 0) {
      return pickLocaleText({
        tr: `${close.length} yakın geçiş, canlı AIS • en yakını ${close[0].target.name}, ${close[0].cpaNm.toFixed(2)} mil • ${close[0].ruleCitationTr}`,
        en: `${close.length} close passes, live AIS • closest ${close[0].target.name}, ${close[0].cpaNm.toFixed(2)} NM • ${close[0].ruleCitationTr}`,
        el: `${close.length} κοντινές διελεύσεις, ζωντανό AIS • πλησιέστερο ${close[0].target.name}, ${close[0].cpaNm.toFixed(2)} ν.μ.`,
        fr: `${close.length} passages proches, AIS en direct • le plus proche ${close[0].target.name}, ${close[0].cpaNm.toFixed(2)} NM`,
      });
    }
    return pickLocaleText({
      tr: `12 mil içinde AIS gönderen ${seen} gemi var, yakın geçiş yok. AIS göndermeyen gemiler görünmez.`,
      en: `${seen} ships within 12 NM send AIS, none passing close. Ships without AIS are not seen.`,
      el: `${seen} πλοία εντός 12 ν.μ. εκπέμπουν AIS, καμία κοντινή διέλευση. Πλοία χωρίς AIS δεν φαίνονται.`,
      fr: `${seen} navires dans 12 NM émettent en AIS, aucun passage proche. Les navires sans AIS ne sont pas vus.`,
    });
  };

  const waveLossText = (): string => {
    if (!vessel) return pickShip;
    if (!isoSummary) {
      return loa === null || beam === null || draft === null || speed === null
        ? pickLocaleText({
            tr: 'Geminin boyu, eni, su çekimi ya da hızı kayıtta yok; hesaplanmadı.',
            en: 'The ship record lacks its length, beam, draught or speed; not worked out.',
            el: 'Λείπει μήκος, πλάτος, βύθισμα ή ταχύτητα του πλοίου· δεν υπολογίστηκε.',
            fr: 'Longueur, largeur, tirant ou vitesse du navire manquants ; non calculé.',
          })
        : pickLocaleText({
            tr: 'Rüzgâr ya da dalga ölçümü yok; hız kaybı ve ek yakıt hesaplanmadı.',
            en: 'No wind or wave reading; speed loss and extra fuel were not worked out.',
            el: 'Χωρίς μέτρηση ανέμου ή κύματος· απώλεια ταχύτητας και καύσιμο δεν υπολογίστηκαν.',
            fr: 'Pas de mesure de vent ou de vagues ; perte de vitesse et carburant non calculés.',
          });
    }
    const fuel = fuelRate === null ? null : Math.round(isoSummary.totalExtraFuelKg);
    const wave = waveM === null ? '' : waveM.toFixed(1);
    return pickLocaleText({
      tr: `${wave} m dalgayla tahmini ort. hız ${isoSummary.averageEffectiveSpeedKnots} kn (en çok -${isoSummary.maxSpeedLossKnots} kn) • Ek yakıt ${fuel === null ? 'bilinmiyor' : `yaklaşık +${fuel} kg`}`,
      en: `Estimated with ${wave} m waves: average ${isoSummary.averageEffectiveSpeedKnots} kn (at most -${isoSummary.maxSpeedLossKnots} kn) • Extra fuel ${fuel === null ? 'unknown' : `about +${fuel} kg`}`,
      el: `Εκτίμηση με κύμα ${wave} m: μέση ${isoSummary.averageEffectiveSpeedKnots} kn (έως -${isoSummary.maxSpeedLossKnots} kn) • Επιπλέον καύσιμο ${fuel === null ? 'άγνωστο' : `περίπου +${fuel} kg`}`,
      fr: `Estimation avec ${wave} m de vagues : moyenne ${isoSummary.averageEffectiveSpeedKnots} kn (au plus -${isoSummary.maxSpeedLossKnots} kn) • Carburant en plus ${fuel === null ? 'inconnu' : `environ +${fuel} kg`}`,
    });
  };

  const depthText = (): string => {
    if (!vessel) return pickShip;
    if (!ukcAudit) {
      return pickLocaleText({
        tr: 'Geminin su çekimi ya da hızı bilinmiyor; omurga altı açıklık hesaplanmadı.',
        en: "The ship's draught or speed is unknown; under-keel clearance was not worked out.",
        el: 'Άγνωστο βύθισμα ή ταχύτητα· το περιθώριο κάτω από την καρίνα δεν υπολογίστηκε.',
        fr: "Tirant d'eau ou vitesse inconnus ; la marge sous quille n'a pas été calculée.",
      });
    }
    if (ukcAudit.overallStatus === 'unknown') return ukcAudit.summaryTr;
    // The depth between the two ports is the router's modelled curve, not a survey.
    return `${pickLocaleText({ tr: 'Tahmin, harita derinliği değil', en: 'Estimate, not charted depth', el: 'Εκτίμηση, όχι βάθος χάρτη', fr: 'Estimation, pas une profondeur de carte' })} • ${ukcAudit.summaryTr}`;
  };

  const basinText = (): string => {
    if (!vessel) return pickShip;
    if (basinAudit) return basinAudit.advisoryTr;
    if (loa === null) {
      return pickLocaleText({
        tr: 'Geminin boyu bilinmiyor; dönüş dairesi hesaplanmadı.',
        en: "The ship's length is unknown; the turning circle was not worked out.",
        el: 'Άγνωστο μήκος πλοίου· ο κύκλος στροφής δεν υπολογίστηκε.',
        fr: "Longueur du navire inconnue ; le cercle d'évitage n'a pas été calculé.",
      });
    }
    const diameter = Number((loa * 2.5).toFixed(1));
    return pickLocaleText({
      tr: `Dönüş dairesi ${diameter} m. Rüzgâr ölçümü yok; sürüklenme ve römorkör ihtiyacı hesaplanmadı.`,
      en: `Turning circle ${diameter} m. No wind reading; drift and tug need were not worked out.`,
      el: `Κύκλος στροφής ${diameter} m. Χωρίς μέτρηση ανέμου· έκπτωση και ρυμουλκά δεν υπολογίστηκαν.`,
      fr: `Cercle d'évitage ${diameter} m. Pas de mesure de vent ; dérive et remorqueurs non calculés.`,
    });
  };

  const items: Array<{
    key: keyof Wave2MapLayerFlags;
    titleTr: string;
    detailTr: string;
  }> = [
    {
      key: 'colregsCpa',
      titleTr: 'COLREGs Çarpışma Önleme Konileri (CPA / TCPA)',
      detailTr: trafficText(),
    },
    {
      key: 'iso15016WaveLoss',
      titleTr: 'ISO 15016 Dalga & Rüzgâr Hız Kaybı',
      detailTr: waveLossText(),
    },
    {
      key: 'bathymetryUkc',
      titleTr: 'Deniz Tabanı Batimetri & Karina Altı Emniyeti',
      detailTr: depthText(),
    },
    {
      key: 'turningBasin',
      titleTr: '2.5× LOA Dönüş Havzası & Yan Rüzgâr Sürüklenmesi',
      detailTr: basinText(),
    },
    {
      key: 'anchorageHeat',
      titleTr: pickLocaleText({ tr: 'Demirdeki Gemiler', en: 'Ships at Anchor', el: 'Πλοία σε Αγκυροβολία', fr: 'Navires au mouillage' }),
      detailTr: readings
        ? pickLocaleText({
            tr: `Görünen denizde AIS ile demirde olduğunu bildiren ${readings.shipsAtAnchor} gemi. Bekleme süresi bilinmiyor.`,
            en: `${readings.shipsAtAnchor} ships in view report over AIS that they are at anchor. Waiting time is unknown.`,
            el: `${readings.shipsAtAnchor} πλοία στην προβολή δηλώνουν μέσω AIS ότι είναι αγκυροβολημένα. Ο χρόνος αναμονής είναι άγνωστος.`,
            fr: `${readings.shipsAtAnchor} navires visibles signalent par AIS être au mouillage. Attente inconnue.`,
          })
        : pickLocaleText({ tr: 'Canlı gemi verisi bekleniyor.', en: 'Waiting for live ship data.', el: 'Αναμονή ζωντανών δεδομένων πλοίων.', fr: 'En attente des données de navires.' }),
    },
    {
      key: 'greenCorridor',
      titleTr: 'Kıyı Elektriği (OPS) & Yeşil Yakıt İkmal Noktaları',
      detailTr: greenSavings.portHasOps
        ? `${route.destination.unlocode} kıyı elektriği var. 6 saat ve 420 kW yardımcı güç varsayılırsa -${greenSavings.avoidedCo2Tons} ton CO2`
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
      detailTr: pickLocaleText({
        tr: `${vessel ? vessel.name : 'Öncü yeri'} çevresinde ${convoySnap.members.length - 1} boş yerli dizilim planı. Yerler gerçek gemi değildir.`,
        en: `Formation plan with ${convoySnap.members.length - 1} empty slots around ${vessel ? vessel.name : 'the lead slot'}. The slots are not real ships.`,
        el: `Σχέδιο σχηματισμού με ${convoySnap.members.length - 1} κενές θέσεις. Οι θέσεις δεν είναι πραγματικά πλοία.`,
        fr: `Plan de formation avec ${convoySnap.members.length - 1} places vides. Ces places ne sont pas de vrais navires.`,
      }),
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
              <div style={{ fontSize: '12px', color: '#CBD5E1', marginTop: '3px', lineHeight: 1.45 }}>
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
                fontSize: '12px',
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
