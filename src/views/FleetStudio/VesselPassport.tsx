
export interface PassportChip {
  text: string;
  tone: 'verified' | 'manual';
}

/**
 * Head of the studio dock: the vessel as a registry entry. It fills as the plan advances, and every
 * claim carries where it came from.
 */
export function VesselPassport(props: {
  name: string;
  empty: string;
  imo: string;
  facts: string[];
  photoUrl: string | null;
  chips: PassportChip[];
}) {
  const { name, empty, imo, facts, photoUrl, chips } = props;
  const has = name.trim().length > 0;
  return (
    <header
      data-testid="fleet-vessel-passport"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) 96px',
        gap: 14,
        padding: '4px 0 16px',
        borderBottom: '1px solid #1B3144',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <h2
          style={{
            margin: 0,
            fontFamily: "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
            fontWeight: 600,
            fontSize: 26,
            lineHeight: 1.12,
            letterSpacing: '-0.01em',
            color: has ? '#F2F6F9' : '#5E7587',
            overflowWrap: 'anywhere',
          }}
        >
          {has ? name : empty}
        </h2>
        <p
          style={{
            margin: '6px 0 0',
            fontSize: 12.5,
            color: '#8CA2B3',
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1.5,
          }}
        >
          {[imo ? `IMO ${imo}` : null, ...facts].filter(Boolean).join('  ·  ')}
        </p>
        {chips.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
            {chips.map((c) => (
              <span
                key={c.text}
                style={{
                  fontSize: 11.5,
                  padding: '3px 8px',
                  borderRadius: 0,
                  border: `1px solid ${c.tone === 'verified' ? 'rgba(74,222,154,0.5)' : '#2A4358'}`,
                  color: c.tone === 'verified' ? '#9fe8c4' : '#B6C6D2',
                  background: c.tone === 'verified' ? 'rgba(74,222,154,0.08)' : 'transparent',
                }}
              >
                {c.text}
              </span>
            ))}
          </div>
        )}
      </div>
      <div
        data-testid="fleet-passport-photo"
        style={{
          width: 96,
          height: 64,
          borderRadius: 0,
          overflow: 'hidden',
          border: '1px solid #22394D',
          background: '#0C1B28',
          alignSelf: 'start',
        }}
      >
        {photoUrl ? (
          <img src={photoUrl} alt={name || imo} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        ) : null}
      </div>
    </header>
  );
}
