import React from 'react';
import type { VesselSpec } from '../contracts';
import { VesselTechnicalGaCard } from '../components/VesselTechnicalGaCard';
import { useI18n } from '../i18n';

interface PhotoFallbackCardProps {
  vessel: VesselSpec | null;
  onSelectVesselPrompt?: () => void;
  onTriggerPhotoToGlb?: () => void;
  buildingGlb?: boolean;
}

/**
 * Fallback card displaying verified vessel photography & General Arrangement (GA) card
 * until a local `.GLB` model is forged/sealed in vault.
 */
export const PhotoFallbackCard: React.FC<PhotoFallbackCardProps> = ({
  vessel,
  onSelectVesselPrompt,
  onTriggerPhotoToGlb,
  buildingGlb = false,
}) => {
  const { locale } = useI18n();
  if (!vessel) {
    const title =
      locale === 'tr'
        ? 'IMO Sicilli Gemi Seçilmedi'
        : locale === 'el'
          ? 'Δεν Επιλέχθηκε Πλοίο IMO'
          : locale === 'fr'
            ? 'Aucun Navire IMO Sélectionné'
            : 'No IMO Vessel Selected';
    const desc =
      locale === 'tr'
        ? 'Varsayılan veya sahte gemi gösterilmez. Gerçek gemi fotoğrafı, teknik yerleşim planı ve 3B dijital ikiz simülasyonu için sağ üstten bir gemi seçin.'
        : locale === 'el'
          ? 'Δεν εμφανίζονται προεπιλεγμένα ή εικονικά πλοία. Επιλέξτε πλοίο από πάνω δεξιά για πραγματική φωτογραφία, σχέδιο GA και 3D ψηφιακό δίδυμο.'
          : locale === 'fr'
            ? 'Aucun navire fictif ou par défaut n’est affiché. Sélectionnez un navire en haut à droite pour sa photo réelle, son plan GA et son jumeau 3D.'
            : 'No default or synthetic vessels are shown. Select a vessel from the top right for verified ship photography, technical GA plan, and 3D digital twin simulation.';
    const btnLabel =
      locale === 'tr'
        ? 'Gemi Seçicisini Aç'
        : locale === 'el'
          ? 'Άνοιγμα Επιλογέα Πλοίου'
          : locale === 'fr'
            ? 'Ouvrir le Sélecteur de Navire'
            : 'Open Vessel Selector';
    return (
      <div
        data-testid="studio-empty-vessel-state"
        style={{
          padding: '28px',
          borderRadius: '0px',
          background: 'rgba(15, 25, 45, 0.88)',
          backdropFilter: 'blur(12px)',
          border: '1px solid rgba(148, 179, 214, 0.18)',
          textAlign: 'center',
          maxWidth: '460px',
          color: '#F1F5F9',
        }}
      >
        <div style={{ fontSize: '18px', fontWeight: 700, color: '#F1F5F9', marginBottom: '8px' }}>
          {title}
        </div>
        <p style={{ fontSize: '13px', color: '#CBD5E1', lineHeight: 1.6, marginBottom: '16px' }}>
          {desc}
        </p>
        {onSelectVesselPrompt && (
          <button
            type="button"
            onClick={onSelectVesselPrompt}
            style={{
              background: '#00205B',
              color: '#FFFFFF',
              border: '1px solid #FFFFFF',
              borderRadius: '0px',
              padding: '9px 16px',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {btnLabel}
          </button>
        )}
      </div>
    );
  }

  return (
    <div data-testid="studio-photo-ga-fallback" style={{ maxWidth: '940px', width: '94%' }}>
      <VesselTechnicalGaCard
        vessel={vessel as any}
        onTrigger3dBuild={onTriggerPhotoToGlb}
        building3d={buildingGlb}
      />
    </div>
  );
};
