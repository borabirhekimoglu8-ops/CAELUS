import fs from "fs";
const content = fs.readFileSync("tests/carbon-wave2/colregs-cpa.test.ts", "utf8");
const fixed = content.replace(
`const ownShip: OwnShipKinematicState = {
    position: [28.95, 41.0],
    cogDeg: 0, // Tam kuzeye 15 knot
    sogKnots: 15,
    loaMeters: 140,
  };`,
`const ownShip: OwnShipKinematicState = {
    position: [28.95, 41.0],
    cogDeg: 0, // Tam kuzeye 15 knot
    sogKnots: 15,
    loaMeters: 140,
    beamMeters: 22,
    draftMeters: 8.5,
  };`
);
fs.writeFileSync("tests/carbon-wave2/colregs-cpa.test.ts", fixed);
