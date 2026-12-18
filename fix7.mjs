import fs from "fs";
const content = fs.readFileSync("tests/domain/cpa-risk.test.ts", "utf8");
let fixed = content.replace(
`const OWN_SHIP: OwnShipKinematicState = {
  position: [28.9, 41.0] as [number, number],
  cogDeg: 0,
  sogKnots: 12,
  loaMeters: 150,
};`,
`const OWN_SHIP: OwnShipKinematicState = {
  position: [28.9, 41.0] as [number, number],
  cogDeg: 0,
  sogKnots: 12,
  loaMeters: 150,
  beamMeters: 24,
  draftMeters: 9.0,
};`
);
fixed = fixed.replace(
`const own: OwnShipKinematicState = {
    position: [28.9, 41.0] as [number, number],
    cogDeg: 0,
    sogKnots: 12,
    loaMeters: 150,
  };`,
`const own: OwnShipKinematicState = {
    position: [28.9, 41.0] as [number, number],
    cogDeg: 0,
    sogKnots: 12,
    loaMeters: 150,
    beamMeters: 24,
    draftMeters: 9.0,
  };`
);
fixed = fixed.replace(
`const own: OwnShipKinematicState = {
    position: [28.9, 41.0] as [number, number],
    cogDeg: 0,
    sogKnots: 12,
    loaMeters: 150,
  };`,
`const own: OwnShipKinematicState = {
    position: [28.9, 41.0] as [number, number],
    cogDeg: 0,
    sogKnots: 12,
    loaMeters: 150,
    beamMeters: 24,
    draftMeters: 9.0,
  };`
);
fixed = fixed.replace(
`const own: OwnShipKinematicState = {
    position: [28.9, 41.0] as [number, number],
    cogDeg: 0,
    sogKnots: 12,
    loaMeters: 150,
  };`,
`const own: OwnShipKinematicState = {
    position: [28.9, 41.0] as [number, number],
    cogDeg: 0,
    sogKnots: 12,
    loaMeters: 150,
    beamMeters: 24,
    draftMeters: 9.0,
  };`
);
fs.writeFileSync("tests/domain/cpa-risk.test.ts", fixed);
