import fs from "fs";
let content = fs.readFileSync("tests/domain/cpa-risk.test.ts", "utf8");

// Fix crossing port test
content = content.replace(
`const own = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 12,\r\n      loaMeters: 150,\r\n    };\r\n    const cosLat = Math.cos((41.0 * Math.PI) / 180);\r\n    const target = makeAisTarget(\r\n      \'240300400\',\r\n      \'CROSSING PORT\'`,
`const own: OwnShipKinematicState = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 12,\r\n      loaMeters: 150,\r\n      beamMeters: 24,\r\n      draftMeters: 9.0,\r\n    };\r\n    const cosLat = Math.cos((41.0 * Math.PI) / 180);\r\n    const target = makeAisTarget(\r\n      \'240300400\',\r\n      \'CROSSING PORT\'`
);

fs.writeFileSync("tests/domain/cpa-risk.test.ts", content);
console.log("Done");
