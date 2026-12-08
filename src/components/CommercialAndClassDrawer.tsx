import React from 'react';
import {
  FIVE_CLASS_SOCIETIES,
  type AnnualMaintenanceBreakdown,
  type MaintenanceScenarioId,
  type SixChannelCommercialSummary,
} from '../commercial/salesAndClassMaintenance';
import type { ClassificationSocietyId } from '../data/imoVesselsRegistry';
import { useI18n, type CaelusLocale } from '../i18n';

const CHANNEL_TITLES_BY_LOCALE: Record<CaelusLocale, Record<string, string>> = {
  tr: {
    direct_web: '1. Doğrudan Web ve Mobil Satış',
    b2b_tursab: '2. B2B TÜRSAB Seyahat Acenteleri',
    global_ota: '3. Küresel Çevrimiçi Bilet Platformları',
    tour_cruise: '4. Tur Operatörü ve Kruvaziyer Grupları',
    corporate_fleet: '5. Kurumsal ve Filo Anlaşmaları',
    port_box_office: '6. Liman Gişe ve Son Dakika Satışı',
  },
  en: {
    direct_web: '1. Direct Web & Mobile Sales',
    b2b_tursab: '2. B2B Licensed Travel Agencies',
    global_ota: '3. Global Online Ferry OTAs',
    tour_cruise: '4. Tour Operator & Cruise Groups',
    corporate_fleet: '5. Corporate & Fleet Contracts',
    port_box_office: '6. Port Terminal Walk-In Box Office',
  },
  el: {
    direct_web: '1. Άμεσες Πωλήσεις Ιστού & Κινητών',
    b2b_tursab: '2. Πρακτορεία Ταξιδίων B2B',
    global_ota: '3. Διεθνείς Πλατφόρμες Εισιτηρίων OTA',
    tour_cruise: '4. Ταξιδιωτικοί Οργανισμοί & Κρουαζιέρες',
    corporate_fleet: '5. Εταιρικές Συμβάσεις Στόλου',
    port_box_office: '6. Εκδοτήρια Λιμένα Τελευταίας Στιγμής',
  },
  fr: {
    direct_web: '1. Vente Directe Web & Mobile',
    b2b_tursab: '2. Agences de Voyages Agréées B2B',
    global_ota: '3. Plateformes Billetterie Globales OTA',
    tour_cruise: '4. Tour-Opérateurs & Groupes Croisière',
    corporate_fleet: '5. Contrats Entreprises & Flottes',
    port_box_office: '6. Guichet Terminal Portuaire',
  },
};

const SCENARIO_LABELS_BY_LOCALE: Record<CaelusLocale, Record<MaintenanceScenarioId, string>> = {
  tr: { optimistic: 'İyimser', baseline: 'Baz Plan', conservative_overhaul: 'Ağır Bakım' },
  en: { optimistic: 'Optimistic', baseline: 'Baseline', conservative_overhaul: 'Major Overhaul' },
  el: { optimistic: 'Αισιόδοξο', baseline: 'Βασικό Πλάνο', conservative_overhaul: 'Βαριά Επισκευή' },
  fr: { optimistic: 'Optimiste', baseline: 'Plan de Base', conservative_overhaul: 'Grand Carénage' },
};

const CLASS_SOCIETY_I18N: Record<
  CaelusLocale,
  Record<ClassificationSocietyId, { name: string; cycle: string; note: string }>
> = {
  tr: {
    TURK_LOYDU: { name: 'Türk Loydu', cycle: 'Her 12 ayda bir karina / kızaklama muayenesi', note: 'Yerli tersane erişimiyle hızlı sörvey ve su jeti şaft/kovan kontrolü.' },
    DNV: { name: 'DNV Maritime', cycle: 'SOLAS Bölüm X yıllık karina ve yapısal yorulma kontrolü', note: 'Alüminyum gövde kaynak yorulma taraması ve yüksek devir titreşim izleme.' },
    BUREAU_VERITAS: { name: 'Bureau Veritas (BV)', cycle: 'Yıllık HSC Emniyet Belgesi ve su altı karina denetimi', note: 'Su jeti impeller boşluk toleransı ve yangın yalıtım sörveyi.' },
    LLOYDS_REGISTER: { name: "Lloyd's Register (LR)", cycle: 'Yıllık HSC sörveyi ve şaft/su jeti sızdırmazlık testi', note: 'Yüksek güçlü ana makine TBO kayıt denetimi ve acil duruş testleri.' },
    RINA: { name: 'RINA Services', cycle: 'Akdeniz yolcu/HSC standardında yıllık karina ve MES testi', note: 'Hızlı katamaran tahliye kızakları (MES) ve su jeti hidrolik aktüatör kontrolü.' },
  },
  en: {
    TURK_LOYDU: { name: 'Turkish Lloyd (TL)', cycle: 'Annual hull bottom & slipway inspection every 12 months', note: 'Rapid regional shipyard survey & waterjet shaft/sleeve clearance check.' },
    DNV: { name: 'DNV Maritime', cycle: 'SOLAS Ch. X annual bottom & structural fatigue inspection', note: 'Aluminum hull weld fatigue scan and high-RPM vibration monitoring.' },
    BUREAU_VERITAS: { name: 'Bureau Veritas (BV)', cycle: 'Annual HSC Safety Certificate & underwater hull survey', note: 'Waterjet impeller tip-clearance tolerance & fire-insulation survey.' },
    LLOYDS_REGISTER: { name: "Lloyd's Register (LR)", cycle: 'Annual HSC survey & shaft/waterjet seal integrity test', note: 'High-output main engine TBO log audit and crash-stop trials.' },
    RINA: { name: 'RINA Services', cycle: 'Mediterranean passenger/HSC annual bottom & MES deployment test', note: 'Fast catamaran Marine Evacuation Slides (MES) & hydraulic actuator check.' },
  },
  el: {
    TURK_LOYDU: { name: 'Turkish Lloyd (TL)', cycle: 'Ετήσια επιθεώρηση υφάλων και ανέλκυσης ανά 12 μήνες', note: 'Ταχεία επιθεώρηση ναυπηγείου και έλεγχος άξονα/υδροπροωθητή.' },
    DNV: { name: 'DNV Maritime', cycle: 'Ετήσιος έλεγχος υφάλων & δομικής κόπωσης κατά SOLAS Κεφ. X', note: 'Έλεγχος κόπωσης συγκολλήσεων αλουμινίου και κραδασμών υψηλών στροφών.' },
    BUREAU_VERITAS: { name: 'Bureau Veritas (BV)', cycle: 'Ετήσιο Πιστοποιητικό Ασφαλείας HSC & υποβρύχια επιθεώρηση', note: 'Έλεγχος διάκενου πτερωτής waterjet & πυρομόνωσης.' },
    LLOYDS_REGISTER: { name: "Lloyd's Register (LR)", cycle: 'Ετήσια επιθεώρηση HSC & δοκιμή στεγανότητας υδροπροωθητή', note: 'Έλεγχος ωρών TBO κύριας μηχανής και δοκιμές κράτει έκτακτης ανάγκης.' },
    RINA: { name: 'RINA Services', cycle: 'Ετήσια επιθεώρηση υφάλων & δοκιμή συστήματος εκκένωσης MES', note: 'Έλεγχος τσουληθρών εκκένωσης (MES) και υδραυλικών ενεργοποιητών.' },
  },
  fr: {
    TURK_LOYDU: { name: 'Turkish Lloyd (TL)', cycle: 'Inspection annuelle de carène et mise à sec tous les 12 mois', note: 'Visite chantier rapide et contrôle d’arbre/manchon hydrojet.' },
    DNV: { name: 'DNV Maritime', cycle: 'Contrôle annuel de carène et fatigue structurelle SOLAS Chap. X', note: 'Inspection fatigue des soudures aluminium et suivi vibratoire haut régime.', },
    BUREAU_VERITAS: { name: 'Bureau Veritas (BV)', cycle: 'Certificat annuel de sécurité HSC et visite sous-marine de coque', note: 'Contrôle du jeu de roue hydrojet et de l’isolation coupe-feu.' },
    LLOYDS_REGISTER: { name: "Lloyd's Register (LR)", cycle: 'Visite annuelle HSC et essai d’étanchéité arbre/hydrojet', note: 'Audit TBO moteurs principaux et essais d’arrêt d’urgence.' },
    RINA: { name: 'RINA Services', cycle: 'Inspection annuelle de carène HSC et test d’évacuation MES', note: 'Contrôle des toboggans d’évacuation (MES) et vérins hydrauliques.' },
  },
};

const MAINT_LINE_LABELS_BY_LOCALE: Record<CaelusLocale, [string, string, string, string, string]> = {
  tr: [
    'Yıllık Klas Sörvey ve Belgelendirme',
    'Havuzlama (Dry-Dock) ve Karina Boya Payı',
    'Ana Makine Çalışma Saati ve Revizyon Fonu',
    'Su Jeti (Impeller, Kovan, Hidrolik) Bakımı',
    'Can Kurtarma Kızakları ve Yangın Sertifikası',
  ],
  en: [
    'Annual Class Survey & Certification',
    'Dry-Docking & Anti-Fouling Hull Coatings',
    'Main Engine Running-Hour Overhaul Reserve',
    'Waterjet (Impeller, Liner & Hydraulics) Maintenance',
    'MES Lifesaving Slides & Fire Certification',
  ],
  el: [
    'Ετήσια Επιθεώρηση & Πιστοποίηση Νηογνώμονα',
    'Δεξαμενισμός (Dry-Dock) & Υφαλοχρώματα',
    'Αποθεματικό Γενικής Επισκευής Κύριων Μηχανών',
    'Συντήρηση Υδροπροωθητών (Waterjet & Υδραυλικά)',
    'Πιστοποίηση Συστημάτων Διάσωσης & Πυρασφάλειας',
  ],
  fr: [
    'Visite Annuelle de Classe & Certification',
    'Passage en Cale Sèche & Peinture Antifouling',
    'Provision Révision Heures Moteurs Principaux',
    'Maintenance Hydrojets (Roue, Chemise & Hydraulique)',
    'Certification Toboggans Sauvetage & Incendie',
  ],
};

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
          <span style={{ fontSize: '11px', color: '#38BDF8', fontWeight: 600 }}>
            {t('ui.netAvgLabel')} {commercial.weightedNetTicketYieldEur} {t('ui.eurPerPax')}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '10px' }}>
          <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid var(--caelus-border-subtle)', padding: '8px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '10px', color: '#94A3B8' }}>{t('ui.annualTotalPax')}</div>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#F1F5F9' }}>
              {commercial.totalAnnualPassengers.toLocaleString(intlLocale)}
            </div>
          </div>
          <div style={{ background: 'rgba(11, 20, 38, 0.84)', border: '1px solid var(--caelus-border-subtle)', padding: '8px 10px', borderRadius: '8px' }}>
            <div style={{ fontSize: '10px', color: '#94A3B8' }}>{t('ui.annualNetTotalRev')}</div>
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
                fontSize: '11px',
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
                  fontSize: '11px',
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
                fontSize: '11px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {sc.label}
            </button>
          ))}
        </div>

        <div style={{ fontSize: '11px', color: '#94A3B8', marginBottom: '10px', lineHeight: 1.45 }}>
          <div>• {activeClassCopy.cycle}</div>
          <div>• {activeClassCopy.note}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '11.5px' }}>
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
