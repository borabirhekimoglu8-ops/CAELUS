import fs from "fs";
let content = fs.readFileSync("tests/domain/cpa-risk.test.ts", "utf8");

// Fix all remaining occurrences with \r\n
const fixes = [
  // First own at line ~160
  [`const own: OwnShipKinematicState = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 12,\r\n      loaMeters: 150,\r\n    };\r\n    const target = makeAisTarget(\r\n      "240100200",\r\n      "HEAD ON TARGET"`,
   `const own: OwnShipKinematicState = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 12,\r\n      loaMeters: 150,\r\n      beamMeters: 24,\r\n      draftMeters: 9.0,\r\n    };\r\n    const target = makeAisTarget(\r\n      "240100200",\r\n      "HEAD ON TARGET"`],
  
  // Second own at line ~183
  [`const own: OwnShipKinematicState = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 12,\r\n      loaMeters: 150,\r\n    };\r\n    const cosLat = Math.cos((41.0 * Math.PI) / 180);\r\n    const target = makeAisTarget(\r\n      "240200300",\r\n      "CROSSING STARBOARD"`,
   `const own: OwnShipKinematicState = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 12,\r\n      loaMeters: 150,\r\n      beamMeters: 24,\r\n      draftMeters: 9.0,\r\n    };\r\n    const cosLat = Math.cos((41.0 * Math.PI) / 180);\r\n    const target = makeAisTarget(\r\n      "240200300",\r\n      "CROSSING STARBOARD"`],
  
  // Third own at line ~368 (no type annotation)
  [`const own = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 15,\r\n      loaMeters: 150,\r\n    };\r\n    const target = makeAisTarget(\r\n      "240400500",\r\n      "SLOW AHEAD"`,
   `const own: OwnShipKinematicState = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 15,\r\n      loaMeters: 150,\r\n      beamMeters: 24,\r\n      draftMeters: 9.0,\r\n    };\r\n    const target = makeAisTarget(\r\n      "240400500",\r\n      "SLOW AHEAD"`],
  
  // Fourth own at line ~388 (no type annotation)
  [`const own = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 5,\r\n      loaMeters: 150,\r\n    };\r\n    const target = makeAisTarget(\r\n      "240500600",\r\n      "FAST FROM ASTERN"`,
   `const own: OwnShipKinematicState = {\r\n      position: [28.9, 41.0] as [number, number],\r\n      cogDeg: 0,\r\n      sogKnots: 5,\r\n      loaMeters: 150,\r\n      beamMeters: 24,\r\n      draftMeters: 9.0,\r\n    };\r\n    const target = makeAisTarget(\r\n      "240500600",\r\n      "FAST FROM ASTERN"`]
];

for (const [from, to] of fixes) {
  content = content.replace(from, to);
}

fs.writeFileSync("tests/domain/cpa-risk.test.ts", content);
console.log("Done");
