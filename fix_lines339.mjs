import fs from "fs";
let content = fs.readFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", "utf8");
const lines = content.split("\n");
lines[338] = "      console.log(`[SeaTwin]   h${horizonHours} ${method}: n=${errors.length} < ${MIN_SAMPLES_TO_SHOW}`);";
lines[358] = "      console.log(`[SeaTwin]   h${horizonHours} ${method}: n=${errors.length} p50=${p50.toFixed(3)} p90=${p90.toFixed(3)} base_p50=${baseline_p50.toFixed(3)} base_p90=${baseline_p90.toFixed(3)}`);";
fs.writeFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", lines.join("\n"), "utf8");
console.log("Fixed lines 339, 359");