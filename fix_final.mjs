import fs from "fs";
let content = fs.readFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", "utf8");
const lines = content.split("\n");
lines[444] = "    throw new Error(`Failed to upload asset: ${err}`);";
lines[447] = "  console.log(`[SeaTwin] Uploaded ${assetName} to release ${tag}`);";
fs.writeFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", lines.join("\n"), "utf8");
console.log("Fixed lines 445, 448");