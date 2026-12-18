import fs from "fs";
let content = fs.readFileSync("tests/domain/cpa-risk.test.ts", "utf8");

// Show exact characters around the OWN_SHIP
const idx = content.indexOf("const OWN_SHIP");
console.log("Found at:", idx);
if (idx >= 0) {
  console.log(JSON.stringify(content.slice(idx, idx + 200)));
}
