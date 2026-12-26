import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PortApproachScenePanel } from '../src/map/PortApproachScenePanel';

const samos = { unlocode: 'GRSMI', name: 'Samos (Vathy)', lat: 37.755, lon: 26.976 };

function panelText(speedKnots: number | null): string {
  const { unmount } = render(
    <PortApproachScenePanel
      map={null}
      styleVersion={0}
      active
      onClose={() => {}}
      locale="en"
      destination={samos}
      approachFrom={[26.78, 38.19]}
      totalDistanceNm={100}
      voyageProgress={0.5}
      speedKnots={speedKnots}
    />
  );
  const text = screen.getByTestId('port-approach-doc-countdown').textContent ?? '';
  unmount();
  return text;
}

describe('port approach panel', () => {
  it('shows the point of the port and no invented pilot station or anchorage', () => {
    const text = panelText(null);
    expect(text).toContain('Samos (Vathy)37.755, 26.976');
    expect(text).toContain('Pilot Station—');
    expect(text).toContain('Anchorage—');
  });

  it('gives no arrival time or deadline without a ship speed', () => {
    const text = panelText(null);
    expect(text).toContain('24h Pre-Arrival Notice—');
    expect(text).not.toContain('Submit now');
    expect(text).not.toContain('Due in');
  });

  it('works out the arrival from the ship speed and leaves unknown lead times unknown', () => {
    const text = panelText(1);
    expect(text).toContain('24h Pre-Arrival NoticeDue in 26h');
    expect(text).toContain('Maritime Declaration of Health—');
  });
});
