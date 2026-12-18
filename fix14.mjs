import fs from "fs";
let content = fs.readFileSync("tests/domain/cpa-risk.test.ts", "utf8");

// Fix OWN_SHIP constant - using \r\n
content = content.replace(
`const OWN_SHIP: OwnShipKinematicState = {\r\n  position: [28.9, 41.0] as [number, number],\r\n  cogDeg: 0,\r\n  sogKnots: 12,\r\n  loaMeters: 150,\r\n};`,
`const OWN_SHIP: OwnShipKinematicState = {\r\n  position: [28.9, 41.0] as [number, number],\r\n  cogDeg: 0,\r\n  sogKnots: 12,\r\n  loaMeters: 150,\r\n  beamMeters: 24,\r\n  draftMeters: 9.0,\r\n};`
);

fs.writeFileSync("tests/domain/cpa-risk.test.ts", content);
console.log("Done");
