import fs from "fs";
let content = fs.readFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", "utf8");
const lines = content.split("\n");
lines[479] = "  console.log(`[SeaTwin] Written ${dataset.rows.length} rows to ${outPath}`);";
lines[488] = "  console.log(`[SeaTwin] Completed in ${((Date.now() - startTime) / 1000).toFixed(1)}s`);";
fs.writeFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", lines.join("\n"), "utf8");
console.log("Fixed lines 480, 489");