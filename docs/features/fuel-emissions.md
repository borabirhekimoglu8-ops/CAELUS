# Fuel and emissions (prompt 27, Part A.6)

Flag: `fuel_emissions` (off by default). When on, a **Fuel and emissions** button in the top bar opens a drawer.

## What the user enters

- Fuel burned in one period, one row per fuel type (tonnes).
- Optional: distance sailed (nautical miles), ship type and capacity (DWT or GT, by ship type), and the year.

Nothing is estimated. With no fuel entered there is no result. The CII part appears only when distance, ship type and capacity are all entered; otherwise the screen names what is missing.

None of the documents that can be dropped today (SOF, certificate, charter party) carries fuel consumption, so this screen reads no documents yet. A bunker delivery note or an IMO DCS report would be the source to add later.

## What it shows and where each number comes from

| Number | Formula | Source |
|---|---|---|
| CO2 per fuel | tonnes × C_F | IMO MEPC.364(79), Table 1 (same `FUEL_CF` as the CII module) |
| Attained CII | CO2 (g) / (capacity × nm) | IMO MEPC.352(78), G1; no voyage correction factors |
| Reference CII | a × capacity^(−c) | IMO MEPC.353(78), G2 |
| Required CII | reference × (1 − Z/100) | IMO MEPC.338(76) and MEPC.400(83), G3. Years after 2030 are marked as not yet adopted |
| Grade A–E | boundaries d1–d4 | IMO MEPC.354(78), G4 |

The numbers come from `src/domain/emissions/fuelEmissions.ts`, which reuses `src/domain/regulations/cii-trajectory-2035.ts`. A test checks that both give the same attained CII, required CII and grade for the same ship and year.
