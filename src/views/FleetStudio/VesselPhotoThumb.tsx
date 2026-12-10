import { useVesselPhotoMatch } from './useVesselPhotoMatches';

interface Labels {
  checking: string;
  none: string;
  verified: string;
}

export function VesselPhotoThumb({ imo, name, labels }: { imo: string; name: string; labels: Labels }) {
  const state = useVesselPhotoMatch(imo, name);
  const box: React.CSSProperties = {
    width: 88,
    height: 52,
    flexShrink: 0,
    border: '1px solid #262626',
    background: '#0A0A0A',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 9,
    color: '#737373',
    textAlign: 'center',
    overflow: 'hidden',
  };
  if (state.status === 'verified') {
    const { photo } = state;
    const title = [labels.verified, photo.licenseHint, photo.artist].filter(Boolean).join(' · ');
    const img = (
      <img
        src={photo.proxiedUrl}
        alt={`${name} IMO ${imo}`}
        title={title}
        loading="lazy"
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
      />
    );
    return (
      <div style={box} data-testid="vessel-photo-verified">
        {photo.pageUrl ? (
          <a href={photo.pageUrl} target="_blank" rel="noreferrer noopener" style={{ display: 'block', width: '100%', height: '100%' }}>
            {img}
          </a>
        ) : (
          img
        )}
      </div>
    );
  }
  const text = state.status === 'none' || state.status === 'error' ? labels.none : labels.checking;
  return (
    <div style={box} data-testid="vessel-photo-pending">
      {text}
    </div>
  );
}
