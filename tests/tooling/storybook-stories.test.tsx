import { composeStories, setProjectAnnotations } from '@storybook/react-vite';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import preview from '../../.storybook/preview';
import * as logoStories from '../../src/stories/Logo.stories';
import * as menuStories from '../../src/stories/Menu.stories';
import * as shipCardStories from '../../src/stories/ShipCard.stories';
import * as trustDotStories from '../../src/stories/TrustDot.stories';
import * as compareTableStories from '../../src/stories/CompareTable.stories';
import * as crisisRoomStories from '../../src/stories/CrisisRoom.stories';
import * as captainVoiceStories from '../../src/stories/CaptainVoiceMode.stories';
import * as arTableStories from '../../src/stories/ArTableViewer.stories';
import * as routeAlternativesStories from '../../src/stories/RouteAlternatives.stories';
import * as fleetDraftsStories from '../../src/stories/FleetDrafts.stories';
import * as publicShowcaseStories from '../../src/stories/PublicShowcase.stories';
import * as shipVoiceStories from '../../src/stories/ShipVoiceCard.stories';
import * as fuelEmissionsStories from '../../src/stories/FuelEmissions.stories';
import * as shipCollabStories from '../../src/stories/ShipCollabPanel.stories';
import * as photoDamageNoteStories from '../../src/stories/PhotoDamageNote.stories';
import * as closureScenarioStories from '../../src/stories/ClosureScenario.stories';
import * as savedFiltersBarStories from '../../src/stories/SavedFiltersBar.stories';
import * as nightLightsStories from '../../src/stories/NightLightsAttributionBadge.stories';
import * as companyCoBrandStories from '../../src/stories/CompanyCoBrandBadge.stories';

/** Prompt 25.4: every story renders (the same stories the CI Storybook build publishes). */
const FILES = {
  logo: composeStories(logoStories),
  menu: composeStories(menuStories),
  shipCard: composeStories(shipCardStories),
  trustDot: composeStories(trustDotStories),
  compareTable: composeStories(compareTableStories),
  crisisRoom: composeStories(crisisRoomStories),
  captainVoice: composeStories(captainVoiceStories),
  arTable: composeStories(arTableStories),
  routeAlternatives: composeStories(routeAlternativesStories),
  fleetDrafts: composeStories(fleetDraftsStories),
  publicShowcase: composeStories(publicShowcaseStories),
  shipVoice: composeStories(shipVoiceStories),
  fuelEmissions: composeStories(fuelEmissionsStories),
  shipCollab: composeStories(shipCollabStories),
  photoDamageNote: composeStories(photoDamageNoteStories),
  closureScenario: composeStories(closureScenarioStories),
  savedFiltersBar: composeStories(savedFiltersBarStories),
  nightLights: composeStories(nightLightsStories),
  companyCoBrand: composeStories(companyCoBrandStories),
};

beforeAll(() => {
  setProjectAnnotations(preview);
  // Stories do not reach the API: every call answers "no data", as a fresh account would.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ ok: false, error: 'STORYBOOK_NO_DATA' }), { status: 200 }))
  );
});

afterEach(() => cleanup());

describe('Storybook stories', () => {
  it('covers the menu, ship card, logo (static and animated), trust dot and empty states', () => {
    expect(Object.keys(FILES.menu)).toEqual(expect.arrayContaining(['Expanded', 'Collapsed', 'EmptyMenu']));
    expect(Object.keys(FILES.shipCard)).toEqual(expect.arrayContaining(['WithShip', 'NoShip']));
    expect(Object.keys(FILES.logo)).toEqual(expect.arrayContaining(['Header', 'RailDay', 'Animated']));
    expect(Object.keys(FILES.trustDot)).toEqual(['Live', 'Stale', 'Estimate', 'Unknown']);
    expect(Object.keys(FILES.compareTable)).toEqual(expect.arrayContaining(['ShipsCompared', 'PortsCompared', 'EmptyState']));
    expect(Object.keys(FILES.crisisRoom)).toEqual(['NoIncidentYet']);
    expect(Object.keys(FILES.captainVoice)).toEqual(['AllUnknown']);
    expect(Object.keys(FILES.arTable)).toEqual(['NoModelFile']);
    expect(Object.keys(FILES.routeAlternatives)).toEqual(['NeedPorts', 'RotterdamToSingaporeNotChecked']);
    expect(Object.keys(FILES.fleetDrafts)).toEqual(['FleetManagerNothingToPrepare', 'ViewerReadOnly']);
    expect(Object.keys(FILES.publicShowcase)).toEqual(['UnknownOrSwitchedOff']);
    expect(Object.keys(FILES.shipVoice)).toEqual(['NothingToSay']);
    expect(Object.keys(FILES.fuelEmissions)).toEqual(['Empty', 'FuelOnly', 'WithCii']);
    expect(Object.keys(FILES.shipCollab)).toEqual(['EmptyShipManager', 'EmptyShipViewer']);
    expect(Object.keys(FILES.photoDamageNote)).toEqual(['NoNote', 'SavedNoteViewer']);
    expect(Object.keys(FILES.closureScenario)).toEqual(['RotterdamToSingapore', 'NoClosablePassage']);
    expect(Object.keys(FILES.savedFiltersBar)).toEqual(expect.arrayContaining(['WithFilters', 'EmptyState', 'LimitReached', 'SignedOut']));
    expect(Object.keys(FILES.nightLights)).toEqual(expect.arrayContaining(['ActiveNight', 'ToggledOff']));
    expect(Object.keys(FILES.companyCoBrand)).toEqual(expect.arrayContaining(['WithLogoAndColor', 'ColorOnlyNoLogo']));
  });

  for (const [file, stories] of Object.entries(FILES)) {
    for (const [name, Story] of Object.entries(stories)) {
      it(`${file}/${name} renders`, () => {
        const { container } = render(<Story />);
        expect(container.innerHTML.length).toBeGreaterThan(0);
      });
    }
  }

  it('shows the trust levels with their own shapes', () => {
    const { container: live } = render(<FILES.trustDot.Live />);
    const { container: unknown } = render(<FILES.trustDot.Unknown />);
    expect(live.innerHTML).not.toEqual(unknown.innerHTML);
  });
});
