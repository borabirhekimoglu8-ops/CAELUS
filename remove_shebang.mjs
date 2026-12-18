import fs from "fs";
let content = fs.readFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", "utf8");
const lines = content.split("\n");
if (lines[0].startsWith("#!")) {
  lines.shift();
  fs.writeFileSync("C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts", lines.join("\n"), "utf8");
  console.log("Removed shebang");
} else {
  console.log("No shebang to remove");
}