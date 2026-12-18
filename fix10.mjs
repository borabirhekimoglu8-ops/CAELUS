import fs from "fs";
const content = fs.readFileSync("tests/domain/cpa-risk.test.ts", "utf8");
let fixed = content.replace(
`const own = {
      position: [28.9, 41.0] as [number, number],
      cogDeg: 0,
      sogKnots: 15,
      loaMeters: 150,
    };
    const target = makeAisTarget(
      "240400500",
      "SLOW AHEAD"`,
`const own: OwnShipKinematicState = {
      position: [28.9, 41.0] as [number, number],
      cogDeg: 0,
      sogKnots: 15,
      loaMeters: 150,
      beamMeters: 24,
      draftMeters: 9.0,
    };
    const target = makeAisTarget(
      "240400500",
      "SLOW AHEAD"`
);
fixed = fixed.replace(
`const own = {
      position: [28.9, 41.0] as [number, number],
      cogDeg: 0,
      sogKnots: 5,
      loaMeters: 150,
    };
    const target = makeAisTarget(
      "240500600",
      "FAST FROM ASTERN"`,
`const own: OwnShipKinematicState = {
      position: [28.9, 41.0] as [number, number],
      cogDeg: 0,
      sogKnots: 5,
      loaMeters: 150,
      beamMeters: 24,
      draftMeters: 9.0,
    };
    const target = makeAisTarget(
      "240500600",
      "FAST FROM ASTERN"`
);
fs.writeFileSync("tests/domain/cpa-risk.test.ts", fixed);
