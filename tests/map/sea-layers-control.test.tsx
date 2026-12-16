import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SeaLayersMapControl } from '../../src/map/SeaLayersMapControl';

describe('SeaLayersMapControl', () => {
  it('renders nothing while sea_layers is off', () => {
    const { container } = render(<SeaLayersMapControl map={null} styleVersion={0} locale="tr" enabled={false} />);
    expect(container.firstChild).toBeNull();
  });

  it('opens a drawer with one toggle per layer', () => {
    render(<SeaLayersMapControl map={null} styleVersion={0} locale="tr" enabled />);
    fireEvent.click(screen.getByTestId('sea-layers-toggle'));
    for (const id of ['waves', 'wind', 'cyclones', 'wrecks', 'sentinel2', 'stations']) {
      expect(screen.getByTestId(`sea-layer-toggle-${id}`)).toBeTruthy();
    }
    expect(screen.getByText('Dalga yüksekliği')).toBeTruthy();
    fireEvent.click(screen.getByTestId('sea-layer-toggle-waves'));
    expect((screen.getByTestId('sea-layer-toggle-waves') as HTMLInputElement).checked).toBe(true);
  });

  it('speaks the four map languages', () => {
    render(<SeaLayersMapControl map={null} styleVersion={0} locale="fr" enabled />);
    expect(screen.getByTestId('sea-layers-toggle').textContent).toBe('Couches marines');
  });
});
