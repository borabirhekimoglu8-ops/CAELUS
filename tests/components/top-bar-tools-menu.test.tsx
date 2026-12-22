import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TopBarToolsMenu, type TopBarTool } from '../../src/components/hud/TopBarToolsMenu';
import { ScreenExportMenu } from '../../src/components/ui/ScreenExportMenu';

const tool = (id: string, onOpen = vi.fn()): TopBarTool => ({
  testId: id,
  label: id,
  aria: `open ${id}`,
  icon: null,
  active: false,
  onOpen,
});

describe('TopBarToolsMenu', () => {
  it('shows nothing without tools', () => {
    const { container } = render(<TopBarToolsMenu tools={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('keeps a direct button for a single tool', () => {
    const onOpen = vi.fn();
    render(<TopBarToolsMenu tools={[tool('a', onOpen)]} />);
    expect(screen.queryByTestId('topbar-tools-menu-btn')).toBeNull();
    fireEvent.click(screen.getByTestId('a'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('puts several tools in one menu, each two clicks away', () => {
    const onOpen = vi.fn();
    render(<TopBarToolsMenu tools={[tool('a'), tool('b', onOpen), tool('c')]} />);
    expect(screen.queryByTestId('b')).toBeNull();
    fireEvent.click(screen.getByTestId('topbar-tools-menu-btn'));
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('b'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('topbar-tools-menu')).toBeNull();
  });

  it('closes on Escape', () => {
    render(<TopBarToolsMenu tools={[tool('a'), tool('b')]} />);
    fireEvent.click(screen.getByTestId('topbar-tools-menu-btn'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('topbar-tools-menu')).toBeNull();
  });
});

describe('top bar menus are not clipped by the bar', () => {
  it('renders the tools menu outside the bar', () => {
    render(
      <header data-testid="bar">
        <TopBarToolsMenu tools={[tool('a'), tool('b')]} />
      </header>,
    );
    fireEvent.click(screen.getByTestId('topbar-tools-menu-btn'));
    expect(screen.getByTestId('bar').contains(screen.getByTestId('topbar-tools-menu'))).toBe(false);
  });

  it('renders the export menu outside the bar and still runs its actions', () => {
    const onCopySummary = vi.fn();
    render(
      <header data-testid="bar">
        <ScreenExportMenu
          handlers={{ onPrintA4: vi.fn(), onPrintAuthority: vi.fn(), onCopySummary, onOpenStudio3d: vi.fn() }}
        />
      </header>,
    );
    fireEvent.click(screen.getByTestId('screen-export-btn'));
    expect(screen.getByTestId('bar').contains(screen.getByTestId('screen-export-menu'))).toBe(false);
    const action = screen.getByTestId('export-action-summary');
    fireEvent.mouseDown(action);
    fireEvent.click(action);
    expect(onCopySummary).toHaveBeenCalledTimes(1);
  });
});
