import fs from "fs";
let content = fs.readFileSync("tests/domain/cpa-risk.test.ts", "utf8");

// Fix remaining two with single quotes
content = content.replace(
`const own = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 15,\r\n      loaMeters: 150,\r\n    };\r\n    const target = makeAisTarget(\r\n      \'240400500\',\r\n      \'SLOW AHEAD\'`,
`const own: OwnShipKinematicState = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 15,\r\n      loaMeters: 150,\r\n      beamMeters: 24,\r\n      draftMeters: 9.0,\r\n    };\r\n    const target = makeAisTarget(\r\n      \'240400500\',\r\n      \'SLOW AHEAD\'`
);

content = content.replace(
`const own = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 5,\r\n      loaMeters: 150,\r\n    };\r\n    const target = makeAisTarget(\r\n      \'240500600\',\r\n      \'FAST FROM ASTERN\'`,
`const own: OwnShipKinematicState = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 5,\r\n      loaMeters: 150,\r\n      beamMeters: 24,\r\n      draftMeters: 9.0,\r\n    };\r\n    const target = makeAisTarget(\r\n      \'240500600\',\r\n      \'FAST FROM ASTERN\'`
);

fs.writeFileSync("tests/domain/cpa-risk.test.ts", content);
console.log("Done");
