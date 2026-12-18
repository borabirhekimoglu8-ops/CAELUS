import fs from "fs";
let content = fs.readFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", "utf8");
const lines = content.split("\n");
lines[204] = "  const url = `\${OPENWATERS_BASE_URL}?bbox=\${minLon},\${minLat},\${maxLon},\${maxLat}`;";
lines[212] = "    console.warn(`[SeaTwin] Open Waters \${resp.status} for \${url}`);";
fs.writeFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", lines.join("\n"), "utf8");
console.log("Fixed lines 205, 213");