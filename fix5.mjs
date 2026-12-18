import fs from "fs";
const content = fs.readFileSync("tests/carbon/colregs-cpa.test.ts", "utf8");
const fixed = content.replace(
`const own: OwnShipKinematicState = {
    position: [23.6, 37.85],
    cogDeg: 0,
    sogKnots: 16,
    loaMeters: 150,
  };`,
`const own: OwnShipKinematicState = {
    position: [23.6, 37.85],
    cogDeg: 0,
    sogKnots: 16,
    loaMeters: 150,
    beamMeters: 24,
    draftMeters: 9.0,
  };`
);
fs.writeFileSync("tests/carbon/colregs-cpa.test.ts", fixed);
