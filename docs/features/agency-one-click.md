# One-click agency request (prompt 27, Part A.10)

Flag: `agency_one_click` (off by default). When on, the port page's agents card shows **Prepare agency request**.

Pressing it hands the port's UN/LOCODE and the selected ship's IMO number to the existing port-call marketplace (PR #106) on the same screen:

- the marketplace switches to its request tab and scrolls into view;
- the port field is filled; the ship is picked when the company has a ship with that IMO number, otherwise a line says to choose it;
- the arrival window is left empty for the user to enter (the old example dates are not carried over);
- a banner says the form is filled and that nothing is sent until **Publish** is pressed.

Nothing is sent by the button. The request goes out only through the marketplace's own Publish button and its existing checks (fleet manager role, certificate check, ETA validation).

Code: `src/domain/marketplace/agencyRequestPrefill.ts`, `SeferWorkspaceHeader.tsx` (button), `PortCallMarketplaceHub.tsx` (prefill). Test: `tests/components/agency-one-click.test.tsx`.
