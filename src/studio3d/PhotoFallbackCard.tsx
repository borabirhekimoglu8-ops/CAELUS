import React from 'react';
import type { VesselSpec } from '../contracts';
import { VesselTechnicalGaCard } from '../components/VesselTechnicalGaCard';

interface PhotoFallbackCardProps {
  vessel: VesselSpec | null;
  onSelectVesselPrompt?: () => void;
  onTriggerPhotoToGlb?: () => void;
  buildingGlb?: boolean;
}

/**
 * Yerel kasada henüz gerçek `.GLB` modeli bulunmadığında:
 * Sıfır bloklu prosedürel küp gemi ilkesi gereği seçilen IMO gemisinin gerçek fotoğrafını
 * ve ölçekli Genel Yerleşim (GA) mühendislik kartını gösterir.
 */
export const PhotoFallbackCard: React.FC<PhotoFallbackCardProps> = ({
  vessel,
  onSelectVesselPrompt,
  onTriggerPhotoToGlb,
  buildingGlb = false,
}) => {
  if (!vessel) {
    return (
      <div
        data-testid="studio-empty-vessel-state"
        style={{
          padding: '28px',
          borderRadius: '14px',
          background: 'rgba(7, 19, 28, 0.92)',
          border: '1px solid rgba(180, 153, 111, 0.28)',
          textAlign: 'center',
          maxWidth: '460px',
          color: '#CFCFCF',
        }}
      >
        <div style={{ fontSize: '18px', fontWeight: 700, color: '#E5CE9F', marginBottom: '8px' }}>
          IMO Sicilli Gemi Seçilmedi
        </div>
        <p style={{ fontSize: '13px', color: '#ACACAC', lineHeight: 1.6, marginBottom: '16px' }}>
          Varsayılan veya sahte gemi gösterilmez. Gerçek gemi fotoğrafı, teknik yerleşim planı ve
          3B dijital ikiz simülasyonu için sağ üstten bir gemi seçin.
        </p>
        {onSelectVesselPrompt && (
          <button
            type="button"
            onClick={onSelectVesselPrompt}
            style={{
              background: '#0C539B',
              color: '#E5CE9F',
              border: '1px solid rgba(229, 206, 159, 0.45)',
              borderRadius: '8px',
              padding: '9px 16px',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Gemi Seçicisini Aç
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
