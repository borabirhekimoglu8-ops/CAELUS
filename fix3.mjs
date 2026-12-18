import fs from "fs";
const content = fs.readFileSync("src/map/ColregsCpaLayer.ts", "utf8");
const fixed = content.replace(
`const ownShip: OwnShipKinematicState = {
    position: p0,
    cogDeg,
    sogKnots: speedKn,
    loaMeters: 120,
  };`,
`const ownShip: OwnShipKinematicState = {
    position: p0,
    cogDeg,
    sogKnots: speedKn,
    loaMeters: 120,
    beamMeters: 20,
    draftMeters: 6.5,
  };`
);
fs.writeFileSync("src/map/ColregsCpaLayer.ts", fixed);
